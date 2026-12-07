const express = require("express");
const { rateLimit } = require("express-rate-limit");
const db = require("./db");
const { assert, integer, token } = require("./lib");
const { subscription } = require("./auth");
const { createOrder } = require("./orders");
const { reservation } = require("./operations");
const router = express.Router();
const limit = rateLimit({
  windowMs: 15 * 60000,
  limit: 40,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
async function ctxFor(slug) {
  const branch = await db("branches").where({ slug, is_active: true }).first();
  assert(branch, "Restaurant not found.", 404);
  const tenant = await db("tenants").where({ id: branch.tenant_id }).first();
  return { branch, tenant, user: null };
}
router.get("/menu/:slug", async (req, res) => {
  const ctx = await ctxFor(req.params.slug),
    sc = { tenant_id: ctx.tenant.id, branch_id: ctx.branch.id };
  const b = ctx.branch;
  const categories = await db("categories")
    .where({ ...sc, is_active: true })
    .orderBy("sort_order");
  const items = await db("menu_items")
    .where({ ...sc, is_active: true })
    .whereIn(
      "category_id",
      categories.map((c) => c.id),
    )
    .select(
      "id",
      "category_id",
      "name",
      "description",
      "price_minor",
      "allergens",
      "dietary",
      "image_url",
      "sold_out",
      "requires_variant",
    );
  const options = await db("menu_options")
    .where({ ...sc, is_active: true })
    .whereIn(
      "item_id",
      items.map((i) => i.id),
    )
    .select("id", "item_id", "name", "kind", "price_minor");
  const table = req.query.table
    ? await db("tables")
        .where({
          ...sc,
          public_token: String(req.query.table),
          is_active: true,
        })
        .select("name")
        .first()
    : null;
  let enabled = true;
  try {
    subscription(ctx.tenant);
  } catch {
    enabled = false;
  }
  res.json({
    branch: {
      name: b.name,
      slug: b.slug,
      address: b.address,
      phone: b.phone,
      timezone: b.timezone,
      opens_at: b.opens_at,
      closes_at: b.closes_at,
      online_ordering: Boolean(b.online_ordering) && enabled,
      table_ordering: Boolean(b.table_ordering) && enabled,
      tax_bps: b.tax_bps,
      service_bps: b.service_bps,
      lead_minutes: b.lead_minutes,
      slot_minutes: b.slot_minutes,
    },
    currency: ctx.tenant.currency,
    categories,
    items,
    options,
    table,
    delivery_zones: await db("delivery_zones")
      .where({ ...sc, is_active: true })
      .select("id", "name", "fee_minor", "minimum_minor"),
    tables: await db("tables")
      .where({ ...sc, is_active: true })
      .select("id", "name", "capacity"),
  });
});
router.post("/menu/:slug/orders", limit, async (req, res) => {
  const ctx = await ctxFor(req.params.slug);
  const result = await createOrder(ctx, req.body, true);
  req.app.get("io")?.to(`branch:${ctx.branch.id}`).emit("changed");
  res
    .status(201)
    .json({
      id: result.id,
      public_token: result.public_token,
      total_minor: result.total_minor,
      currency: result.currency,
    });
});
router.post("/menu/:slug/reservations", limit, async (req, res) => {
  const ctx = await ctxFor(req.params.slug);
  subscription(ctx.tenant);
  const r = await reservation(ctx, req.body, null, true);
  res
    .status(201)
    .json({
      id: r.id,
      status: r.status,
      starts_at: r.starts_at,
      ends_at: r.ends_at,
    });
});
router.post("/menu/:slug/feedback", limit, async (req, res) => {
  const ctx = await ctxFor(req.params.slug);
  const name = String(req.body.name || "Guest").trim(),
    message = String(req.body.message || "").trim();
  assert(
    name.length > 0 &&
      name.length <= 120 &&
      message.length > 0 &&
      message.length <= 1000,
    "Enter your name and feedback (up to 1,000 characters).",
  );
  await db("feedback").insert({
    tenant_id: ctx.tenant.id,
    branch_id: ctx.branch.id,
    name,
    message,
    rating: integer(req.body.rating, 1, 5),
  });
  res.status(201).json({ ok: true });
});
router.get("/track/:token", async (req, res) => {
  assert(/^[\w-]{32}$/.test(req.params.token), "Order not found.", 404);
  const o = await db("orders")
    .where({ public_token: req.params.token })
    .first();
  assert(o, "Order not found.", 404);
  const branch = await db("branches")
    .where({ id: o.branch_id })
    .select("name", "phone", "timezone")
    .first();
  const items = await db("order_items")
    .where({ order_id: o.id })
    .select("name", "quantity", "line_minor");
  res.json({
    id: o.id,
    status: o.status,
    channel: o.channel,
    total_minor: o.total_minor,
    currency: o.currency,
    scheduled_at: o.scheduled_at,
    branch,
    items,
  });
});
module.exports = { router };
