const express = require("express"),
  fs = require("node:fs/promises"),
  path = require("node:path"),
  crypto = require("node:crypto");
const multer = require("multer"),
  sharp = require("sharp"),
  QR = require("qrcode");
const { z } = require("zod");
const db = require("./db");
const auth = require("./auth");
const orders = require("./orders");
const ops = require("./operations");
const resources = require("./resources");
const { report } = require("./reports");
const {
  assert,
  integer,
  json,
  utc,
  sqlDate,
  DateTime,
  token,
  lockBranch,
  audit,
  csv,
  dateRange,
} = require("./lib");
const router = express.Router();
router.use(auth.requireAuth, auth.scope);
const emit = (req) =>
  req.app
    .get("io")
    ?.to(`branch:${req.ctx.branch.id}`)
    .emit("changed", { at: Date.now() });
const send = (fn) => async (req, res) => {
  const result = await fn(req);
  emit(req);
  res.json(result);
};
router.get("/lookups", async (req, res) => {
  const ctx = req.ctx,
    scope = orders.scoped(ctx),
    p = auth.permissions[req.user.role] || [];
  const out = {};
  if (p.includes("menu") || p.includes("sell") || p.includes("inventory")) {
    out.categories = await db("categories").where(scope);
    out.menu_items = await db("menu_items").where(scope);
    out.menu_options = await db("menu_options").where(scope);
  }
  if (p.includes("reservations") || p.includes("sell"))
    out.tables = await db("tables").where({ ...scope, is_active: true });
  if (p.includes("sell") || p.includes("settings"))
    out.delivery_zones = await db("delivery_zones").where({
      ...scope,
      is_active: true,
    });
  if (p.includes("customers"))
    out.customers = await db("customers")
      .where({ tenant_id: ctx.tenant.id })
      .select("id", "name", "phone", "allergies", "preferences")
      .limit(1000);
  if (p.includes("inventory")) {
    out.ingredients = await db("ingredients").where(scope);
    out.suppliers = await db("suppliers").where(scope);
    out.recipes = await db("recipes").where(scope);
  }
  if (p.includes("staff"))
    out.users = await db("users")
      .where({ tenant_id: ctx.tenant.id })
      .where((q) =>
        q
          .where("role", "owner")
          .orWhereIn(
            "id",
            db("user_branches")
              .select("user_id")
              .where({ branch_id: ctx.branch.id }),
          ),
      )
      .select("id", "name", "role");
  res.json(out);
});
async function resourceGate(req, res, next) {
  const d = resources.definitions[req.params.resource];
  assert(d, "Resource not found.", 404);
  auth.allow(d.permission)(req, res, () => {});
  if (d.feature)
    assert(
      (await auth.features(req.ctx)).includes(d.feature),
      `This feature requires ${d.feature} in your plan.`,
      402,
    );
  next();
}
router.get("/resources/:resource", resourceGate, async (req, res) =>
  res.json(await resources.list(req.ctx, req.params.resource, req.query)),
);
router.post(
  "/resources/:resource",
  resourceGate,
  send((req) => resources.save(req.ctx, req.params.resource, req.body)),
);
router.patch(
  "/resources/:resource/:id",
  resourceGate,
  send((req) =>
    resources.save(
      req.ctx,
      req.params.resource,
      req.body,
      integer(req.params.id, 1),
    ),
  ),
);
router.delete(
  "/resources/recipes/:id",
  auth.allow("inventory"),
  auth.feature("inventory"),
  send((req) =>
    db.transaction(async (t) => {
      await lockBranch(t, req.ctx);
      assert(
        await t("recipes")
          .where({ ...orders.scoped(req.ctx), id: integer(req.params.id, 1) })
          .del(),
        "Recipe not found.",
        404,
      );
      await audit(t, req.ctx, "recipe_deleted", "recipe", req.params.id);
      return { ok: true };
    }),
  ),
);
router.get("/orders", auth.allow("orders"), async (req, res) => {
  const page = integer(req.query.page || 1, 1, 100000);
  const q = db("orders").where(orders.scoped(req.ctx));
  if (req.query.active === "1") q.whereIn("status", orders.activeStates);
  else if (req.query.status) q.where({ status: String(req.query.status) });
  if (req.query.q)
    q.where((x) =>
      x
        .where("customer_name", "like", `%${String(req.query.q).slice(0, 80)}%`)
        .orWhere("id", Number(req.query.q) || 0),
    );
  const total = await q.clone().count({ n: "id" }).first(),
    limit = req.query.active === "1" ? 200 : 25;
  const rows = await q
    .orderBy("id", "desc")
    .limit(limit)
    .offset((page - 1) * limit);
  res.json({
    rows: await Promise.all(rows.map((o) => orders.detail(req.ctx, o.id))),
    page,
    total: Number(total.n),
    limit,
  });
});
router.get("/orders/:id", auth.allow("orders"), async (req, res) =>
  res.json(await orders.detail(req.ctx, integer(req.params.id, 1))),
);
router.post(
  "/orders",
  auth.allow("sell"),
  send((req) => orders.createOrder(req.ctx, req.body)),
);
router.patch(
  "/orders/:id/status",
  auth.allow("orders"),
  send((req) => orders.setStatus(req.ctx, integer(req.params.id, 1), req.body)),
);
router.post(
  "/orders/:id/payments",
  auth.allow("sell"),
  send((req) => orders.payment(req.ctx, integer(req.params.id, 1), req.body)),
);
router.get("/cash", auth.allow("sell"), async (req, res) => {
  const own = { ...orders.scoped(req.ctx), user_id: req.user.id };
  const open = await db("cash_shifts")
    .where(own)
    .whereNull("closed_at")
    .first();
  let expected = 0,
    movements = [];
  if (open) {
    movements = await db("cash_movements").where({ shift_id: open.id });
    const payments = await db("payments").where({
      shift_id: open.id,
      method: "cash",
    });
    expected =
      open.opening_minor +
      movements.reduce((s, x) => s + x.amount_minor, 0) +
      payments.reduce(
        (s, x) => s + x.amount_minor * (x.kind === "refund" ? -1 : 1),
        0,
      );
  }
  res.json({
    open,
    expected_minor: expected,
    movements,
    history: await db("cash_shifts").where(own).orderBy("id", "desc").limit(30),
  });
});
router.post(
  "/cash/:action",
  auth.allow("sell"),
  send((req) =>
    db.transaction(async (t) => {
      const ctx = req.ctx,
        b = req.body;
      await lockBranch(t, ctx);
      const where = { ...orders.scoped(ctx), user_id: ctx.user.id };
      const open = await t("cash_shifts")
        .where(where)
        .whereNull("closed_at")
        .first();
      if (req.params.action === "open") {
        assert(!open, "Your cash shift is already open.", 409);
        const [id] = await t("cash_shifts").insert({
          ...where,
          opening_minor: integer(b.opening_minor || 0),
        });
        await audit(t, ctx, "cash_open", "cash_shift", id);
        return { id };
      }
      assert(open, "Open your cash shift first.", 409);
      if (req.params.action === "movement") {
        const amount = integer(b.amount_minor, -1000000000, 1000000000);
        assert(
          amount !== 0 && String(b.reason || "").trim().length >= 3,
          "Enter an amount and reason.",
        );
        await t("cash_movements").insert({
          ...where,
          shift_id: open.id,
          amount_minor: amount,
          reason: String(b.reason).slice(0, 400),
        });
        await audit(t, ctx, "cash_movement", "cash_shift", open.id, {
          amount_minor: amount,
          reason: b.reason,
        });
      } else if (req.params.action === "close") {
        const payments = await t("payments").where({
            shift_id: open.id,
            method: "cash",
          }),
          movements = await t("cash_movements").where({ shift_id: open.id });
        const expected =
            open.opening_minor +
            movements.reduce((s, x) => s + x.amount_minor, 0) +
            payments.reduce(
              (s, x) => s + x.amount_minor * (x.kind === "refund" ? -1 : 1),
              0,
            ),
          counted = integer(b.counted_minor);
        await t("cash_shifts")
          .where({ id: open.id })
          .update({
            closed_at: utc(),
            expected_minor: expected,
            counted_minor: counted,
            variance_minor: counted - expected,
          });
        await audit(t, ctx, "cash_closed", "cash_shift", open.id, {
          expected_minor: expected,
          counted_minor: counted,
        });
      } else assert(false, "Unknown cash action.", 404);
      return { ok: true };
    }),
  ),
);
router.get("/reservations", auth.allow("reservations"), async (req, res) => {
  const q = db("reservations").where(orders.scoped(req.ctx));
  if (req.query.from) {
    const r = dateRange(req.query, req.ctx.branch);
    q.where("starts_at", ">=", r.from).where("starts_at", "<", r.to);
  }
  res.json(await q.orderBy("starts_at", "desc").limit(250));
});
router.post(
  "/reservations",
  auth.allow("reservations"),
  send((req) => ops.reservation(req.ctx, req.body)),
);
router.patch(
  "/reservations/:id",
  auth.allow("reservations"),
  send((req) => ops.reservation(req.ctx, req.body, integer(req.params.id, 1))),
);
router.get("/qr/:id", auth.allow("reservations"), async (req, res) => {
  const table = await db("tables")
    .where({ ...orders.scoped(req.ctx), id: integer(req.params.id, 1) })
    .first();
  assert(table, "Table not found.", 404);
  const url = `${process.env.APP_URL}/menu/${req.ctx.branch.slug}?table=${table.public_token}`;
  res
    .type("image/svg+xml")
    .set("Content-Disposition", `inline; filename="table-${table.id}.svg"`)
    .send(
      await QR.toString(url, {
        type: "svg",
        margin: 2,
        width: 360,
        errorCorrectionLevel: "M",
      }),
    );
});
router.get(
  "/inventory/movements",
  auth.allow("inventory"),
  auth.feature("inventory"),
  async (req, res) =>
    res.json(
      await db("stock_movements")
        .where(orders.scoped(req.ctx))
        .orderBy("id", "desc")
        .limit(250),
    ),
);
router.post(
  "/inventory/movements",
  auth.allow("inventory"),
  auth.feature("inventory"),
  send((req) => ops.stockMovement(req.ctx, req.body)),
);
router.get(
  "/purchases",
  auth.allow("inventory"),
  auth.feature("inventory"),
  async (req, res) =>
    res.json(
      (
        await db("purchase_orders")
          .where(orders.scoped(req.ctx))
          .orderBy("id", "desc")
          .limit(250)
      ).map((x) => ({ ...x, lines: json(x.lines) })),
    ),
);
router.post(
  "/purchases",
  auth.allow("inventory"),
  auth.feature("inventory"),
  send((req) => ops.purchase(req.ctx, req.body)),
);
router.post(
  "/purchases/:id/receive",
  auth.allow("inventory"),
  auth.feature("inventory"),
  send((req) => ops.purchase(req.ctx, req.body, integer(req.params.id, 1))),
);
router.get(
  "/customers/:id/history",
  auth.allow("customers"),
  async (req, res) => {
    const customer = await db("customers")
      .where({ tenant_id: req.ctx.tenant.id, id: integer(req.params.id, 1) })
      .first();
    assert(customer, "Customer not found.", 404);
    const permitted =
      req.user.role === "owner"
        ? db("branches").select("id").where({ tenant_id: req.ctx.tenant.id })
        : db("user_branches")
            .select("branch_id")
            .where({ user_id: req.user.id });
    const ledger = await db("loyalty_ledger")
      .where({ tenant_id: req.ctx.tenant.id, customer_id: customer.id })
      .orderBy("id", "desc")
      .limit(250);
    const lifetime = await db("loyalty_ledger")
      .where({ customer_id: customer.id })
      .whereIn("kind", ["earn", "refund_reversal"])
      .sum({ n: "points" })
      .first();
    const tiers = json(req.ctx.tenant.loyalty_tiers).sort(
      (a, b) => b.points - a.points,
    );
    res.json({
      customer,
      points: await orders.availablePoints(db, customer.id),
      tier:
        tiers.find((t) => t.points <= Number(lifetime.n || 0))?.name ||
        "Member",
      ledger,
      orders: await db("orders")
        .where({ tenant_id: req.ctx.tenant.id, customer_id: customer.id })
        .whereIn("branch_id", permitted)
        .orderBy("id", "desc")
        .limit(100),
    });
  },
);
router.get("/customers.csv", auth.allow("customers"), async (req, res) => {
  const rows = await db("customers").where({ tenant_id: req.ctx.tenant.id });
  res
    .type("text/csv")
    .set("Content-Disposition", 'attachment; filename="customers.csv"')
    .send(
      csv([
        ["Name", "Phone", "Email", "Tags", "Marketing consent"],
        ...rows.map((x) => [
          x.name,
          x.phone,
          x.email,
          x.tags,
          x.marketing_consent,
        ]),
      ]),
    );
});
router.get("/staff", auth.allow("staff"), async (req, res) => {
  const rows = await db("users")
    .where({ tenant_id: req.ctx.tenant.id })
    .modify((q) => {
      if (req.user.role !== "owner")
        q.whereIn(
          "id",
          db("user_branches")
            .select("user_id")
            .where({ branch_id: req.ctx.branch.id }),
        );
    })
    .select("id", "name", "email", "role", "is_active");
  res.json(
    await Promise.all(
      rows.map(async (u) => ({
        ...u,
        branch_ids: (await db("user_branches").where({ user_id: u.id })).map(
          (b) => b.branch_id,
        ),
      })),
    ),
  );
});
router.post(
  "/staff",
  auth.allow("staff"),
  send((req) => ops.staffUser(req.ctx, req.body)),
);
router.patch(
  "/staff/:id",
  auth.allow("staff"),
  send((req) => ops.staffUser(req.ctx, req.body, integer(req.params.id, 1))),
);
router.get(
  "/attendance",
  auth.allow("attendance"),
  auth.feature("attendance"),
  async (req, res) => {
    const q = db("attendance").where(orders.scoped(req.ctx));
    if (!["owner", "manager"].includes(req.user.role))
      q.where({ user_id: req.user.id });
    res.json(await q.orderBy("id", "desc").limit(250));
  },
);
router.post(
  "/attendance",
  auth.allow("attendance"),
  auth.feature("attendance"),
  send((req) => ops.attendance(req.ctx, req.body)),
);
router.patch(
  "/attendance/:id",
  auth.allow("staff"),
  auth.feature("attendance"),
  send((req) => ops.attendance(req.ctx, req.body, integer(req.params.id, 1))),
);
router.get(
  "/shifts",
  auth.allow("attendance"),
  auth.feature("attendance"),
  async (req, res) => {
    const q = db("staff_shifts").where(orders.scoped(req.ctx));
    if (!["owner", "manager"].includes(req.user.role))
      q.where({ user_id: req.user.id });
    res.json(await q.orderBy("starts_at", "desc").limit(250));
  },
);
router.post(
  "/shifts",
  auth.allow("staff"),
  auth.feature("attendance"),
  send((req) => ops.schedule(req.ctx, req.body)),
);
router.get(
  "/attendance.csv",
  auth.allow("staff"),
  auth.feature("attendance"),
  async (req, res) => {
    const r = dateRange(req.query, req.ctx.branch);
    const shifts = await db("staff_shifts")
      .where(orders.scoped(req.ctx))
      .where("starts_at", ">=", r.from)
      .where("starts_at", "<", r.to);
    const records = await db("attendance")
      .where(orders.scoped(req.ctx))
      .where("clock_in", ">=", r.from)
      .where("clock_in", "<", r.to);
    const users = await db("users")
      .where({ tenant_id: req.ctx.tenant.id })
      .select("id", "name");
    const rows = records.map((a) => {
      const scheduled = shifts.find(
        (s) =>
          s.user_id === a.user_id &&
          DateTime.fromSQL(s.starts_at, { zone: "utc" }).toISODate() ===
            DateTime.fromSQL(a.clock_in, { zone: "utc" }).toISODate(),
      );
      const late = scheduled
        ? Math.max(
            0,
            Math.floor(
              DateTime.fromSQL(a.clock_in, { zone: "utc" }).diff(
                DateTime.fromSQL(scheduled.starts_at, { zone: "utc" }),
                "minutes",
              ).minutes,
            ),
          )
        : 0;
      return [
        users.find((u) => u.id === a.user_id)?.name || a.user_id,
        a.clock_in,
        a.clock_out || "Open",
        a.break_seconds,
        a.clock_out
          ? Math.max(
              0,
              Math.floor(
                DateTime.fromSQL(a.clock_out, { zone: "utc" }).diff(
                  DateTime.fromSQL(a.clock_in, { zone: "utc" }),
                  "minutes",
                ).minutes -
                  a.break_seconds / 60,
              ),
            )
          : "",
        late,
        a.correction_reason,
      ];
    });
    for (const s of shifts)
      if (
        s.ends_at < utc() &&
        !records.some(
          (a) =>
            a.user_id === s.user_id &&
            a.clock_in < s.ends_at &&
            (a.clock_out || utc()) > s.starts_at,
        )
      )
        rows.push([
          users.find((u) => u.id === s.user_id)?.name || s.user_id,
          s.starts_at,
          "Absent from scheduled shift",
          "",
          "",
          "",
          "",
        ]);
    res
      .type("text/csv")
      .set("Content-Disposition", 'attachment; filename="attendance.csv"')
      .send(
        csv([
          [
            "Staff",
            "Clock in UTC",
            "Clock out UTC",
            "Break seconds",
            "Worked minutes",
            "Late minutes",
            "Correction",
          ],
          ...rows,
        ]),
      );
  },
);
router.get("/dashboard", auth.allow("dashboard"), async (req, res) =>
  res.json(await report(req.ctx, req.query)),
);
router.get(
  "/reports",
  auth.allow("reports"),
  auth.feature("reports"),
  async (req, res) => res.json(await report(req.ctx, req.query)),
);
router.get(
  "/reports.csv",
  auth.allow("reports"),
  auth.feature("reports"),
  async (req, res) => {
    const r = await report(req.ctx, req.query);
    res
      .type("text/csv")
      .set("Content-Disposition", 'attachment; filename="sales-report.csv"')
      .send(
        csv([
          ["Metric", "Value (monetary values in minor units)"],
          ...Object.entries(r.metrics),
        ]),
      );
  },
);
router.get("/notifications", auth.allow("notifications"), async (req, res) =>
  res.json(
    (
      await db("outbox")
        .where(orders.scoped(req.ctx))
        .modify((q) => {
          if (req.user.role !== "owner") q.where({ channel: "whatsapp" });
        })
        .orderBy("id", "desc")
        .limit(100)
    ).map((x) => ({ ...x, payload: json(x.payload, {}) })),
  ),
);
router.post(
  "/notifications/:id/retry",
  auth.allow("notifications"),
  send(async (req) => {
    const q = db("outbox").where({
      ...orders.scoped(req.ctx),
      id: integer(req.params.id, 1),
      status: "failed",
    });
    if (req.user.role !== "owner") q.where({ channel: "whatsapp" });
    assert(
      await q.update({
        status: "pending",
        attempts: 0,
        next_attempt_at: null,
        locked_until: null,
      }),
      "Failed notification not found.",
      404,
    );
    return { ok: true };
  }),
);
router.get("/audit", auth.allow("settings"), async (req, res) =>
  res.json(
    await db("audit_logs")
      .where(orders.scoped(req.ctx))
      .orderBy("id", "desc")
      .limit(200),
  ),
);
router.get("/settings", auth.allow("settings"), async (req, res) =>
  res.json({
    branch: req.ctx.branch,
    tenant: req.ctx.tenant,
    plans: (await db("plans")).map((p) => ({
      ...p,
      features: json(p.features),
    })),
  }),
);
router.patch(
  "/settings",
  auth.allow("settings"),
  send((req) =>
    db.transaction(async (t) => {
      await lockBranch(t, req.ctx);
      const data = z
        .object({
          name: z.string().trim().min(1).max(120),
          address: z.string().max(400),
          phone: z.string().max(30),
          timezone: z
            .string()
            .refine(
              (s) => DateTime.now().setZone(s).isValid,
              "Invalid timezone",
            ),
          opens_at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
          closes_at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
          tax_bps: z.coerce.number().int().min(0).max(10000),
          service_bps: z.coerce.number().int().min(0).max(10000),
          reservation_minutes: z.coerce.number().int().min(15).max(360),
          reservation_buffer: z.coerce.number().int().min(0).max(120),
          slot_minutes: z.coerce
            .number()
            .refine((x) => [15, 30, 60].includes(x)),
          lead_minutes: z.coerce.number().int().min(0).max(1440),
          online_ordering: z.boolean(),
          table_ordering: z.boolean(),
          receipt_footer: z.string().max(400),
        })
        .strict()
        .parse(req.body);
      assert(
        data.opens_at !== data.closes_at,
        "Opening and closing times must differ.",
      );
      await t("branches").where({ id: req.ctx.branch.id }).update(data);
      await audit(t, req.ctx, "branch_settings", "branch", req.ctx.branch.id);
      return { ok: true };
    }),
  ),
);
router.patch(
  "/loyalty-settings",
  auth.allow("settings"),
  auth.feature("loyalty"),
  send(async (req) => {
    const b = z
      .object({
        loyalty_earn_per_minor: z.coerce.number().int().min(1).max(1000000000),
        loyalty_point_value_minor: z.coerce.number().int().min(1).max(1000000),
        loyalty_expiry_days: z.coerce.number().int().min(1).max(3650),
        loyalty_tiers: z
          .array(
            z.object({
              name: z.string().min(1).max(40),
              points: z.coerce.number().int().min(0).max(1e9),
            }),
          )
          .max(10),
      })
      .parse(req.body);
    await db.transaction(async (t) => {
      await t("tenants").where({ id: req.ctx.tenant.id }).forUpdate().first();
      await t("tenants")
        .where({ id: req.ctx.tenant.id })
        .update({ ...b, loyalty_tiers: JSON.stringify(b.loyalty_tiers) });
      await audit(t, req.ctx, "loyalty_settings", "tenant", req.ctx.tenant.id);
    });
    return { ok: true };
  }),
);
router.post(
  "/branches",
  auth.allow("settings"),
  send((req) =>
    db.transaction(async (t) => {
      await t("tenants").where({ id: req.ctx.tenant.id }).forUpdate().first();
      const count = await t("branches")
          .where({ tenant_id: req.ctx.tenant.id, is_active: true })
          .count({ n: "id" })
          .first(),
        plan = await t("plans").where({ id: req.ctx.tenant.plan }).first();
      assert(
        count.n < plan.branch_limit,
        "Your plan has reached its branch limit.",
        402,
      );
      const b = z
        .object({
          name: z.string().trim().min(1).max(120),
          slug: z
            .string()
            .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
            .max(80),
        })
        .parse(req.body);
      const [id] = await t("branches").insert({
        ...b,
        tenant_id: req.ctx.tenant.id,
        timezone: req.ctx.branch.timezone,
      });
      await audit(t, req.ctx, "branch_created", "branch", id);
      return { id };
    }),
  ),
);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});
router.post(
  "/uploads",
  auth.allow("menu"),
  upload.single("image"),
  async (req, res) => {
    assert(
      req.file &&
        ["image/jpeg", "image/png", "image/webp"].includes(req.file.mimetype),
      "Upload a JPEG, PNG or WebP image up to 5 MB.",
    );
    const output = await sharp(req.file.buffer, { limitInputPixels: 20000000 })
      .rotate()
      .resize({
        width: 1200,
        height: 1200,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer();
    const dir = path.resolve(process.env.UPLOAD_DIR || "storage/uploads");
    await fs.mkdir(dir, { recursive: true });
    const file = crypto.randomBytes(16).toString("hex") + ".webp";
    await fs.writeFile(path.join(dir, file), output, { flag: "wx" });
    res.json({ url: "/uploads/" + file });
  },
);
module.exports = { router };
