require("dotenv").config({ quiet: true });
const test = require("node:test"),
  a = require("node:assert/strict"),
  { spawn } = require("node:child_process");
let server;
const origin = "http://127.0.0.1:3900";
test.before(async () => {
  // Requires `npm run build` first. Uses the same `next start` path as Vercel.
  server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "-p", "3900", "-H", "127.0.0.1"], {
    cwd: require("node:path").join(__dirname, ".."),
    env: {
      ...process.env,
      APP_URL: "http://localhost:3900",
      ALLOW_LOCAL_HTTP: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", () => {});
  server.stderr.on("data", (d) => process.stderr.write(d));
  for (let i = 0; i < 90; i++) {
    try {
      if ((await fetch(origin + "/api/v1/health/live")).ok) return;
    } catch {}
    if (server.exitCode != null) throw Error("Production server exited.");
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw Error("Server did not become ready.");
});
test.after(async () => {
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
    await new Promise((r) => server.once("exit", r));
  }
});
test("Production Next pages and the Express API share one origin", async () => {
  const health = await fetch(origin + "/api/v1/health/ready");
  a.equal(health.status, 200);
  for (const route of [
    "/login",
    "/reset",
    "/admin/dashboard",
    "/menu/ember-gulberg",
    "/platform",
  ]) {
    const response = await fetch(origin + route);
    a.equal(response.status, 200, route);
    const html = await response.text();
    a.ok(html.includes("__NEXT_DATA__"), route);
    a.match(response.headers.get("content-security-policy"), /nonce-/);
  }
});
test("Every executable Next script receives the response nonce", async () => {
  const r = await fetch(origin + "/login"),
    html = await r.text(),
    nonce = r.headers.get("content-security-policy").match(/nonce-([^']+)/)[1];
  const scripts = html.match(/<script\b[^>]*>/g) || [];
  a.ok(scripts.length > 0);
  for (const s of scripts) a.ok(s.includes(`nonce="${nonce}"`), s);
});
test("Published menu API works on the same origin without frontend backend URL configuration", async () => {
  const r = await fetch(origin + "/api/v1/public/menu/ember-gulberg");
  a.equal(r.status, 200);
  const m = await r.json();
  a.ok(m.items.length >= 8);
  a.equal(m.currency, "PKR");
});
