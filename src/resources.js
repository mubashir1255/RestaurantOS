const { z } = require("zod");
const db = require("./db");
const {
  assert,
  token,
  integer,
  localTime,
  sqlDate,
  lockBranch,
  audit,
} = require("./lib");
const { scoped, activeStates } = require("./orders");
const bool = z
  .union([z.boolean(), z.literal(0), z.literal(1)])
  .transform(Boolean);
const text = (max = 120) => z.string().trim().min(1).max(max);
const optional = (max = 500) => z.string().max(max).default("");
const n = z.coerce.number().int().min(0).max(1000000000),
  id = z.coerce.number().int().positive();
const dec = z.coerce
  .number()
  .min(0)
  .max(1000000000)
  .refine(
    (x) => Math.abs(x * 1000 - Math.round(x * 1000)) < 0.000001,
    "At most 3 decimal places.",
  );
const definitions = {
  categories: {
    permission: "menu",
    fields: {
      name: text(),
      sort_order: n.default(0),
      is_active: bool.default(true),
    },
  },
  menu_items: {
    permission: "menu",
    fields: {
      category_id: id,
      name: text(),
      description: optional(1000),
      price_minor: n,
      allergens: optional(400),
      dietary: optional(200),
      image_url: z
        .string()
        .regex(/^$|^\/uploads\/[a-f0-9]{32}\.webp$/)
        .default(""),
      station: text(60).default("Kitchen"),
      is_active: bool.default(true),
      sold_out: bool.default(false),
      requires_variant: bool.default(false),
    },
  },
  menu_options: {
    permission: "menu",
    fields: {
      item_id: id,
      name: text(),
      kind: z.enum(["addon", "variant"]),
      price_minor: n,
      is_active: bool.default(true),
    },
  },
  tables: {
    permission: "reservations",
    fields: {
      name: text(40),
      section: text(80).default("Main floor"),
      capacity: id.max(100),
      status: z
        .enum(["available", "occupied", "cleaning"])
        .default("available"),
      is_active: bool.default(true),
    },
  },
  ingredients: {
    permission: "inventory",
    feature: "inventory",
    fields: {
      name: text(),
      unit: z.enum(["g", "kg", "ml", "l", "pcs"]),
      low_threshold: dec.default(0),
      is_active: bool.default(true),
    },
  },
  recipes: {
    permission: "inventory",
    feature: "inventory",
    fields: { item_id: id, ingredient_id: id, quantity: dec.positive() },
  },
  customers: {
    permission: "customers",
    tenant: true,
    fields: {
      name: text(),
      phone: z.string().regex(/^\+?[0-9 ()-]{7,30}$/),
      email: z.union([z.email().max(190), z.literal("")]).default(""),
      preferences: optional(500),
      allergies: optional(500),
      tags: optional(300),
      marketing_consent: bool.default(false),
      transactional_consent: bool.default(false),
    },
  },
  suppliers: {
    permission: "inventory",
    feature: "inventory",
    fields: {
      name: text(),
      phone: optional(30),
      email: z.union([z.email().max(190), z.literal("")]).default(""),
      notes: optional(500),
      is_active: bool.default(true),
    },
  },
  delivery_zones: {
    permission: "settings",
    fields: {
      name: text(),
      fee_minor: n,
      minimum_minor: n.default(0),
      is_active: bool.default(true),
    },
  },
  coupons: {
    permission: "menu",
    feature: "loyalty",
    fields: {
      code: text(40).transform((s) => s.toUpperCase()),
      percent_bps: n.max(10000),
      minimum_minor: n.default(0),
      starts_at: text(40),
      ends_at: text(40),
      max_uses: id,
      is_active: bool.default(true),
    },
  },
  expenses: {
    permission: "reports",
    fields: {
      category: text(80),
      description: text(400),
      amount_minor: n,
      expense_date: z.iso.date(),
    },
  },
  feedback: {
    permission: "customers",
    fields: {
      name: text(),
      rating: id.max(5),
      message: text(1000),
      status: z.enum(["open", "resolved"]).default("open"),
      response: optional(1000),
    },
  },
};
async function save(ctx, resource, body, recordId) {
  const def = definitions[resource];
  assert(def, "Resource not found.", 404);
  const schema = z.object(def.fields).strict();
  return db.transaction(async (t) => {
    await lockBranch(t, ctx);
    const where = def.tenant ? { tenant_id: ctx.tenant.id } : scoped(ctx);
    const old = recordId
      ? await t(resource)
          .where({ ...where, id: recordId })
          .first()
      : null;
    if (recordId) assert(old, "Record not found.", 404);
    const existing = old
      ? Object.fromEntries(Object.keys(def.fields).map((k) => [k, old[k]]))
      : {};
    const data = schema.parse({ ...existing, ...body });
    const refs = {
      category_id: "categories",
      item_id: "menu_items",
      ingredient_id: "ingredients",
    };
    for (const [field, table] of Object.entries(refs))
      if (data[field])
        assert(
          await t(table)
            .where({ ...scoped(ctx), id: data[field] })
            .first(),
          "A referenced record belongs to another branch or does not exist.",
          404,
        );
    if (resource === "ingredients" && old)
      assert(
        old.unit === data.unit,
        "An ingredient unit cannot change after creation. Create a new ingredient.",
      );
    if (resource === "tables") {
      if (old && (!data.is_active || data.status === "available")) {
        assert(
          !(await t("orders")
            .where({ table_id: old.id })
            .whereIn("status", activeStates)
            .first()),
          "Close active orders before releasing this table.",
          409,
        );
        assert(
          !(await t("reservations")
            .where({ table_id: old.id, status: "seated" })
            .first()),
          "Complete the seated reservation before releasing this table.",
          409,
        );
      }
      if (!old) data.public_token = token();
    }
    if (resource === "coupons") {
      for (const field of ["starts_at", "ends_at"]) {
        const raw = data[field];
        data[field] = sqlDate(
          localTime(
            raw.includes("T") ? raw : raw.replace(" ", "T") + "Z",
            ctx.branch,
          ),
        );
      }
      assert(
        data.ends_at > data.starts_at,
        "Coupon end must be after its start.",
      );
    }
    if (recordId)
      await t(resource)
        .where({ ...where, id: recordId })
        .update(data);
    else [recordId] = await t(resource).insert({ ...where, ...data });
    await audit(t, ctx, "record_saved", resource, recordId, {
      fields: Object.keys(body),
    });
    return { id: recordId };
  });
}
async function list(ctx, resource, query) {
  const def = definitions[resource];
  assert(def, "Resource not found.", 404);
  const page = integer(query.page || 1, 1, 100000),
    limit = 25;
  const q = db(resource).where(
    def.tenant ? { tenant_id: ctx.tenant.id } : scoped(ctx),
  );
  if (query.q) {
    const field =
      resource === "coupons"
        ? "code"
        : def.fields.name
          ? "name"
          : def.fields.description
            ? "description"
            : null;
    if (field) q.where(field, "ilike", `%${String(query.q).slice(0, 100)}%`);
  }
  const count = await q.clone().count({ n: "id" }).first();
  return {
    rows: await q
      .orderBy("id", "desc")
      .limit(limit)
      .offset((page - 1) * limit),
    total: Number(count.n),
    page,
    limit,
  };
}
module.exports = { definitions, save, list };
