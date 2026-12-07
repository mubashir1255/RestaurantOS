require("dotenv").config({ quiet: true });
const types = require("pg").types;

// Keep the value shapes the application was written against:
// timestamps/dates as "YYYY-MM-DD HH:MM:SS" UTC strings, COUNT/SUM results as
// numbers, and booleans as 1/0 (the UI compares flags with 0 and 1).
types.setTypeParser(1114, (v) => v); // timestamp without time zone
types.setTypeParser(1082, (v) => v); // date
types.setTypeParser(20, (v) => {
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : v;
}); // int8 (COUNT, SUM of integers, bigint columns)
types.setTypeParser(16, (v) => (v === "t" ? 1 : 0)); // boolean

function connection() {
  const raw =
    process.env.NODE_ENV === "test"
      ? process.env.TEST_DATABASE_URL
      : process.env.DATABASE_URL;
  if (!raw) return {};
  const url = new URL(raw);
  // The `ssl` option below decides TLS; a URL sslmode would override it.
  url.searchParams.delete("sslmode");
  const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n");
  return {
    connectionString: url.toString(),
    ssl: local
      ? false
      : ca
        ? { ca, rejectUnauthorized: true }
        : { rejectUnauthorized: false },
  };
}

const config = {
  client: "pg",
  connection,
  // Serverless functions keep few connections; Supabase's pooler multiplexes.
  pool: { min: 0, max: Number(process.env.DB_POOL_MAX || 5) },
  migrations: { directory: __dirname + "/migrations" },
  seeds: { directory: __dirname + "/seeds" },
};
module.exports = { development: config, production: config, test: config };
