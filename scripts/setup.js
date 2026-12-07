const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const readline = require("node:readline/promises");
async function main() {
  process.chdir(path.join(__dirname, ".."));
  const defaults = process.argv.includes("--defaults");
  if (!fs.existsSync(".env")) {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    const ask = async (label, value) =>
      defaults ? value : (await rl.question(`${label} [${value}]: `)) || value;
    console.log(
      "RestaurantOS setup. MySQL must already be installed and running.",
    );
    const host = await ask("MySQL host", process.env.DB_HOST || "127.0.0.1"),
      port = await ask("MySQL port", process.env.DB_PORT || "3306"),
      user = await ask("MySQL user", process.env.DB_USER || "root");
    const password = defaults
      ? process.env.DB_PASSWORD || ""
      : await rl.question("MySQL password (input is visible; blank if none): ");
    const name = await ask(
      "Database name",
      process.env.DB_NAME || "restaurantos",
    );
    rl.close();
    if (!/^[a-zA-Z0-9_]+$/.test(name))
      throw Error(
        "Database name may contain only letters, digits, and underscores.",
      );
    const values = {
      DB_HOST: host,
      DB_PORT: port,
      DB_USER: user,
      DB_PASSWORD: password,
      DB_NAME: name,
      JWT_SECRET: crypto.randomBytes(48).toString("hex"),
      DEMO_PASSWORD: crypto.randomBytes(15).toString("base64url"),
    };
    let example = fs.readFileSync(".env.example", "utf8");
    for (const [k, v] of Object.entries(values)) {
      if (/[\r\n]/.test(v))
        throw Error("Environment values must be single line.");
      const quote = !v.includes("'") ? "'" : !v.includes('"') ? '"' : null;
      if (!quote)
        throw Error(
          "Use a database password without both quote characters, or create .env manually.",
        );
      example = example.replace(
        new RegExp(`^${k}=.*$`, "m"),
        () => `${k}=${quote}${v}${quote}`,
      );
    }
    fs.writeFileSync(".env", example, { flag: "wx", mode: 0o600 });
    console.log("Created .env with a unique JWT secret and demo password.");
  }
  require("dotenv").config({ quiet: true });
  const mysql = require("mysql2/promise");
  const name = process.env.DB_NAME;
  if (!/^[a-zA-Z0-9_]+$/.test(name)) throw Error("Invalid DB_NAME.");
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });
  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } finally {
    await conn.end();
  }
  const db = require("../src/db");
  try {
    await db.migrate.latest();
    await db.seed.run();
  } finally {
    await db.destroy();
  }
  console.log(
    "\nSetup complete. Run npm run dev, then open http://localhost:3000",
  );
  if (process.env.NODE_ENV !== "production")
    console.log(
      `Demo owner: owner@restaurantos.local\nDemo password: ${process.env.DEMO_PASSWORD}\nOther roles: manager, cashier, waiter, kitchen, inventory @restaurantos.local\nPlatform administrator: platform@restaurantos.local\nAll demo accounts use the generated password above. Change it before live use.`,
    );
}
main().catch((e) => {
  console.error("Setup failed:", e.code || e.message);
  console.error(
    "Check that MySQL is running and the DB_* values in .env are correct. Re-run npm run setup.",
  );
  process.exitCode = 1;
});
