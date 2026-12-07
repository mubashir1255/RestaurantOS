const fs = require("node:fs"),
  path = require("node:path");
const { Client } = require("pg");
const { pgEnv, run, bin } = require("./pg-tools");
async function main() {
  const input = process.argv[2],
    target = process.argv[3];
  if (!input || !target)
    throw Error("Usage: npm run restore -- backup.dump postgres://user:pass@host:5432/EMPTY_DATABASE");
  const source = path.resolve(input);
  if (!fs.existsSync(source)) throw Error("Backup file not found.");
  const a = pgEnv(target), live = process.env.DATABASE_URL && pgEnv(process.env.DATABASE_URL);
  if (live && a.PGHOST === live.PGHOST && a.PGPORT === live.PGPORT && a.PGDATABASE === live.PGDATABASE)
    throw Error("Restore into a NEW, empty database; the configured application database is protected.");
  const c = new Client({
    host: a.PGHOST, port: Number(a.PGPORT), user: a.PGUSER, password: a.PGPASSWORD, database: a.PGDATABASE,
    ssl: a.PGSSLMODE === "require" ? { rejectUnauthorized: false } : false,
  });
  await c.connect();
  try {
    const { rows } = await c.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'");
    if (rows[0].n) throw Error("Target database already has tables in the public schema. Use an empty database.");
  } finally {
    await c.end();
  }
  await run(bin("pg_restore"), ["--no-owner", "--no-privileges", "--exit-on-error", "--dbname", a.PGDATABASE, source], a);
  console.log(`Restored into ${a.PGDATABASE}. Verify it before pointing DATABASE_URL at it.`);
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
