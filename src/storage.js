// Menu photo storage. With SUPABASE_URL + SUPABASE_SECRET_KEY set (Vercel),
// files go to a public Supabase Storage bucket; otherwise to UPLOAD_DIR on
// disk (local development). Either way the stored URL is /uploads/<file>,
// which next.config.js rewrites to the right place.
const crypto = require("node:crypto"),
  fs = require("node:fs/promises"),
  path = require("node:path");
let client;
function supabase() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) return null;
  client ||= require("@supabase/supabase-js").createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SECRET_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  return client;
}
async function saveImage(buffer) {
  const file = crypto.randomBytes(16).toString("hex") + ".webp";
  const sb = supabase();
  if (sb) {
    const { error } = await sb.storage
      .from(process.env.SUPABASE_BUCKET || "uploads")
      .upload(file, buffer, {
        contentType: "image/webp",
        cacheControl: "2592000",
        upsert: false,
      });
    if (error) throw Object.assign(Error("Image storage failed."), { cause: error });
  } else {
    const dir = path.resolve(process.env.UPLOAD_DIR || "storage/uploads");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, file), buffer, { flag: "wx" });
  }
  return "/uploads/" + file;
}
module.exports = { saveImage };
