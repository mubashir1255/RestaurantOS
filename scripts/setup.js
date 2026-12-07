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
    console.log(
      "RestaurantOS setup. You need a PostgreSQL connection URL, e.g. from Supabase:\n" +
        "Project → Connect → Session pooler, or a local postgres://user:pass@127.0.0.1:5432/restaurantos",
    );
    const url = defaults
      ? process.env.DATABASE_URL || ""
      : (await rl.question("DATABASE_URL (input is visible): ")).trim();
    rl.close();
    if (!/^postgres(ql)?:\/\//.test(url))
      throw Error("DATABASE_URL must start with postgres:// or postgresql://");
    const values = {
      DATABASE_URL: url,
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
  if (!process.env.DATABASE_URL)
    throw Error("DATABASE_URL is missing from .env.");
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
    "Check that DATABASE_URL in .env is correct and the database is reachable. Re-run npm run setup.",
  );
  process.exitCode = 1;
});
