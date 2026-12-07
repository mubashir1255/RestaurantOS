const fsp = require("node:fs/promises"),
  path = require("node:path");
const { pgEnv, run, bin } = require("./pg-tools");
async function main() {
  const env = pgEnv(process.env.DATABASE_URL),
    dir = path.resolve(process.env.BACKUP_DIR || "storage/backups");
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  const file = path.join(
    dir,
    `${env.PGDATABASE}-${new Date().toISOString().replace(/[:.]/g, "-")}.dump`,
  );
  try {
    // Custom format is compressed and restores selectively with pg_restore.
    await run(bin("pg_dump"), ["--format=custom", "--no-owner", "--no-privileges", "--schema=public", "--file", file], env);
    await fsp.chmod(file, 0o600);
    console.log("Database backup saved: " + file);
    console.log("Uploaded images live in Supabase Storage (or storage/uploads locally); back those up separately.");
  } catch (e) {
    await fsp.rm(file, { force: true });
    throw e;
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
