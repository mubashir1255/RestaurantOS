const fs = require("node:fs"),
  path = require("node:path"),
  { spawnSync } = require("node:child_process");
const root = path.join(__dirname, "..");
let failed = false,
  count = 0;
function scan(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".next", "storage", ".git"].includes(e.name)) continue;
    const file = path.join(dir, e.name);
    if (e.isDirectory()) scan(file);
    else if (e.name.endsWith(".js")) {
      count++;
      const r = spawnSync(process.execPath, ["--check", file], {
        encoding: "utf8",
      });
      if (r.status !== 0) {
        failed = true;
        console.error(r.stderr);
      }
    }
  }
}
scan(root);
console.log(
  `${count} JavaScript files checked. JSX is checked by npm run build.`,
);
process.exitCode = failed ? 1 : 0;
