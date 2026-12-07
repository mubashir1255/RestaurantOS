require("dotenv").config({ quiet: true });
const fs = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path"),
  { spawn } = require("node:child_process");
async function credentials() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "restaurantos-db-"));
  const file = path.join(dir, "client.cnf");
  const escape = (v) =>
    '"' +
    String(v || "")
      .replaceAll("\\", "\\\\")
      .replaceAll('"', '\\"')
      .replaceAll("\n", "\\n")
      .replaceAll("\r", "\\r") +
    '"';
  await fs.writeFile(
    file,
    "[client]\n" +
      Object.entries({
        host: process.env.DB_HOST || "127.0.0.1",
        port: process.env.DB_PORT || 3306,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        protocol: "TCP",
      })
        .map(([k, v]) => k + "=" + escape(v))
        .join("\n") +
      "\n",
    { mode: 0o600 },
  );
  return { file, cleanup: () => fs.rm(dir, { recursive: true, force: true }) };
}
function command(program, args, options = {}) {
  const child = spawn(program, args, {
    stdio: ["pipe", "pipe", "pipe"],
    ...options,
  });
  let stderr = "";
  child.stderr?.on("data", (d) => {
    stderr += d;
  });
  const done = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(
            Error(
              `${path.basename(program)} failed (${code}): ${stderr.slice(0, 500)}`,
            ),
          ),
    );
  });
  return { child, done };
}
function databaseName(name) {
  if (!/^[a-zA-Z0-9_]+$/.test(name || ""))
    throw Error(
      "Database name must contain letters, numbers or underscores only.",
    );
  return name;
}
module.exports = { credentials, command, databaseName };
