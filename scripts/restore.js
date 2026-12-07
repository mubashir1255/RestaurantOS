const fs = require("node:fs"),
  path = require("node:path"),
  { pipeline } = require("node:stream/promises"),
  { createGunzip } = require("node:zlib");
const mysql = require("mysql2/promise");
const { credentials, command, databaseName } = require("./mysql-tools");
async function main() {
  const input = process.argv[2],
    target = process.argv[3];
  if (!input || !target)
    throw Error("Usage: npm run restore -- backup.sql.gz NEW_EMPTY_DATABASE");
  databaseName(target);
  if (target === process.env.DB_NAME)
    throw Error(
      "Restore into a NEW database; the configured application database is protected.",
    );
  const source = path.resolve(input);
  if (!fs.existsSync(source)) throw Error("Backup file not found.");
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });
  try {
    const [found] = await conn.query(
      "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?",
      [target],
    );
    if (found.length)
      throw Error("Target database already exists. Choose a new name.");
    await conn.query(
      `CREATE DATABASE \`${target}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } finally {
    await conn.end();
  }
  const auth = await credentials();
  try {
    const { child, done } = command(process.env.MYSQL_BIN || "mysql", [
      `--defaults-extra-file=${auth.file}`,
      target,
    ]);
    child.stdout.resume();
    const sourceStream = fs.createReadStream(source);
    await Promise.all([
      source.endsWith(".gz")
        ? pipeline(sourceStream, createGunzip(), child.stdin)
        : pipeline(sourceStream, child.stdin),
      done,
    ]);
    console.log(
      `Restored to ${target}. Verify it before changing DB_NAME or restarting the app.`,
    );
  } finally {
    await auth.cleanup();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
