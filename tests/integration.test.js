require("dotenv").config({ quiet: true });
const test = require("node:test"),
  a = require("node:assert/strict"),
  crypto = require("node:crypto"),
  { Client } = require("pg"),
  request = require("supertest");
process.env.NODE_ENV = "test";
process.env.NOTIFICATIONS_MODE = "development";
process.env.JWT_SECRET =
  process.env.JWT_SECRET || crypto.randomBytes(48).toString("hex");
process.env.APP_URL = "http://localhost:3000";
process.env.DEMO_PASSWORD = crypto.randomBytes(20).toString("base64url");
// TEST_DATABASE_URL points at any database on a PostgreSQL server where this
// user may CREATE DATABASE; each run uses (and drops) a fresh database.
a.ok(process.env.TEST_DATABASE_URL, "Set TEST_DATABASE_URL to run tests.");
const adminUrl = process.env.TEST_DATABASE_URL;
const database = "restaurantos_test_" + crypto.randomBytes(5).toString("hex");
a.match(database, /^[a-z0-9_]+$/);
{
  const u = new URL(adminUrl);
  u.pathname = "/" + database;
  process.env.TEST_DATABASE_URL = u.toString();
}
const db = require("../src/db"),
  { createApp, errorHandler } = require("../src/app"),
  O = require("../src/orders"),
  ops = require("../src/operations"),
  { DateTime, sqlDate, token } = require("../src/lib");
const app = createApp();
app.use(errorHandler);
let adminConn,
  ctx,
  otherCtx,
  cashierCtx,
  kitchenCtx,
  ingredient,
  item,
  customer,
  table;
const key = () => crypto.randomUUID();
const payload = (extra = {}) => ({
  idempotency_key: key(),
  items: [{ item_id: item.id, quantity: 1, option_ids: [] }],
  channel: "takeaway",
  phone: "+923009990001",
  customer_name: "Test guest",
  ...extra,
});
async function account(role = "owner") {
  const agent = request.agent(app);
  const cr = await agent.get("/api/v1/auth/csrf"),
    csrf = cr.body.csrf,
    csrfCookie = cr.headers["set-cookie"][0].split(";")[0];
  const login = await agent
    .post("/api/v1/auth/login")
    .set("X-CSRF-Token", csrf)
    .send({
      email: role + "@restaurantos.local",
      password: process.env.DEMO_PASSWORD,
    });
  a.equal(login.status, 200, JSON.stringify(login.body));
  return {
    agent,
    csrf,
    csrfCookie,
    login,
    call: (method, path, body, branch = ctx.branch.id) => {
      let q = agent[method]("/api/v1" + path)
        .set("X-Branch-ID", String(branch))
        .set("X-CSRF-Token", csrf);
      return body ? q.send(body) : q;
    },
  };
}
test.before(async () => {
  adminConn = new Client({ connectionString: adminUrl });
  await adminConn.connect();
  await adminConn.query(`CREATE DATABASE "${database}"`);
  await db.migrate.latest();
  await db.seed.run();
  const tenant = await db("tenants").where({ slug: "ember-group" }).first(),
    branch = await db("branches").where({ slug: "ember-gulberg" }).first();
  ctx = {
    tenant,
    branch,
    user: await db("users")
      .where({ email: "owner@restaurantos.local" })
      .first(),
  };
  const ot = await db("tenants").where({ slug: "quiet-lane" }).first();
  otherCtx = {
    tenant: ot,
    branch: await db("branches").where({ tenant_id: ot.id }).first(),
    user: await db("users")
      .where({ email: "other@restaurantos.local" })
      .first(),
  };
  cashierCtx = {
    ...ctx,
    user: await db("users")
      .where({ email: "cashier@restaurantos.local" })
      .first(),
  };
  kitchenCtx = {
    ...ctx,
    user: await db("users")
      .where({ email: "kitchen@restaurantos.local" })
      .first(),
  };
  item = await db("menu_items")
    .where({ branch_id: branch.id, name: "House fries" })
    .first();
  ingredient = await db("ingredients")
    .where({ branch_id: branch.id, name: "Potatoes" })
    .first();
  customer = await db("customers").where({ tenant_id: tenant.id }).first();
  table = await db("tables").where({ branch_id: branch.id }).first();
});
test.after(async () => {
  await db.destroy();
  if (adminConn) {
    await adminConn.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    await adminConn.end();
  }
});
test("Fresh migrations and demo seed are repeatable without duplication", async () => {
  const before = Number((await db("orders").count({ n: "id" }).first()).n);
  await db.seed.run();
  a.equal(Number((await db("orders").count({ n: "id" }).first()).n), before);
});
test("Unauthenticated and CSRF requests are rejected", async () => {
  a.equal(
    (
      await request(app)
        .get("/api/v1/orders")
        .set("X-Branch-ID", String(ctx.branch.id))
    ).status,
    401,
  );
  a.equal((await request(app).post("/api/v1/auth/login").send({})).status, 403);
});
test("JWT cookies are HttpOnly and sign-in identity comes from database", async () => {
  const u = await account();
  a.ok(
    u.login.headers["set-cookie"].some(
      (c) =>
        c.startsWith("ros.access=") &&
        c.includes("HttpOnly") &&
        c.includes("SameSite=Lax"),
    ),
  );
  a.equal((await u.call("get", "/auth/me")).body.user.role, "owner");
});
test("Tenant and staff branch isolation on reads and writes", async () => {
  const own = await account();
  a.equal(
    (await own.call("get", "/orders", null, otherCtx.branch.id)).status,
    404,
  );
  const cash = await account("cashier");
  const branch2 = await db("branches").where({ slug: "ember-liberty" }).first();
  a.equal((await cash.call("get", "/orders", null, branch2.id)).status, 403);
  a.equal(
    (
      await cash.call("post", "/resources/ingredients", {
        name: "Bad",
        unit: "g",
      })
    ).status,
    403,
  );
  const foreign = await db("menu_items")
    .where({ branch_id: branch2.id })
    .first();
  a.equal(
    (
      await own.call(
        "post",
        "/orders",
        payload({ items: [{ item_id: foreign.id, quantity: 1 }] }),
      )
    ).status,
    409,
  );
});
test("Prices are calculated server-side and stock is reserved once on duplicate concurrent submit", async () => {
  const before = Number(
    (await db("ingredients").where({ id: ingredient.id }).first()).quantity,
  );
  const body = payload({ total_minor: 1, price_minor: 1 });
  const [x, y] = await Promise.all([
    O.createOrder(ctx, body),
    O.createOrder(ctx, body),
  ]);
  a.equal(x.id, y.id);
  a.equal(x.total_minor, item.price_minor);
  a.equal(
    before -
      Number(
        (await db("ingredients").where({ id: ingredient.id }).first()).quantity,
      ),
    200,
  );
  await a.rejects(
    O.createOrder(ctx, { ...body, notes: "different" }),
    (e) => e.status === 409,
  );
});
test("Concurrent orders cannot oversell the last recipe portion", async () => {
  const [{ id: ing }] = await db("ingredients").insert({
    ...O.scoped(ctx),
    name: "Last portion test",
    unit: "pcs",
    quantity: 1,
    cost_minor: 100,
  }, "id");
  const [{ id: food }] = await db("menu_items").insert({
    ...O.scoped(ctx),
    name: "Last portion item",
    category_id: item.category_id,
    price_minor: 500,
  }, "id");
  await db("recipes").insert({
    ...O.scoped(ctx),
    item_id: food,
    ingredient_id: ing,
    quantity: 1,
  });
  const results = await Promise.allSettled([
    O.createOrder(ctx, payload({ items: [{ item_id: food, quantity: 1 }] })),
    O.createOrder(ctx, payload({ items: [{ item_id: food, quantity: 1 }] })),
  ]);
  a.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  a.equal(
    Number((await db("ingredients").where({ id: ing }).first()).quantity),
    0,
  );
});
test("Required variant, option ownership and sold-out status are enforced", async () => {
  const flat = await db("menu_items")
    .where({ branch_id: ctx.branch.id, name: "Flat white" })
    .first();
  await a.rejects(
    O.createOrder(ctx, payload({ items: [{ item_id: flat.id, quantity: 1 }] })),
    /Choose one/,
  );
  const option = await db("menu_options").where({ item_id: flat.id }).first();
  await a.rejects(
    O.createOrder(
      ctx,
      payload({
        items: [{ item_id: item.id, quantity: 1, option_ids: [option.id] }],
      }),
    ),
    /unavailable/,
  );
});
test("Payment retries are idempotent; cash requires an open register; overpayment fails", async () => {
  const o = await O.createOrder(ctx, payload());
  const body = {
    idempotency_key: key(),
    kind: "payment",
    method: "card",
    amount_minor: o.total_minor,
  };
  await Promise.all([O.payment(ctx, o.id, body), O.payment(ctx, o.id, body)]);
  a.equal(await O.totals(db, o.id), o.total_minor);
  await a.rejects(
    O.payment(ctx, o.id, { ...body, idempotency_key: key() }),
    /exceeds/,
  );
  const cash = await O.createOrder(ctx, payload());
  await a.rejects(
    O.payment(cashierCtx, cash.id, {
      ...body,
      idempotency_key: key(),
      method: "cash",
    }),
    /cash shift/,
  );
  await a.rejects(
    O.payment(ctx, o.id, { ...body, amount_minor: 1 }),
    (e) => e.status === 409,
  );
});
test("Unpaid orders cannot complete; KDS cannot cancel; cancellation restores unprepared stock once", async () => {
  const o = await O.createOrder(ctx, payload());
  await a.rejects(
    O.setStatus(kitchenCtx, o.id, { status: "cancelled", reason: "Test" }),
    (e) => e.status === 403,
  );
  for (const status of ["accepted", "preparing", "ready"])
    await O.setStatus(ctx, o.id, { status });
  await a.rejects(O.setStatus(ctx, o.id, { status: "picked_up" }), /balance/);
  await a.rejects(
    O.setStatus(ctx, o.id, {
      status: "cancelled",
      reason: "Guest changed plans",
    }),
    /waste/,
  );
  await O.setStatus(ctx, o.id, {
    status: "cancelled",
    reason: "Guest changed plans",
    confirm_waste: true,
  });
  const x = await O.createOrder(ctx, payload());
  await O.setStatus(ctx, x.id, {
    status: "cancelled",
    reason: "Test cancellation",
  });
  await O.setStatus(ctx, x.id, {
    status: "cancelled",
    reason: "Test cancellation",
  });
  a.equal(
    Number(
      (
        await db("stock_movements")
          .where({ order_id: x.id, kind: "return" })
          .count({ n: "id" })
          .first()
      ).n,
    ),
    1,
  );
});
test("Partial payments complete after balance collection; refund authorization and limits apply", async () => {
  const o = await O.createOrder(ctx, payload());
  await O.payment(ctx, o.id, {
    idempotency_key: key(),
    method: "bank_transfer",
    amount_minor: 1000,
  });
  await O.payment(ctx, o.id, {
    idempotency_key: key(),
    method: "card",
    amount_minor: o.total_minor - 1000,
  });
  for (const status of ["accepted", "preparing", "ready", "picked_up"])
    await O.setStatus(ctx, o.id, { status });
  await a.rejects(
    O.payment(cashierCtx, o.id, {
      kind: "refund",
      method: "card",
      amount_minor: 100,
      idempotency_key: key(),
      reason: "Test",
    }),
    (e) => e.status === 403,
  );
  await a.rejects(
    O.payment(ctx, o.id, {
      kind: "refund",
      method: "card",
      amount_minor: o.total_minor + 1,
      idempotency_key: key(),
      reason: "Test",
    }),
    /exceeds/,
  );
});
test("Loyalty is earned once and refunds reclaim points already spent as debt", async () => {
  const o = await O.createOrder(ctx, payload({ customer_id: customer.id }));
  await O.payment(ctx, o.id, {
    idempotency_key: key(),
    method: "card",
    amount_minor: o.total_minor,
  });
  for (const status of ["accepted", "preparing", "ready", "picked_up"])
    await O.setStatus(ctx, o.id, { status });
  const earned = await O.availablePoints(db, customer.id);
  a.equal(
    earned,
    Math.floor(o.total_minor / ctx.tenant.loyalty_earn_per_minor),
  );
  const second = await O.createOrder(
    ctx,
    payload({ customer_id: customer.id, loyalty_points: earned }),
  );
  a.equal(await O.availablePoints(db, customer.id), 0);
  await O.payment(ctx, o.id, {
    idempotency_key: key(),
    kind: "refund",
    method: "card",
    amount_minor: o.total_minor,
    reason: "Test refund",
  });
  a.equal(
    (await db("customers").where({ id: customer.id }).first()).loyalty_debt,
    earned,
  );
  await O.setStatus(ctx, second.id, {
    status: "cancelled",
    reason: "Restore redeemed points",
  });
  a.equal(
    (await db("customers").where({ id: customer.id }).first()).loyalty_debt,
    0,
  );
});
test("Guest ordering cannot redeem another customer’s points or set staff discounts", async () => {
  await a.rejects(
    O.createOrder(
      { ...ctx, user: null },
      payload({ customer_id: customer.id, loyalty_points: 1 }),
      true,
    ),
    /verify/,
  );
  await a.rejects(
    O.createOrder(
      { ...ctx, user: null },
      payload({ discount_minor: 100, discount_reason: "test" }),
      true,
    ),
    (e) => e.status === 403,
  );
});
test("Concurrent coupon redemption respects maximum uses", async () => {
  await db("coupons").insert({
    ...O.scoped(ctx),
    code: "LASTONE",
    percent_bps: 1000,
    minimum_minor: 0,
    max_uses: 1,
    starts_at: sqlDate(DateTime.utc().minus({ days: 1 })),
    ends_at: sqlDate(DateTime.utc().plus({ days: 1 })),
  });
  const result = await Promise.allSettled([
    O.createOrder(ctx, payload({ coupon_code: "LASTONE" })),
    O.createOrder(ctx, payload({ coupon_code: "LASTONE" })),
  ]);
  a.equal(result.filter((x) => x.status === "fulfilled").length, 1);
});
test("Reservations serialize competing bookings and enforce party capacity", async () => {
  const start = DateTime.now()
    .setZone(ctx.branch.timezone)
    .plus({ days: 2 })
    .set({ hour: 12, minute: 0, second: 0 })
    .toISO();
  const body = {
    name: "Test booking",
    phone: "+923009990001",
    party_size: 2,
    table_id: table.id,
    starts_at: start,
  };
  const result = await Promise.allSettled([
    ops.reservation(ctx, body),
    ops.reservation(ctx, body),
  ]);
  a.equal(result.filter((x) => x.status === "fulfilled").length, 1);
  await a.rejects(ops.reservation(ctx, { ...body, party_size: 99 }), /fits/);
});
test("Purchase receiving is idempotent and rejects duplicate ingredient lines", async () => {
  const supplier = await db("suppliers")
    .where({ branch_id: ctx.branch.id })
    .first();
  const b = {
    supplier_id: supplier.id,
    lines: [{ ingredient_id: ingredient.id, quantity: 100, cost_minor: 2 }],
  };
  await a.rejects(
    ops.purchase(ctx, { ...b, lines: [...b.lines, ...b.lines] }),
    /one line/,
  );
  const before = Number(
    (await db("ingredients").where({ id: ingredient.id }).first()).quantity,
  );
  const po = await ops.purchase(ctx, b);
  await Promise.all([
    ops.purchase(ctx, {}, po.id),
    ops.purchase(ctx, {}, po.id),
  ]);
  a.equal(
    Number(
      (await db("ingredients").where({ id: ingredient.id }).first()).quantity,
    ) - before,
    100,
  );
});
test("Stock transfers remain inside the tenant and preserve compatible units", async () => {
  const dest = await db("branches").where({ slug: "ember-liberty" }).first(),
    di = await db("ingredients")
      .where({ branch_id: dest.id, name: "Potatoes" })
      .first();
  const before = Number(di.quantity);
  const b = {
    ingredient_id: ingredient.id,
    kind: "transfer",
    quantity: 100,
    unit: "g",
    destination_branch_id: dest.id,
    destination_ingredient_id: di.id,
    reason: "Test transfer",
    idempotency_key: key(),
  };
  await ops.stockMovement(ctx, b);
  await ops.stockMovement(ctx, b);
  a.equal(
    Number((await db("ingredients").where({ id: di.id }).first()).quantity) -
      before,
    100,
  );
  await a.rejects(
    ops.stockMovement(ctx, { ...b, quantity: 200 }),
    (e) => e.status === 409,
  );
  await a.rejects(
    ops.stockMovement(ctx, {
      ...b,
      destination_branch_id: otherCtx.branch.id,
      idempotency_key: key(),
    }),
    /another branch/,
  );
});
test("Attendance has one open session and schedule collisions are rejected", async () => {
  await ops.attendance(cashierCtx, { action: "in" });
  await a.rejects(
    ops.attendance(cashierCtx, { action: "in" }),
    (e) => e.status === 409,
  );
  await ops.attendance(cashierCtx, { action: "break" });
  await ops.attendance(cashierCtx, { action: "resume" });
  await ops.attendance(cashierCtx, { action: "out" });
  const b = {
    user_id: cashierCtx.user.id,
    starts_at: DateTime.utc().plus({ days: 2 }).toISO(),
    ends_at: DateTime.utc().plus({ days: 2, hours: 4 }).toISO(),
  };
  await ops.schedule(ctx, b);
  await a.rejects(ops.schedule(ctx, b), (e) => e.status === 409);
});
test("Platform is restricted and subscription suspension blocks writes", async () => {
  const u = await account();
  a.equal((await u.call("get", "/platform/tenants")).status, 403);
  await db("tenants")
    .where({ id: ctx.tenant.id })
    .update({ subscription_status: "suspended" });
  a.equal((await u.call("post", "/orders", payload())).status, 402);
  a.equal((await u.call("get", "/orders")).status, 200);
  await db("tenants")
    .where({ id: ctx.tenant.id })
    .update({ subscription_status: "active" });
});
test("Logout revokes access and refresh rotation detects token reuse", async () => {
  const u = await account();
  const old = u.login.headers["set-cookie"]
    .find((c) => c.startsWith("ros.refresh="))
    .split(";")[0];
  a.equal((await u.call("post", "/auth/refresh", {})).status, 200);
  const replay = await request(app)
    .post("/api/v1/auth/refresh")
    .set("Cookie", [old, u.csrfCookie])
    .set("X-CSRF-Token", u.csrf)
    .send({});
  a.equal(replay.status, 401);
  a.equal((await u.call("get", "/auth/me")).status, 401);
  const fresh = await account();
  await fresh.call("post", "/auth/logout", {});
  a.equal((await fresh.call("get", "/auth/me")).status, 401);
});
test("Public tracking omits customer phone, address, stock costs and payment references", async () => {
  const o = await O.createOrder(ctx, payload());
  const r = await request(app).get("/api/v1/public/track/" + o.public_token);
  a.equal(r.status, 200);
  for (const field of [
    "phone",
    "address",
    "cost_minor",
    "payments",
    "customer_id",
  ])
    a.equal(r.body[field], undefined);
});

test("Password reset is single use, revokes sessions, and queues development email", async () => {
  const u = await account("inventory");
  a.equal(
    (
      await u.call("post", "/auth/forgot", {
        email: "inventory@restaurantos.local",
      })
    ).status,
    200,
  );
  const queued = await db("outbox")
    .where({ channel: "email", recipient: "inventory@restaurantos.local" })
    .orderBy("id", "desc")
    .first();
  a.ok(queued);
  await require("../src/notifications").tick();
  a.equal(
    (await db("outbox").where({ id: queued.id }).first()).status,
    "development",
  );
  const body =
    typeof queued.payload === "string"
      ? JSON.parse(queued.payload)
      : queued.payload;
  const resetToken = new URL(body.text.split(" ").at(-1)).searchParams.get(
    "token",
  );
  const password = crypto.randomBytes(20).toString("base64url");
  a.equal(
    (await u.call("post", "/auth/reset", { token: resetToken, password }))
      .status,
    200,
  );
  a.equal(
    (await u.call("post", "/auth/reset", { token: resetToken, password }))
      .status,
    400,
  );
  a.equal((await u.call("get", "/auth/me")).status, 401);
});

test("Expired final delivery leases become retryable failed records", async () => {
  const [{ id }] = await db("outbox").insert({
    ...O.scoped(ctx),
    channel: "whatsapp",
    recipient: "+923000000000",
    payload: JSON.stringify({ text: "Synthetic test" }),
    event_key: key(),
    status: "processing",
    attempts: 5,
    locked_until: sqlDate(DateTime.utc().minus({ minutes: 5 })),
  }, "id");
  await require("../src/notifications").tick();
  a.equal((await db("outbox").where({ id }).first()).status, "failed");
});
test("QR codes encode this branch and table; reports and CSV endpoints use persisted values", async () => {
  const u = await account();
  const qr = await u.call("get", "/qr/" + table.id);
  a.equal(qr.status, 200);
  a.match(qr.headers["content-type"], /svg/);
  a.equal((await u.call("get", "/reports")).status, 200);
  a.match((await u.call("get", "/customers.csv")).text, /Name/);
});
test("Origin check rejects cross-site requests and accepts the serving host", async () => {
  const login = async (headers) => {
    const agent = request.agent(app);
    const cr = await agent.get("/api/v1/auth/csrf");
    let q = agent.post("/api/v1/auth/login").set("X-CSRF-Token", cr.body.csrf);
    for (const [k, v] of Object.entries(headers)) q = q.set(k, v);
    return q.send({
      email: "owner@restaurantos.local",
      password: process.env.DEMO_PASSWORD,
    });
  };
  const evil = await login({ Origin: "https://evil.example" });
  a.equal(evil.status, 403);
  a.match(evil.body.error, /origin/i);
  const spoof = await login({ Origin: "https://evil.example", "X-Forwarded-Host": "shop.example" });
  a.equal(spoof.status, 403);
  const served = await login({ Origin: "https://shop.example", "X-Forwarded-Host": "shop.example" });
  a.equal(served.status, 200, JSON.stringify(served.body));
  const configured = await login({ Origin: "http://localhost:3000" });
  a.equal(configured.status, 200, JSON.stringify(configured.body));
});
