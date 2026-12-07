# Hostinger VPS deployment

This is a standard Node.js process deployment. It needs a VPS where you can install Node.js, MySQL and Nginx. Shared static hosting cannot run this backend. No Docker is used.

## 1. Prepare the VPS

Use a supported Linux distribution, install Node.js 22.13+ (24 was tested), MySQL 8 and Nginx, and configure a non-root deployment account. Point your domain's DNS A/AAAA record to the VPS. Allow HTTPS/HTTP and your SSH port in the firewall; keep Node port 3000 and MySQL private. A practical starting point is 2 vCPU and 4 GB RAM, then measure your actual workload. This is a sizing assumption, not a benchmark.

Upload/extract the source to `/var/www/restaurantos`, owned by the deployment account. Keep the application folder outside Nginx's static document root.

## 2. Create an empty production database

Use a privileged MySQL session to provision a database and separate migration/runtime users. Replace the example passwords before execution.

```sql
CREATE DATABASE restaurantos_live CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'restaurantos_migrate'@'localhost' IDENTIFIED BY 'REPLACE_WITH_UNIQUE_MIGRATION_PASSWORD';
GRANT ALL PRIVILEGES ON restaurantos_live.* TO 'restaurantos_migrate'@'localhost';
CREATE USER 'restaurantos_app'@'localhost' IDENTIFIED BY 'REPLACE_WITH_UNIQUE_RUNTIME_PASSWORD';
GRANT SELECT, INSERT, UPDATE, DELETE ON restaurantos_live.* TO 'restaurantos_app'@'localhost';
```

Use the migration account only for installation and future migrations. The runtime account does not need schema or database administration privileges. Restrict accounts further if you use a remote database; configure database TLS explicitly before connecting over an untrusted network. The supplied connection defaults assume a local database.

## 3. Configure and build

From the project folder:

```sh
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Put the generated value into `JWT_SECRET`. Set:

```dotenv
NODE_ENV=production
PORT=3000
HOST=127.0.0.1
APP_URL=https://restaurant.example.com
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=restaurantos_live
DB_USER=restaurantos_migrate
DB_PASSWORD=YOUR_MIGRATION_PASSWORD
TRUST_PROXY=1
NOTIFICATIONS_MODE=development
DEMO_PASSWORD=
```

Install and initialize:

```sh
npm ci
npm run db:migrate
npm run db:seed
npm run admin:create
npm run build
```

Production seed inserts only plan definitions. `admin:create` creates a platform administrator; use it to create the first restaurant, its owner and main branch. Then use the owner account to add menu data and staff. No demo password should be used on the live service.

Change `.env` to the runtime MySQL user/password. Restrict the file to the deployment account (`chmod 600 .env` on Linux). Keep `.env` out of version control and archives. Ensure `storage/uploads` and `storage/backups` are writable by the app account.

## 4. Run with PM2

Install PM2 for your deployment account using your normal Node package management policy. The included `deploy/ecosystem.config.cjs` uses one forked process, with working directory `/var/www/restaurantos`. Edit the directory if you deployed elsewhere.

```sh
pm2 start deploy/ecosystem.config.cjs
pm2 save
pm2 startup
```

Follow the exact startup command PM2 prints for your account. Confirm `pm2 status` and `pm2 logs restaurantos`. Use **one instance**: local Socket.IO rooms and in-memory request rate limits are not configured for a multi-process cluster. Adding more app processes requires a shared Socket.IO/rate-limit design and is outside this distribution's deployment model.

## 5. Nginx and HTTPS

Copy `deploy/nginx.conf.example` into your Nginx site configuration, change `server_name`, enable the site, run `nginx -t`, then reload Nginx. The one proxy location covers the website, API, uploads and realtime connections.

Install and use Certbot's Nginx integration to obtain a certificate for the domain and enable automatic HTTP-to-HTTPS redirection. Verify renewal with Certbot's dry-run procedure. Match `APP_URL` exactly to the public HTTPS origin; use one canonical domain.

Keep `TRUST_PROXY=1` only when there is exactly one trusted proxy in front of Node. Never expose Node directly while trusting arbitrary forwarded headers. The included server binds to loopback by default.

## 6. Verify the live configuration

Open your domain and sign in. Check these with synthetic restaurant records before real service:

1. Create a restaurant and assign staff to the intended branches.
2. Configure currency at tenant creation, timezone, opening hours, receipt footer, tax/service rates and delivery fees.
3. Add menu items, variants, allergens, ingredient stock and recipes.
4. Place a test order, open a cash shift, collect its balance, progress the kitchen ticket and print its receipt.
5. Test a reservation conflict, customer loyalty earn/redemption, stock receiving, branch isolation and a refund.
6. Configure SMTP; request and use a reset link. Configure WhatsApp and verify a consented test delivery/webhook.
7. Test on your actual phones, tablets, printer and terminal.
8. Verify `/api/v1/health/ready` returns HTTP 200; connect this endpoint to your preferred uptime monitor.

No live deployment, real message delivery, printer/terminal test, tax compliance certification, or server load benchmark was performed while creating this ZIP.

## Backups and restore

Install the MySQL `mysqldump` and `mysql` client tools. Set `MYSQLDUMP_BIN` or `MYSQL_BIN` in `.env` if the executables are not on PATH. Paths to Windows executables are supported. Use an account allowed to read the entire schema.

```sh
npm run backup
npm run restore -- storage/backups/your-backup.sql.gz restaurantos_restore_check
```

Backup streams a consistent InnoDB dump into gzip. Credentials are placed in a temporary restricted options file and removed afterward; they are not passed as command-line password arguments. Backups contain customer records and password hashes and must be protected.

Restore deliberately requires a **new database name** and refuses to overwrite the configured application database or an existing database. Inspect the restored data, then switch `DB_NAME` and restart only when you are ready. A failed restore may leave its new partial database for inspection. Restore only trusted SQL backups; SQL dumps contain executable database commands.

Also back up `storage/uploads` and keep an encrypted separate copy of environment secrets. Copy backups off the VPS, use your chosen retention policy, and periodically test restoration. The scripts do not silently delete old backups. A filesystem backup of uploads is separate from the transactional SQL snapshot; pause menu-image changes when an exact matching snapshot is necessary.

## Updates

Back up first. Build and test the new version in a separate release directory with the same lockfile. Use the migration account for `npm run db:migrate`, then return to the runtime account. Preserve `.env` and `storage`. Restart the PM2 application after switching the release. Review schema migrations before release; rolling the code back does not automatically undo a schema migration. Avoid running old code against an incompatible new schema.

## Reference documentation

- [Next.js custom server](https://nextjs.org/docs/pages/guides/custom-server)
- [PM2 ecosystem files](https://pm2.keymetrics.io/docs/usage/application-declaration/)
- [PM2 startup service](https://pm2.keymetrics.io/docs/usage/startup/)
- [Nginx WebSocket proxying](https://nginx.org/en/docs/http/websocket.html)
