# Delivery verification

Verification date: **7 December 2026** (PostgreSQL + Vercel conversion).

## Executed checks

| Check | Result |
| --- | --- |
| JavaScript syntax checks | 30 files passed |
| Next.js production build | Passed; all pages, the API function and the proxy compiled |
| Unit tests | 6 passed |
| PostgreSQL integration tests | 23 passed (PostgreSQL 17 in Docker) |
| Production HTTP checks (`next start`) | 3 passed |
| Browser check (headless Chromium, production build) | Owner sign-in, dashboard, kitchen display and public menu rendered with demo data; no CSP or script errors |
| Photo upload | Upload through the API function stored and served the image via `/uploads/*` (local disk mode) |
| Notification processing | Queued password-reset emails were processed in the background after requests |

**32 automated tests passed.** Runtime: Node.js 24.18.0, PostgreSQL 17, Next.js 16.3.4, React 19.2.8, Linux.

Not yet verified: a real Supabase project, Supabase Storage uploads, a Vercel deployment, and the PostgreSQL backup/restore scripts (the local `pg_dump` is version 16 and cannot dump a version 17 server).

The earlier MySQL release (6 September 2026) was verified separately; see git history.

## What the automated suite exercises

- Fresh migrations and repeated demo seeding without duplicate data.
- Authentication, HttpOnly cookies, CSRF, JWT identity and database-backed sessions.
- Tenant isolation, assigned-branch restrictions, role checks and cross-branch menu rejection.
- Server-side prices, order retry idempotency, competing requests for the last stock portion, option ownership and required variants.
- Payment retry idempotency, partial collections, open-register requirements, overpayment/refund limits and refund authorization.
- Kitchen transitions, unpaid completion rejection, prepared waste confirmation and one-time stock restoration.
- Loyalty award/redemption/refund accounting, including already-spent points becoming debt.
- Anonymous guest restrictions and concurrent coupon usage limits.
- Competing table reservations and party capacity.
- Purchase order receiving idempotency, duplicate line rejection and scoped stock transfers.
- One open attendance session, breaks and shift overlap protection.
- Platform role separation and subscription write restrictions.
- Refresh rotation with strict replay rejection, logout, single-use password resets and session revocation.
- Development email delivery, notification lease recovery, public tracking data minimization, QR SVG generation, report and CSV endpoints.
- Production Next pages and Express endpoints on the same origin through `next start`.
- Matching CSP nonces on executable Next.js scripts.

The production HTTP smoke test runs on temporary port 3900 with a local-HTTP test exception. Normal application startup uses port 3000; real production authentication requires HTTPS. The test exception is not enabled in the distributed environment template.

## Browser and environment limits

Owner sign-in, the dashboard, kitchen display and public menu were checked in headless Chromium against the production build. Public checkout through the UI, mobile viewports and print output were not checked in a browser.

Windows commands are included, but this project was not executed on your physical Windows computer. The startup script uses `npm.cmd` to avoid PowerShell script-policy issues. Install Node.js first and extract into an ordinary local folder.

No live WhatsApp/SMTP message, external POS/terminal, payment processor, fiscal printer, Supabase or Vercel deployment, penetration test, sustained load test, or formal accessibility audit was performed. Provider credentials and actual devices were not supplied. The application includes honest configuration/adapter boundaries instead of simulated claims of external success.

## Local acceptance checklist

Before using real restaurant data, complete the demonstration in `OPERATING_GUIDE.md` on your own machine. Check the owner, cashier and kitchen views in separate browser sessions, switch branches, place a QR order, reserve a table, receive stock, clock attendance, refund an order and print a receipt. Test the responsive layout on the phones/tablets that will be used in service.

Before live launch, follow `DEPLOYMENT.md`, create a fresh production database and real accounts, configure tax/service/delivery rules, confirm stock recipes, test credentials/integrations, establish off-server backups and perform a restore rehearsal.
