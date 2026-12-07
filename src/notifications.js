const nodemailer = require("nodemailer");
const db = require("./db");
const { json, utc, sqlDate, DateTime, assert } = require("./lib");
let busy = false;
async function deliver(row) {
  const p = json(row.payload, {});
  if (row.channel === "email") {
    assert(
      process.env.SMTP_HOST && process.env.SMTP_FROM,
      "SMTP is not configured.",
    );
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
        : undefined,
      connectionTimeout: 15000,
      socketTimeout: 20000,
    });
    const result = await transport.sendMail({
      from: process.env.SMTP_FROM,
      to: row.recipient,
      subject: p.subject,
      text: p.text,
    });
    return result.messageId;
  }
  for (const key of [
    "WHATSAPP_PHONE_NUMBER_ID",
    "WHATSAPP_TOKEN",
    "WHATSAPP_API_VERSION",
    "WHATSAPP_TEMPLATE_NAME",
  ])
    assert(process.env[key], `${key} is not configured.`);
  assert(
    /^v\d+\.\d+$/.test(process.env.WHATSAPP_API_VERSION),
    "Set a supported Meta Graph API version.",
  );
  const response = await fetch(
    `https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
    {
      method: "POST",
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: row.recipient.replace(/\D/g, ""),
        type: "template",
        template: {
          name: process.env.WHATSAPP_TEMPLATE_NAME,
          language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en_US" },
          components: [
            { type: "body", parameters: [{ type: "text", text: p.text }] },
          ],
        },
      }),
    },
  );
  const result = await response.json();
  assert(
    response.ok,
    `WhatsApp delivery failed (${response.status}, code ${result.error?.code || "unknown"}).`,
  );
  return result.messages?.[0]?.id || "";
}
async function tick() {
  if (busy) return;
  busy = true;
  try {
    // A worker crash on the final attempt must not leave a permanently leased row.
    await db("outbox")
      .where({ status: "processing" })
      .where("attempts", ">=", 5)
      .where("locked_until", "<=", utc())
      .update({
        status: "failed",
        locked_until: null,
        last_error:
          "Final delivery lease expired; verify provider status before retrying.",
      });
    for (let i = 0; i < 10; i++) {
      const row = await db.transaction(async (t) => {
        const r = await t("outbox")
          .whereIn("status", ["pending", "retry", "processing"])
          .where("attempts", "<", 5)
          .where((q) =>
            q
              .whereNull("next_attempt_at")
              .orWhere("next_attempt_at", "<=", utc()),
          )
          .where((q) =>
            q.whereNull("locked_until").orWhere("locked_until", "<=", utc()),
          )
          .orderBy("id")
          .forUpdate()
          .skipLocked()
          .first();
        if (!r) return null;
        await t("outbox")
          .where({ id: r.id })
          .update({
            status: "processing",
            attempts: r.attempts + 1,
            locked_until: sqlDate(DateTime.utc().plus({ minutes: 2 })),
          });
        return r;
      });
      if (!row) break;
      if (process.env.NOTIFICATIONS_MODE !== "live") {
        await db("outbox")
          .where({ id: row.id })
          .update({ status: "development", locked_until: null });
        continue;
      }
      try {
        const provider_id = await deliver(row);
        await db("outbox")
          .where({ id: row.id })
          .update({
            status: "sent",
            provider_id,
            locked_until: null,
            last_error: "",
            ...(row.channel === "email"
              ? {
                  payload: JSON.stringify({
                    subject: json(row.payload).subject,
                    text: "Message delivered; reset URL removed.",
                  }),
                }
              : {}),
          });
      } catch (e) {
        await db("outbox")
          .where({ id: row.id })
          .update({
            status: row.attempts >= 4 ? "failed" : "retry",
            locked_until: null,
            next_attempt_at: sqlDate(
              DateTime.utc().plus({ seconds: 30 * 2 ** row.attempts }),
            ),
            last_error: String(e.message).slice(0, 400),
          });
      }
    }
  } finally {
    busy = false;
  }
}
function start() {
  const timer = setInterval(
    () =>
      tick().catch((e) =>
        console.error("Notification worker:", e.code || e.name),
      ),
    10000,
  );
  timer.unref();
  return () => clearInterval(timer);
}
module.exports = { tick, start };
