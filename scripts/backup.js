const fs = require("node:fs"),
  fsp = require("node:fs/promises"),
  path = require("node:path"),
  { pipeline } = require("node:stream/promises"),
  { createGzip } = require("node:zlib");
const { credentials, command, databaseName } = require("./mysql-tools");
async function main() {
  const name = databaseName(process.env.DB_NAME),
    dir = path.resolve(process.env.BACKUP_DIR || "storage/backups");
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  const file = path.join(
    dir,
    `${name}-${new Date().toISOString().replace(/[:.]/g, "-")}.sql.gz`,
  );
  const auth = await credentials();
  try {
    const { child, done } = command(process.env.MYSQLDUMP_BIN || "mysqldump", [
      `--defaults-extra-file=${auth.file}`,
      "--single-transaction",
      "--quick",
      "--no-tablespaces",
      "--set-gtid-purged=OFF",
      "--skip-add-drop-table",
      name,
    ]);
    child.stdin.end();
    await Promise.all([
      pipeline(
        child.stdout,
        createGzip(),
        fs.createWriteStream(file, { flags: "wx", mode: 0o600 }),
      ),
      done,
    ]);
    console.log("Database backup saved: " + file);
    console.log(
      "Also copy storage/uploads and keep .env in a separate encrypted secret backup.",
    );
  } catch (e) {
    await fsp.rm(file, { force: true });
    throw e;
  } finally {
    await auth.cleanup();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
