// Fail fast with a clear message when required settings are missing.
function checkEnv() {
  for (const name of ["DATABASE_URL", "JWT_SECRET", "APP_URL"])
    if (!process.env[name]) throw Error(`Missing ${name}. See .env.example.`);
  if (
    process.env.JWT_SECRET.length < 40 ||
    process.env.JWT_SECRET.includes("GENERATE_")
  )
    throw Error("Set a strong JWT_SECRET (at least 40 random characters).");
  if (
    process.env.NODE_ENV === "production" &&
    !process.env.APP_URL.startsWith("https://") &&
    !process.env.ALLOW_LOCAL_HTTP
  )
    throw Error("Production APP_URL must use HTTPS.");
}
module.exports = { checkEnv };
