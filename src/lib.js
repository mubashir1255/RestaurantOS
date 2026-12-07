const crypto = require("node:crypto");
const Decimal = require("decimal.js");
const { DateTime } = require("luxon");
class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const assert = (value, message, status = 400) => {
  if (!value) throw new AppError(message, status);
};
const token = (bytes = 24) => crypto.randomBytes(bytes).toString("base64url");
const hash = (value) =>
  crypto.createHash("sha256").update(String(value)).digest("hex");
function stable(value) {
  return Array.isArray(value)
    ? value.map(stable)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((k) => [k, stable(value[k])]),
        )
      : value;
}
const fingerprint = (value) => hash(JSON.stringify(stable(value)));
const json = (v, fallback = []) =>
  v == null ? fallback : typeof v === "string" ? JSON.parse(v) : v;
const utc = () => DateTime.utc().toFormat("yyyy-MM-dd HH:mm:ss");
const sqlDate = (dt) => dt.toUTC().toFormat("yyyy-MM-dd HH:mm:ss");
function integer(value, min = 0, max = 1000000000) {
  const n = Number(value);
  assert(
    Number.isSafeInteger(n) && n >= min && n <= max,
    `Enter a whole number between ${min} and ${max}.`,
  );
  return n;
}
const money = (value) => integer(value);
const ratio = (n, bps) =>
  new Decimal(n)
    .mul(bps)
    .div(10000)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
    .toNumber();
function quantity(value) {
  const n = new Decimal(value);
  assert(
    n.isFinite() && n.abs().lte(1000000000) && n.decimalPlaces() <= 3,
    "Quantity must have at most three decimal places.",
  );
  return n;
}
function inHours(dt, branch) {
  const t = dt.toFormat("HH:mm");
  return branch.opens_at <= branch.closes_at
    ? t >= branch.opens_at && t < branch.closes_at
    : t >= branch.opens_at || t < branch.closes_at;
}
function localTime(value, branch) {
  const d = DateTime.fromISO(String(value), { zone: branch.timezone });
  assert(d.isValid, "Enter a valid date and time.");
  return d;
}
function dateRange(query, branch) {
  const zone = branch.timezone;
  const now = DateTime.now().setZone(zone);
  const from = DateTime.fromISO(
    query.from || now.minus({ days: 6 }).toISODate(),
    { zone },
  ).startOf("day");
  const to = DateTime.fromISO(query.to || now.toISODate(), { zone })
    .plus({ days: 1 })
    .startOf("day");
  assert(
    from.isValid &&
      to.isValid &&
      to > from &&
      to.diff(from, "days").days <= 732,
    "Invalid report date range (maximum two years).",
  );
  return {
    from: sqlDate(from),
    to: sqlDate(to),
    fromDate: from.toISODate(),
    toDate: to.toISODate(),
  };
}
async function lockBranch(trx, ctx) {
  const b = await trx("branches")
    .where({ id: ctx.branch.id, tenant_id: ctx.tenant.id })
    .forUpdate()
    .first();
  assert(b && b.is_active, "Branch is unavailable.", 404);
  return b;
}
async function audit(trx, ctx, action, entity, id, details = {}) {
  await trx("audit_logs").insert({
    tenant_id: ctx.tenant?.id || null,
    branch_id: ctx.branch?.id || null,
    user_id: ctx.user?.id || null,
    action,
    entity,
    entity_id: String(id || ""),
    details: JSON.stringify(details),
  });
}
function csv(rows) {
  return (
    "\ufeff" +
    rows
      .map((row) =>
        row
          .map((v) => {
            let s = String(v ?? "");
            if (/^\s*[=+@-]/.test(s)) s = "'" + s;
            return '"' + s.replaceAll('"', '""') + '"';
          })
          .join(","),
      )
      .join("\r\n")
  );
}
module.exports = {
  AppError,
  assert,
  token,
  hash,
  fingerprint,
  json,
  utc,
  sqlDate,
  integer,
  money,
  ratio,
  quantity,
  inHours,
  localTime,
  dateRange,
  lockBranch,
  audit,
  csv,
  DateTime,
  Decimal,
};
