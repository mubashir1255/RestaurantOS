# Deploying to Supabase + Vercel

RestaurantOS runs as a Next.js app on Vercel. The Express API in `src/` is
served by one Vercel Function (`pages/api/v1/[...path].js`), the database is
Supabase PostgreSQL, and menu photos go to Supabase Storage. No server to manage.

Costs: both have free plans, good for a demo. Vercel's free (Hobby) plan is
for non-commercial use only, and Supabase pauses free projects after about a
week without activity. For a restaurant using it for real, upgrade both to
their paid plans in their dashboards (no code changes). Check current terms
and prices on their sites.

## 1. Create the Supabase project

1. Create a project at supabase.com. Save the database password you choose.
2. **Storage → New bucket** named `uploads`, set to **Public**.
3. **Project → Connect** gives two connection strings you need:
   - **Session pooler** (port 5432): for running migrations from your computer.
   - **Transaction pooler** (port 6543): for Vercel at runtime.
4. **Project Settings → API keys**: copy the project URL and a **secret** key
   (server-only; never put it in a `NEXT_PUBLIC_` variable or browser code).

## 2. Create the tables (from your computer)

Put the **session pooler** URL in `.env` as `DATABASE_URL`, then:

```sh
npm ci
npm run db:migrate
```

Then choose:

- **Demo**: `npm run db:seed` with `NODE_ENV=development` and a `DEMO_PASSWORD`
  in `.env` loads the fictional demo restaurant and demo accounts
  (`npm run setup` does migrate + seed and generates the passwords).
- **Real restaurant**: `NODE_ENV=production npm run db:seed` inserts only plan
  definitions. Then `npm run admin:create` makes a platform administrator, who
  creates the restaurant, its owner and main branch from the app.

The migration enables Row Level Security on every table with no policies. The
app connects as the database owner and is unaffected, while Supabase's public
Data API (anon/authenticated keys) cannot read or write the tables.

## 3. Deploy on Vercel

1. Import the GitHub repository in Vercel (framework: Next.js, defaults are fine).
2. Add these environment variables (Production, and Preview if you use it):

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Supabase **transaction pooler** URL (port 6543) |
| `JWT_SECRET` | 96 hex chars: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `APP_URL` | Your public URL, e.g. `https://restaurantos.vercel.app` (must be HTTPS) |
| `NODE_ENV` | `production` |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | the Supabase secret key |
| `SUPABASE_BUCKET` | `uploads` |
| `DB_POOL_MAX` | `3` |
| `NOTIFICATIONS_MODE` | `development` until SMTP/WhatsApp are configured, then `live` |

3. Deploy. Then set `APP_URL` to the final domain and redeploy if it changed
   (password-reset links use it).
4. Check `https://<your-domain>/api/v1/health/ready` returns `{"ok":true,...}`.

`SUPABASE_URL` is read at build time for the `/uploads/*` rewrite, so redeploy
after changing it.

## How the Vercel version differs from the old VPS version

- **Kitchen display** refreshes every 15 seconds while visible (Socket.IO needs
  a long-running server, which Vercel Functions are not).
- **Notifications** (reset emails, WhatsApp) are delivered in the background
  right after each write request, and retried at most once a minute while the
  app is in use. A scheduled retry job for idle periods is not configured yet.
- **Rate limits** are kept in each function instance's memory, so they are
  per instance rather than global.

## Verify before real use

With test records: create a restaurant and staff, set timezone, hours, taxes
and fees, add menu items with photos, place an order, run a cash shift, take
payment, move the kitchen ticket, print a receipt, test a reservation, loyalty,
a refund and branch isolation. Configure SMTP and request a password reset.

## Backups

Supabase takes database backups on paid plans (see the dashboard). For your
own copies, `npm run backup` runs `pg_dump` against `DATABASE_URL` (use the
session pooler URL), and `npm run restore -- file.dump <empty-database-url>`
restores into a separate empty database. The `pg_dump` major version must be
at least the server's (Supabase currently runs PostgreSQL 17); set
`PG_BIN_DIR` if it is not on PATH. Back up the `uploads` bucket separately.

## Updates

Push to GitHub; Vercel builds and deploys. When a release adds a migration,
run `npm run db:migrate` against the session pooler URL first, and avoid
running old code against a new schema.
