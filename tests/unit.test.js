const test = require("node:test"),
  a = require("node:assert/strict");
process.env.JWT_SECRET = "unit-test-only-secret-".repeat(4);
const {
  ratio,
  integer,
  fingerprint,
  csv,
  inHours,
  DateTime,
} = require("../src/lib");
const { convert } = require("../src/operations");
const db = require("../src/db");
test.after(() => db.destroy());
test("Money rounding uses decimal half-up rather than floating-point truncation", () => {
  a.equal(ratio(101, 5000), 51);
  a.equal(ratio(1999, 750), 150);
});
test("Money rejects unsafe, negative, and fractional values", () => {
  for (const v of [-1, 0.5, Infinity, "x", Number.MAX_SAFE_INTEGER])
    a.throws(() => integer(v));
  a.equal(integer("42000"), 42000);
});
test("Stock conversions preserve dimensions and precision", () => {
  a.equal(convert(2.5, "kg", "g").toString(), "2500");
  a.equal(convert(250, "ml", "l").toString(), "0.25");
  a.throws(() => convert(1, "kg", "ml"));
});
test("Idempotency fingerprint is independent of object key order", () => {
  a.equal(
    fingerprint({ a: 1, b: { d: 2, c: 3 } }),
    fingerprint({ b: { c: 3, d: 2 }, a: 1 }),
  );
  a.notEqual(fingerprint({ a: 1 }), fingerprint({ a: 2 }));
});
test("CSV escapes spreadsheet formulas, quotes, commas and newlines", () => {
  const s = csv([["=1+1", "normal", 'a"b', "a,b", "line\nbreak"]]);
  a.match(s, /"'=1\+1"/);
  a.match(s, /"a""b"/);
  a.match(s, /"a,b"/);
});
test("Opening hours support overnight service and exclude closing time", () => {
  const b = { opens_at: "18:00", closes_at: "02:00" };
  a.equal(inHours(DateTime.fromISO("2026-09-06T23:30"), b), true);
  a.equal(inHours(DateTime.fromISO("2026-09-06T01:30"), b), true);
  a.equal(inHours(DateTime.fromISO("2026-09-06T02:00"), b), false);
  a.equal(inHours(DateTime.fromISO("2026-09-06T12:00"), b), false);
});
