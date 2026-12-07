require("dotenv").config({ quiet: true });
const { spawn } = require("node:child_process");
// Connection details go to pg_dump/pg_restore through PG* environment
// variables, never as command-line arguments (which other users can see).
function pgEnv(databaseUrl) {
  if (!databaseUrl) throw Error("DATABASE_URL is not set.");
  const u = new URL(databaseUrl);
  const local = ["localhost", "127.0.0.1", "::1"].includes(u.hostname);
  return {
    ...process.env,
    PGHOST: u.hostname,
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.slice(1)) || "postgres",
    PGSSLMODE: local ? "disable" : "require",
  };
}
function run(bin, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { env, stdio: ["ignore", "inherit", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) =>
      reject(Error(`Could not run ${bin}: ${e.code}. Install the PostgreSQL client tools or set PG_BIN_DIR.`)),
    );
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(Error(`${bin} failed (${code}): ${err.trim().slice(0, 600)}`)),
    );
  });
}
const bin = (name) =>
  process.env.PG_BIN_DIR ? require("node:path").join(process.env.PG_BIN_DIR, name) : name;
module.exports = { pgEnv, run, bin };
