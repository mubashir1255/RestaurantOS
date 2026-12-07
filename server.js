require("dotenv").config({ quiet: true });
if (process.argv.includes("--production")) process.env.NODE_ENV = "production";
else if (process.argv.includes("--dev")) process.env.NODE_ENV = "development";
const http = require("node:http"),
  next = require("next"),
  cookie = require("cookie");
const { Server } = require("socket.io");
const db = require("./src/db");
const { createApp, errorHandler } = require("./src/app");
const { identity } = require("./src/auth");
async function main() {
  for (const name of ["DB_USER", "DB_NAME", "JWT_SECRET", "APP_URL"])
    if (!process.env[name]) throw Error(`Missing ${name}. Run npm run setup.`);
  if (
    process.env.JWT_SECRET.length < 40 ||
    process.env.JWT_SECRET.includes("GENERATE_")
  )
    throw Error("Generate a strong JWT_SECRET using setup.");
  const dev = process.env.NODE_ENV !== "production";
  if (
    !dev &&
    !process.env.APP_URL.startsWith("https://") &&
    !process.env.ALLOW_LOCAL_HTTP
  )
    throw Error("Production APP_URL must use HTTPS.");
  const arg = (n) => {
    const i = process.argv.indexOf(n);
    return i >= 0 ? process.argv[i + 1] : null;
  };
  const port = Number(arg("--port") || process.env.PORT || 3000),
    host = arg("--host") || process.env.HOST || "127.0.0.1";
  const web = next({ dev, hostname: host, port });
  await web.prepare();
  const app = createApp(),
    server = http.createServer(app);
  const io = new Server(server, {
    serveClient: false,
    allowRequest: (req, done) =>
      done(
        null,
        !req.headers.origin ||
          req.headers.origin === new URL(process.env.APP_URL).origin,
      ),
  });
  app.set("io", io);
  io.use(async (socket, next) => {
    const raw = cookie.parse(socket.request.headers.cookie || "")["ros.access"];
    const id = await identity(raw);
    if (!id) return next(Error("Sign in required."));
    socket.data.identity = id;
    socket.data.raw = raw;
    next();
  });
  io.on("connection", (socket) => {
    socket.on("join", async (branchId) => {
      try {
        const id = await identity(socket.data.raw);
        if (!id) return socket.disconnect(true);
        const branch = await db("branches")
          .where({
            id: Number(branchId),
            tenant_id: id.user.tenant_id,
            is_active: true,
          })
          .first();
        if (!branch) return;
        const allowed =
          id.user.role === "owner" ||
          (await db("user_branches")
            .where({ user_id: id.user.id, branch_id: branch.id })
            .first());
        if (allowed) {
          for (const room of socket.rooms)
            if (room.startsWith("branch:")) socket.leave(room);
          socket.join(`branch:${branch.id}`);
        }
      } catch {
        socket.disconnect(true);
      }
    });
    const check = setInterval(async () => {
      try {
        if (!(await identity(socket.data.raw))) socket.disconnect(true);
      } catch {
        socket.disconnect(true);
      }
    }, 10000);
    check.unref();
    socket.on("disconnect", () => clearInterval(check));
  });
  const upgrade = web.getUpgradeHandler();
  server.on("upgrade", (req, socket, head) => {
    if (!req.url.startsWith("/socket.io/")) upgrade(req, socket, head);
  });
  app.use((req, res) => web.getRequestHandler()(req, res));
  app.use(errorHandler);
  const stopWorker = require("./src/notifications").start();
  server.listen(port, host, () =>
    console.log(
      `RestaurantOS ready at ${process.env.APP_URL} — web, API and realtime on port ${port}`,
    ),
  );
  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    stopWorker();
    io.close();
    server.close();
    await web.close();
    await db.destroy();
    process.exit(0);
  }
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
main().catch(async (e) => {
  console.error("Startup failed:", e.message);
  await db.destroy();
  process.exitCode = 1;
});
