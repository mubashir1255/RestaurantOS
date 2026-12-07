const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { randomUUID } = require("node:crypto");
const { rateLimit } = require("express-rate-limit");
const db = require("./db");
const {
  assert,
  token,
  hash,
  json,
  utc,
  sqlDate,
  DateTime,
  audit,
} = require("./lib");
const permissions = {
  owner: [
    "dashboard",
    "orders",
    "sell",
    "refund",
    "menu",
    "reservations",
    "inventory",
    "customers",
    "staff",
    "settings",
    "attendance",
    "reports",
    "notifications",
  ],
  manager: [
    "dashboard",
    "orders",
    "sell",
    "refund",
    "menu",
    "reservations",
    "inventory",
    "customers",
    "staff",
    "attendance",
    "reports",
    "notifications",
  ],
  cashier: ["orders", "sell", "customers", "attendance"],
  waiter: ["orders", "sell", "reservations", "attendance"],
  kitchen: ["orders", "attendance"],
  inventory: ["inventory", "attendance"],
};
const options = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
});
function access(user, sid) {
  return jwt.sign({ sid, role: user.role }, process.env.JWT_SECRET, {
    algorithm: "HS256",
    subject: String(user.id),
    issuer: "restaurantos",
    audience: "restaurantos-web",
    expiresIn: `${Number(process.env.JWT_ACCESS_MINUTES || 15)}m`,
  });
}
function cookies(res, user, id, secret) {
  res.cookie("ros.access", access(user, id), {
    ...options(),
    maxAge: Number(process.env.JWT_ACCESS_MINUTES || 15) * 60000,
  });
  res.cookie("ros.refresh", `${id}.${secret}`, {
    ...options(),
    maxAge: Number(process.env.JWT_REFRESH_DAYS || 7) * 86400000,
  });
}
async function identity(raw) {
  try {
    const payload = jwt.verify(raw, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: "restaurantos",
      audience: "restaurantos-web",
    });
    const session = await db("sessions")
      .where({ id: payload.sid, user_id: Number(payload.sub), revoked: false })
      .where("expires_at", ">", utc())
      .first();
    if (!session) return null;
    const user = await db("users")
      .where({ id: session.user_id, is_active: true })
      .first();
    if (!user) return null;
    delete user.password_hash;
    return { user, session, expires: payload.exp };
  } catch {
    return null;
  }
}
async function requireAuth(req, res, next) {
  const id = await identity(req.cookies["ros.access"]);
  assert(id, "Please sign in.", 401);
  req.user = id.user;
  req.session = id.session;
  next();
}
function allow(permission) {
  return (req, res, next) => {
    assert(
      permissions[req.user.role]?.includes(permission),
      "Your role does not allow this action.",
      403,
    );
    next();
  };
}
function subscription(tenant) {
  assert(
    !["suspended", "cancelled"].includes(tenant.subscription_status),
    "Subscription is inactive. Contact the restaurant owner.",
    402,
  );
  if (tenant.subscription_until) {
    const until = DateTime.fromSQL(tenant.subscription_until, {
      zone: "utc",
    }).plus({ days: tenant.subscription_status === "past_due" ? 7 : 0 });
    assert(until > DateTime.utc(), "Subscription has expired.", 402);
  }
}
async function scope(req, res, next) {
  assert(req.user.tenant_id, "Select a restaurant account.", 403);
  const id = Number(req.get("X-Branch-ID") || req.query.branch_id);
  assert(Number.isInteger(id) && id > 0, "Choose a branch.");
  const branch = await db("branches")
    .where({ id, tenant_id: req.user.tenant_id, is_active: true })
    .first();
  assert(branch, "Branch not found.", 404);
  if (req.user.role !== "owner")
    assert(
      await db("user_branches")
        .where({ user_id: req.user.id, branch_id: id })
        .first(),
      "Branch not assigned.",
      403,
    );
  const tenant = await db("tenants").where({ id: branch.tenant_id }).first();
  req.ctx = { user: req.user, branch, tenant };
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) subscription(tenant);
  next();
}
async function features(ctx) {
  return json(
    (await db("plans").where({ id: ctx.tenant.plan }).first())?.features,
  );
}
function feature(name) {
  return async (req, res, next) => {
    assert(
      (await features(req.ctx)).includes(name),
      `This feature requires a plan with ${name}.`,
      402,
    );
    next();
  };
}
async function profile(user) {
  const branches = user.tenant_id
    ? await db("branches")
        .where({ tenant_id: user.tenant_id, is_active: true })
        .modify((q) => {
          if (user.role !== "owner")
            q.whereIn(
              "id",
              db("user_branches")
                .select("branch_id")
                .where({ user_id: user.id }),
            );
        })
    : [];
  const tenant = user.tenant_id
    ? await db("tenants").where({ id: user.tenant_id }).first()
    : null;
  const plan = tenant
    ? await db("plans").where({ id: tenant.plan }).first()
    : null;
  return {
    user,
    branches,
    tenant,
    permissions: permissions[user.role] || [],
    plan: plan ? { ...plan, features: json(plan.features) } : null,
  };
}
function csrf(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  assert(
    req.signedCookies["ros.csrf"] &&
      req.get("X-CSRF-Token") === req.signedCookies["ros.csrf"],
    "Security token expired. Reload and try again.",
    403,
  );
  // Same-origin check: the browser's Origin must be the configured APP_URL or
  // the host this request was served on (Vercel sets X-Forwarded-Host). The
  // second form keeps preview and renamed deployments working without
  // weakening the check: a cross-site page cannot send a matching Origin.
  const origin = req.get("Origin");
  let originHost = null;
  try {
    originHost = origin && new URL(origin).host;
  } catch {}
  const servedHost = req.get("X-Forwarded-Host") || req.get("Host");
  assert(
    !origin ||
      origin === new URL(process.env.APP_URL).origin ||
      (originHost && originHost === servedHost),
    "Unrecognized request origin.",
    403,
  );
  next();
}
function validPassword(password) {
  assert(
    typeof password === "string" &&
      Buffer.byteLength(password) >= 12 &&
      Buffer.byteLength(password) <= 72,
    "Password must be 12–72 bytes.",
  );
  return password;
}
const router = express.Router();
const authLimit = rateLimit({
  windowMs: 15 * 60000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
router.get("/csrf", (req, res) => {
  let value = req.signedCookies["ros.csrf"];
  if (!value) {
    value = token(32);
    res.cookie("ros.csrf", value, {
      ...options(),
      signed: true,
      maxAge: 86400000,
    });
  }
  res.json({ csrf: value });
});
router.post("/login", authLimit, async (req, res) => {
  const email = String(req.body.email || "")
    .trim()
    .toLowerCase();
  const user = await db("users").where({ email, is_active: true }).first();
  const valid = await bcrypt.compare(
    String(req.body.password || ""),
    user?.password_hash ||
      "$2b$12$Nb.LNxJVcyAZ.lGFVItdB.bLzVLbGCK/Xvqj28YBQsNRnkxPxvTB6",
  );
  assert(valid && user, "Email or password is incorrect.", 401);
  const id = randomUUID(),
    secret = token(32);
  await db("sessions").insert({
    id,
    user_id: user.id,
    refresh_hash: hash(secret),
    expires_at: sqlDate(
      DateTime.utc().plus({ days: Number(process.env.JWT_REFRESH_DAYS || 7) }),
    ),
  });
  cookies(res, user, id, secret);
  delete user.password_hash;
  await audit(
    db,
    { user, tenant: user.tenant_id ? { id: user.tenant_id } : null },
    "login",
    "session",
    id,
  );
  res.json(await profile(user));
});
router.post("/refresh", authLimit, async (req, res) => {
  const [id, secret] = String(req.cookies["ros.refresh"] || "").split(".");
  assert(id && secret, "Please sign in.", 401);
  const result = await db.transaction(async (trx) => {
    const s = await trx("sessions").where({ id }).forUpdate().first();
    if (!s || s.revoked || s.expires_at <= utc()) return null;
    if (s.refresh_hash !== hash(secret)) {
      await trx("sessions").where({ id }).update({ revoked: true });
      return null;
    }
    const user = await trx("users")
      .where({ id: s.user_id, is_active: true })
      .first();
    if (!user) return null;
    const next = token(32);
    await trx("sessions")
      .where({ id })
      .update({ refresh_hash: hash(next) });
    return { user, next };
  });
  assert(result, "Session expired. Please sign in.", 401);
  cookies(res, result.user, id, result.next);
  res.json({ ok: true });
});
router.post("/logout", async (req, res) => {
  const [id, secret] = String(req.cookies["ros.refresh"] || "").split(".");
  if (id && secret)
    await db("sessions")
      .where({ id, refresh_hash: hash(secret) })
      .update({ revoked: true });
  res.clearCookie("ros.access", options());
  res.clearCookie("ros.refresh", options());
  res.json({ ok: true });
});
router.get("/me", requireAuth, async (req, res) =>
  res.json(await profile(req.user)),
);
router.post("/password", requireAuth, async (req, res) => {
  const u = await db("users").where({ id: req.user.id }).first();
  assert(
    await bcrypt.compare(
      String(req.body.current_password || ""),
      u.password_hash,
    ),
    "Current password is incorrect.",
  );
  const password_hash = await bcrypt.hash(validPassword(req.body.password), 12);
  await db.transaction(async (t) => {
    await t("users").where({ id: u.id }).update({ password_hash });
    await t("sessions").where({ user_id: u.id }).update({ revoked: true });
    await audit(
      t,
      { user: u, tenant: u.tenant_id ? { id: u.tenant_id } : null },
      "password_change",
      "user",
      u.id,
    );
  });
  res.clearCookie("ros.access", options());
  res.clearCookie("ros.refresh", options());
  res.json({ ok: true });
});
router.post("/forgot", authLimit, async (req, res) => {
  const u = await db("users")
    .where({
      email: String(req.body.email || "")
        .trim()
        .toLowerCase(),
      is_active: true,
    })
    .first();
  if (u) {
    const secret = token(32);
    await db.transaction(async (t) => {
      await t("password_resets")
        .where({ user_id: u.id, used: false })
        .update({ used: true });
      await t("password_resets").insert({
        user_id: u.id,
        token_hash: hash(secret),
        expires_at: sqlDate(DateTime.utc().plus({ minutes: 30 })),
      });
      const b = u.tenant_id
        ? await t("branches").where({ tenant_id: u.tenant_id }).first()
        : null;
      await t("outbox").insert({
        tenant_id: u.tenant_id,
        branch_id: b?.id || null,
        channel: "email",
        recipient: u.email,
        event_key: "reset:" + hash(secret),
        payload: JSON.stringify({
          subject: "Reset your RestaurantOS password",
          text: `Reset within 30 minutes: ${process.env.APP_URL}/reset?token=${secret}`,
        }),
      });
    });
  }
  res.json({
    message: "If that account exists, a reset link has been queued.",
  });
});
router.post("/reset", authLimit, async (req, res) => {
  const password_hash = await bcrypt.hash(validPassword(req.body.password), 12);
  await db.transaction(async (t) => {
    const reset = await t("password_resets")
      .where({ token_hash: hash(req.body.token || ""), used: false })
      .where("expires_at", ">", utc())
      .forUpdate()
      .first();
    assert(reset, "Reset link is invalid or expired.");
    await t("users").where({ id: reset.user_id }).update({ password_hash });
    await t("password_resets").where({ id: reset.id }).update({ used: true });
    await t("sessions")
      .where({ user_id: reset.user_id })
      .update({ revoked: true });
  });
  res.json({ ok: true });
});
module.exports = {
  router,
  permissions,
  requireAuth,
  allow,
  scope,
  feature,
  features,
  subscription,
  profile,
  csrf,
  identity,
  validPassword,
};
