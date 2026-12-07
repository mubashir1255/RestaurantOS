const express = require("express"),
  bcrypt = require("bcryptjs");
const { z } = require("zod");
const db = require("./db");
const auth = require("./auth");
const { assert, json, audit, DateTime, sqlDate } = require("./lib");
const router = express.Router();
router.use(auth.requireAuth, (req, res, next) => {
  assert(
    req.user.role === "superadmin",
    "Platform administrator access required.",
    403,
  );
  next();
});
router.get("/tenants", async (req, res) =>
  res.json({
    tenants: await db("tenants").orderBy("id", "desc"),
    plans: (await db("plans")).map((p) => ({
      ...p,
      features: json(p.features),
    })),
  }),
);
router.post("/tenants", async (req, res) => {
  const b = z
    .object({
      name: z.string().trim().min(1).max(120),
      slug: z
        .string()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .max(70),
      plan: z.enum(["basic", "pro", "enterprise"]),
      currency: z.string().regex(/^[A-Z]{3}$/),
      owner_name: z.string().min(1).max(120),
      owner_email: z.email().max(190),
      owner_password: z.string(),
    })
    .parse(req.body);
  try {
    new Intl.NumberFormat("en", { style: "currency", currency: b.currency });
  } catch {
    assert(false, "Invalid currency.");
  }
  const password_hash = await bcrypt.hash(
    auth.validPassword(b.owner_password),
    12,
  );
  const id = await db.transaction(async (t) => {
    const [{ id }] = await t("tenants").insert({
      name: b.name,
      slug: b.slug,
      plan: b.plan,
      currency: b.currency,
      subscription_status: "trial",
      subscription_until: sqlDate(DateTime.utc().plus({ days: 14 })),
    }, "id");
    const [{ id: branch_id }] = await t("branches").insert({
      tenant_id: id,
      name: b.name,
      slug: b.slug + "-main",
    }, "id");
    const [{ id: user_id }] = await t("users").insert({
      tenant_id: id,
      name: b.owner_name,
      email: b.owner_email.toLowerCase(),
      password_hash,
      role: "owner",
    }, "id");
    await t("user_branches").insert({ user_id, branch_id });
    await audit(t, { user: req.user }, "tenant_created", "tenant", id, {
      plan: b.plan,
    });
    return id;
  });
  res.status(201).json({ id });
});
router.patch("/tenants/:id", async (req, res) => {
  const b = z
    .object({
      plan: z.enum(["basic", "pro", "enterprise"]),
      subscription_status: z.enum([
        "trial",
        "active",
        "past_due",
        "suspended",
        "cancelled",
      ]),
      subscription_until: z.string().nullable(),
      custom_price_cents: z.coerce.number().int().min(0).max(1e9),
    })
    .strict()
    .parse(req.body);
  if (b.subscription_until) {
    const d = DateTime.fromISO(b.subscription_until, { zone: "utc" });
    assert(d.isValid, "Invalid subscription date.");
    b.subscription_until = sqlDate(d);
  }
  await db.transaction(async (t) => {
    const tenant = await t("tenants")
      .where({ id: req.params.id })
      .forUpdate()
      .first();
    assert(tenant, "Restaurant not found.", 404);
    const plan = await t("plans").where({ id: b.plan }).first();
    const branches = await t("branches")
        .where({ tenant_id: tenant.id, is_active: true })
        .count({ n: "id" })
        .first(),
      users = await t("users")
        .where({ tenant_id: tenant.id, is_active: true })
        .count({ n: "id" })
        .first();
    assert(
      branches.n <= plan.branch_limit && users.n <= plan.user_limit,
      "Current branches or users exceed the selected plan limits.",
    );
    await t("tenants").where({ id: tenant.id }).update(b);
    await audit(
      t,
      { user: req.user },
      "subscription_updated",
      "tenant",
      tenant.id,
      b,
    );
  });
  res.json({ ok: true });
});
router.patch("/plans/:id", async (req, res) => {
  const b = z
    .object({
      price_cents: z.coerce.number().int().min(0).max(1e9),
      branch_limit: z.coerce.number().int().min(1).max(1000),
      user_limit: z.coerce.number().int().min(1).max(100000),
      features: z.array(
        z.enum([
          "menu",
          "orders",
          "reservations",
          "inventory",
          "attendance",
          "loyalty",
          "reports",
          "whatsapp",
        ]),
      ),
    })
    .strict()
    .parse(req.body);
  await db.transaction(async (t) => {
    assert(
      await t("plans").where({ id: req.params.id }).forUpdate().first(),
      "Plan not found.",
      404,
    );
    await t("plans")
      .where({ id: req.params.id })
      .update({ ...b, features: JSON.stringify([...new Set(b.features)]) });
    await audit(
      t,
      { user: req.user },
      "plan_updated",
      "plan",
      req.params.id,
      b,
    );
  });
  res.json({ ok: true });
});
module.exports = { router };
