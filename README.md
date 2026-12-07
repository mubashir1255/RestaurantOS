# RestaurantOS

A runnable restaurant management application with a Next.js interface, Node.js + Express API, MySQL database, JWT authentication, and Socket.IO kitchen updates. Source is JavaScript and JSX. No Docker, TypeScript, Redis, or separate frontend/backend servers are required.

**Start here:** install Node.js and MySQL, extract this folder, then run the three commands below. This is source code with a reproducible dependency lockfile; Node, MySQL, and `node_modules` are not bundled.

## Run locally

Prerequisites:

- Node.js 22.13 or newer. The delivered code was tested with Node.js 24.19.
- MySQL 8.0 or 8.4 running locally. MySQL 8.4 was used for verification. XAMPP's bundled MariaDB is not the tested database.
- Internet access for the initial dependency installation.

Open a terminal **inside the extracted `restaurantos` folder**:

```sh
npm install
npm run setup
npm run dev
```

Open **http://localhost:3000**. On Windows, you can also double-click `start-local.cmd` after installing Node and MySQL.

In Windows PowerShell, use `npm.cmd install`, `npm.cmd run setup`, and `npm.cmd run dev` if `npm` is blocked by the PowerShell script policy. Extract to a normal local folder such as `C:\Projects\RestaurantOS`; avoid running it inside a ZIP viewer or a cloud-synced folder during installation.

Setup asks for your MySQL host, port, username, password, and a database name. It creates `.env`, generates a random JWT secret and demo password, creates the database, runs migrations, and adds fictional demo data. Password input in the terminal is visible. On subsequent runs it keeps your existing `.env` and data. If the database user cannot create databases, create the database yourself and give that user access before running setup.

Use `owner@restaurantos.local` and the **password printed by setup**. The password is also in the generated `.env` as `DEMO_PASSWORD`. No shared hardcoded login password is included in this ZIP.

| Demo login                     | Role                                          |
| ------------------------------ | --------------------------------------------- |
| `owner@restaurantos.local`     | All restaurant branches and settings          |
| `manager@restaurantos.local`   | Main branch operations and staff              |
| `cashier@restaurantos.local`   | Orders, POS, cash register, customers         |
| `waiter@restaurantos.local`    | Orders, POS, reservations                     |
| `kitchen@restaurantos.local`   | Kitchen tickets and attendance                |
| `inventory@restaurantos.local` | Inventory, purchases, attendance              |
| `platform@restaurantos.local`  | Platform and subscription administration      |
| `other@restaurantos.local`     | Separate demo restaurant for isolation checks |

All demo accounts use the generated demo password. The main restaurant has three branches. Non-owner demo staff are assigned to the first branch.

Public menu: **http://localhost:3000/menu/ember-gulberg**. Find table QR codes under **Tables & QR**.

## One application port

`server.js` creates one HTTP server. Express handles `/api/v1`, Socket.IO handles `/socket.io`, and Next.js handles the website. All browser requests use the same origin; no separate API URL or CORS setup is needed.

| Service                  | Local address                             |
| ------------------------ | ----------------------------------------- |
| Frontend                 | `http://localhost:3000`                   |
| Backend API              | `http://localhost:3000/api/v1`            |
| Realtime kitchen updates | `http://localhost:3000/socket.io`         |
| Database                 | MySQL TCP `3306`, configurable separately |

The database uses its own protocol and cannot share the HTTP port. On the VPS, Nginx serves the complete application over your domain's HTTPS port 443 and forwards everything to the same Node port 3000.

## Included workflows

- Menu categories, item availability, sizes, extras, dietary labels, allergens, and validated photo uploads.
- Public QR menus and guest ordering for table service, takeaway, and delivery. Configurable delivery zones, fees, minimum spend, opening hours, and scheduled order slots.
- POS with held bills, customer selection, coupons, authorized manual discounts, loyalty redemption, split/partial payments, cash/card/bank transfer records, refund reasons, and printable receipts.
- KDS with stations, ticket age, notes, allergens, status transitions, live updates and 20-second polling recovery.
- Tables, downloadable QR codes, reservations, capacity checks, overlap protection, waitlist, seating, completion, cancellations, and no-shows.
- Ingredients, units, recipes, low stock, receipt/adjustment/waste/transfer movements, suppliers, purchase orders, and idempotent receiving.
- Customer profiles, allergies, preferences, tags, order history, loyalty ledger, tiers, expiry, refund reversals, CSV export, coupons and guest feedback.
- Staff roles, assigned branches, account activation, shifts, attendance, breaks, audited corrections, and attendance CSV with basic late/absent indicators.
- Cash shifts, opening float, cash in/out, expected drawer, counted drawer, and variance.
- Sales, cash flow, estimated profit, popular items, channel mix, low stock, customer repeat counts, expense records and CSV reports.
- Multi-tenant and multi-branch access control; manually administered subscription status, plan limits, prices and renewals.
- Database notification outbox, development inbox, SMTP reset emails, WhatsApp Cloud API adapter, retries and signed delivery webhooks.
- Responsive administration, accessible form labels, native modal focus handling, empty/error/loading states, and A4/80 mm receipt layouts.

Read [the operating guide](docs/OPERATING_GUIDE.md) for a complete demonstration flow and important business rules.

## Plans

These are application defaults and can be changed by a platform administrator. Prices are USD subscription prices; each restaurant's transaction currency is configured separately.

| Plan       | Monthly price | Branches      | Active staff   | Included features                                                                |
| ---------- | ------------- | ------------- | -------------- | -------------------------------------------------------------------------------- |
| Basic      | $29           | 1             | 5              | Menu, orders/POS/KDS, reservations, customer records, cash register, overview    |
| Pro        | $79           | 3             | 30             | Basic plus inventory, purchases, attendance, loyalty, advanced reports, WhatsApp |
| Enterprise | $199+         | 50 by default | 500 by default | Pro with higher configurable limits and manual custom pricing                    |

This release records subscription plans and status; it does **not** automatically charge SaaS subscription fees.

## Production and integrations

See [Hostinger VPS deployment](docs/DEPLOYMENT.md) for MySQL provisioning, PM2, Nginx, HTTPS, environment changes, backups and updates. Production uses:

```sh
npm run build
npm start
```

Set `NODE_ENV=production`, `APP_URL=https://your-domain`, real database credentials, a unique JWT secret, and `TRUST_PROXY=1` behind the supplied Nginx configuration. Use a **new production database**, migrate it, seed plan definitions, and create a platform admin with `npm run admin:create`. Production seeding does not create demo accounts or demo sales.

WhatsApp and SMTP are in development mode by default. Real delivery needs your provider credentials and an approved WhatsApp template. The built-in POS works locally; a specific external POS, bank terminal, online payment gateway, fiscal printer or accounting provider needs its vendor API configuration and adapter work. See [integrations](docs/INTEGRATIONS.md). No third-party payment is charged by this application.

## Project structure

| Path                                                              | Purpose                                                            |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| `pages/`, `components/`, `styles/`, `lib/client.js`               | Next.js pages and interactive frontend                             |
| `server.js`                                                       | Shared HTTP and Socket.IO server                                   |
| `src/app.js`, `src/routes.js`, `src/public.js`, `src/platform.js` | Express API and middleware                                         |
| `src/auth.js`                                                     | JWT, sessions, password reset, CSRF, roles and scope               |
| `src/orders.js`, `src/operations.js`                              | Transactional business operations                                  |
| `src/resources.js`, `src/reports.js`, `src/notifications.js`      | CRUD validation, reporting and delivery worker                     |
| `migrations/`, `seeds/`, `knexfile.js`                            | MySQL schema and demo/plan seed                                    |
| `scripts/`                                                        | Setup, admin creation, verification, backup and restore            |
| `deploy/`                                                         | PM2 and Nginx examples                                             |
| `docs/`, `tests/`                                                 | Developer/operating documentation and automated tests              |
| `storage/`                                                        | Runtime uploads and backups; keep private except `/uploads` images |

## Verification

```sh
npm run check
npm test
npm run test:integration
npm run build
node --test tests/http.test.js
```

Integration tests create and remove a randomly named **separate** test database. The configured test database prefix is `TEST_DB_NAME`; the database user needs CREATE/DROP DATABASE permissions for these tests. The production HTTP smoke test requires the populated local demo database and a completed build. It uses temporary port 3900 and shuts the test server down afterward.

See [verification results and limits](docs/VERIFICATION.md). These checks are not a substitute for a restaurant acceptance test, provider integration test, or load/security audit on your VPS.

## Common setup problems

| Symptom                                   | Resolution                                                                                                                                                               |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `node` or `npm` not recognized            | Install Node.js and reopen your terminal.                                                                                                                                |
| `ECONNREFUSED` during setup               | Start MySQL and check `DB_HOST` / `DB_PORT` in `.env`.                                                                                                                   |
| `ER_ACCESS_DENIED_ERROR`                  | Correct the MySQL username/password and user grants.                                                                                                                     |
| Tables missing                            | Run `npm run db:migrate`, then `npm run db:seed`.                                                                                                                        |
| Port already in use                       | Stop the earlier app, or change both `PORT` and `APP_URL`.                                                                                                               |
| Cannot sign in after switching HTTP/HTTPS | Check `NODE_ENV`, `APP_URL`, proxy settings, and clear this site's stale cookies. Production auth cookies require HTTPS.                                                 |
| QR works on desktop but not phone         | `localhost` on a phone means the phone. For trusted local LAN testing set `HOST=0.0.0.0` and `APP_URL=http://YOUR_PC_LAN_IP:3000`, then restart and regenerate QR codes. |
| Cash payment rejected                     | Open your own cash shift before collecting cash.                                                                                                                         |
| Order rejected for low stock              | Receive ingredients and verify recipe units.                                                                                                                             |
| No WhatsApp delivery                      | Development messages appear in Notifications. Configure live credentials before expecting delivery.                                                                      |
| KDS shows polling mode                    | Orders still refresh every 20 seconds. Reload to reconnect realtime after session rotation or a network interruption.                                                    |

The original recovery-portal folder informed the familiar Node/Express/Knex layout. RestaurantOS is a separate restaurant-domain implementation; it does not require the recovery portal or its database.
