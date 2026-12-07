require("dotenv").config({ quiet: true });
const config = {
  client: "mysql2",
  connection: {
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database:
      process.env.NODE_ENV === "test"
        ? process.env.TEST_DB_NAME
        : process.env.DB_NAME,
    timezone: "Z",
    dateStrings: true,
    charset: "utf8mb4",
  },
  pool: {
    min: 0,
    max: 10,
    afterCreate(conn, done) {
      conn.query("SET time_zone = '+00:00'", (err) => done(err, conn));
    },
  },
  migrations: { directory: __dirname + "/migrations" },
  seeds: { directory: __dirname + "/seeds" },
};
module.exports = { development: config, production: config, test: config };
