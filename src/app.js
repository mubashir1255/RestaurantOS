const express = require("express"),
  helmet = require("helmet"),
  cookieParser = require("cookie-parser"),
  crypto = require("node:crypto"),
  path = require("node:path");
const { rateLimit } = require("express-rate-limit");
const { ZodError } = require("zod");
const db = require("./db");
const auth = require("./auth");
const { assert } = require("./lib");
function createApp() {
  const app = express();
  app.disable("x-powered-by");
  const trust = Number(process.env.TRUST_PROXY || 0);
  if (trust) app.set("trust proxy", trust);
  app.use(
    helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }),
  );
  app.use((req, res, next) => {
    const nonce = crypto.randomBytes(16).toString("base64");
    const dev = process.env.NODE_ENV !== "production";
    const csp = `default-src 'self'; script-src 'self' 'nonce-${nonce}'${dev ? " 'unsafe-eval'" : ""}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'${dev ? " ws: wss:" : ""}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`;
    res.set("Content-Security-Policy", csp);
    req.headers["x-nonce"] = nonce;
    req.headers["content-security-policy"] = csp;
    next();
  });
  app.get("/api/v1/health/live", (req, res) =>
    res.json({ ok: true, service: "RestaurantOS" }),
  );
  app.get("/api/v1/health/ready", async (req, res) => {
    await db.raw("SELECT 1");
    res.json({ ok: true, database: "connected" });
  });
  app.get("/api/v1/webhooks/whatsapp", (req, res) => {
    assert(
      process.env.WHATSAPP_VERIFY_TOKEN &&
        req.query["hub.verify_token"] === process.env.WHATSAPP_VERIFY_TOKEN &&
        req.query["hub.mode"] === "subscribe",
      "Invalid verification token.",
      403,
    );
    res.type("text/plain").send(String(req.query["hub.challenge"] || ""));
  });
  app.post(
    "/api/v1/webhooks/whatsapp",
    express.raw({ type: "application/json", limit: "256kb" }),
    async (req, res) => {
      assert(
        process.env.WHATSAPP_APP_SECRET,
        "Webhook is not configured.",
        503,
      );
      const expected =
        "sha256=" +
        crypto
          .createHmac("sha256", process.env.WHATSAPP_APP_SECRET)
          .update(req.body)
          .digest("hex");
      const actual = String(req.get("X-Hub-Signature-256") || "");
      assert(
        actual.length === expected.length &&
          crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(expected)),
        "Invalid webhook signature.",
        403,
      );
      const b = JSON.parse(req.body.toString());
      for (const e of b.entry || [])
        for (const c of e.changes || [])
          for (const s of c.value?.statuses || []) {
            if (["sent", "delivered", "read", "failed"].includes(s.status))
              await db("outbox")
                .where({ provider_id: s.id })
                .update({
                  status: s.status,
                  last_error:
                    s.status === "failed"
                      ? `Provider delivery error ${s.errors?.[0]?.code || ""}`
                      : "",
                });
          }
      res.json({ ok: true });
    },
  );
  app.use(
    "/api/v1",
    rateLimit({
      windowMs: 60000,
      limit: 500,
      standardHeaders: "draft-8",
      legacyHeaders: false,
    }),
    express.json({ limit: "256kb" }),
    cookieParser(process.env.JWT_SECRET),
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      next();
    },
    auth.csrf,
  );
  app.use("/api/v1/auth", auth.router);
  app.use("/api/v1/public", require("./public").router);
  app.use("/api/v1/platform", require("./platform").router);
  app.use("/api/v1", require("./routes").router);
  app.use("/api/v1", (req, res) =>
    res.status(404).json({ error: "API endpoint not found." }),
  );
  app.use(
    "/uploads",
    express.static(path.resolve(process.env.UPLOAD_DIR || "storage/uploads"), {
      dotfiles: "deny",
      immutable: true,
      maxAge: "30d",
      index: false,
    }),
  );
  return app;
}
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  let status = err.status || 500,
    message = err.message;
  if (err instanceof ZodError) {
    status = 400;
    message = err.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
  }
  if (err.code === "ER_DUP_ENTRY") {
    status = 409;
    message = "A record with these unique details already exists.";
  }
  if (err.code === "LIMIT_FILE_SIZE") {
    status = 400;
    message = "Image must be at most 5 MB.";
  }
  if (err.type === "entity.parse.failed") {
    status = 400;
    message = "Invalid JSON request.";
  }
  if (status >= 500) {
    console.error(
      JSON.stringify({
        error: err.code || err.name,
        method: req.method,
        path: req.path,
      }),
    );
    message = "Something went wrong. Please try again.";
  }
  res.status(status).json({ error: message });
}
module.exports = { createApp, errorHandler };
