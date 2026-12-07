require("dotenv").config({ quiet: true });
const readline = require("node:readline/promises"),
  bcrypt = require("bcryptjs");
const db = require("../src/db");
const { validPassword } = require("../src/auth");
async function main() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const name = (await rl.question("Platform administrator name: ")).trim(),
      email = (await rl.question("Email: ")).trim().toLowerCase(),
      password = await rl.question("Password (visible input; 12–72 bytes): ");
    if (!name || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw Error("Enter a valid name and email.");
    if (await db("users").where({ email }).first())
      throw Error("That email already exists. No account changed.");
    await db("users").insert({
      name,
      email,
      password_hash: await bcrypt.hash(validPassword(password), 12),
      role: "superadmin",
      tenant_id: null,
    });
    console.log("Platform administrator created. Sign in at /login.");
  } finally {
    rl.close();
    await db.destroy();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
