// Every /api/v1 request is handled by the Express app in src/app.js.
// Locally this runs inside `next dev`; on Vercel it is one serverless function.
import { waitUntil } from "@vercel/functions";
const { createApp, errorHandler } = require("../../../src/app");
const { tick } = require("../../../src/notifications");
const { checkEnv } = require("../../../src/config");

checkEnv();
// Next.js (locally) and Vercel (in production) always sit in front of this
// handler and set X-Forwarded-For, so trust at least that one hop.
if (!(Number(process.env.TRUST_PROXY) >= 1)) process.env.TRUST_PROXY = "1";
const app = createApp();
app.use(errorHandler);

// Deliver queued notifications in the background after responses: after every
// write (which may queue messages), and at most once a minute after reads so
// retries progress while the app is in use. tick() skips overlapping runs.
let lastRun = 0;
function afterResponse(req, res) {
  waitUntil(
    new Promise((resolve) => {
      res.once("finish", resolve);
      res.once("close", resolve);
    }).then(() => {
      const write = !["GET", "HEAD", "OPTIONS"].includes(req.method);
      if (!write && Date.now() - lastRun < 60000) return;
      lastRun = Date.now();
      return tick().catch((e) =>
        console.error("Notification worker:", e.code || e.name),
      );
    }),
  );
}

export const config = {
  api: { bodyParser: false, externalResolver: true, responseLimit: false },
};
export default function handler(req, res) {
  // Next pre-parses cookies onto req; cookie-parser skips requests that
  // already have req.cookies, which would leave signed cookies unread.
  delete req.cookies;
  afterResponse(req, res);
  return app(req, res);
}
