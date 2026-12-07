# Delivery verification

Verification date: **6 September 2026**.

## Executed checks

| Check | Result |
| --- | --- |
| Clean dependency installation and generated lockfile | Passed |
| JavaScript syntax checks | 27 files passed |
| Next.js production build | Passed; all application routes compiled |
| Unit tests | 6 passed |
| MySQL integration tests | 23 passed |
| Production HTTP checks | 3 passed |
| Production dependency audit | No known vulnerabilities reported by `npm audit --omit=dev` at verification time |
| Desktop browser sign-in layout | Inspected; no horizontal overflow at 1363 px width |
| MySQL backup and restore | Passed: gzip dump restored to a new database; all 18 seeded orders matched |

**32 automated tests passed.** Runtime: Node.js 24.19.0, MySQL Community 8.4.7, Next.js 16.3.4, React 19.2.8, Linux. Exact package versions are retained in `package-lock.json`.

The tests created a real temporary MySQL instance and separate test database. No SQLite substitution, fake in-memory API, Docker, or browser-local database was used.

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
- Production Next pages, Express endpoints and Socket.IO handshake through the same HTTP listener.
- Matching CSP nonces on executable Next.js scripts.

The production HTTP smoke test runs on temporary port 3900 with a local-HTTP test exception. Normal application startup uses port 3000; real production authentication requires HTTPS. The test exception is not enabled in the distributed environment template.

## Browser and environment limits

The sign-in page was rendered and visually inspected in the browser. The supervised browser preview runs separately from the test database and could not connect to that database; therefore **full authenticated browser workflows, public checkout UI, mobile viewport interactions and print output were not verified in that browser**. API/database tests were executed together successfully, and production page/asset response checks passed.

Windows commands are included, but this project was not executed on your physical Windows computer. The startup script uses `npm.cmd` to avoid PowerShell script-policy issues. Install Node.js and MySQL first and extract into an ordinary local folder.

No live WhatsApp/SMTP message, external POS/terminal, payment processor, fiscal printer, Hostinger deployment, penetration test, sustained load test, or formal accessibility audit was performed. Provider credentials and actual devices were not supplied. The application includes honest configuration/adapter boundaries instead of simulated claims of external success.

## Local acceptance checklist

Before using real restaurant data, complete the demonstration in `OPERATING_GUIDE.md` on your own machine. Check the owner, cashier and kitchen views in separate browser sessions, switch branches, place a QR order, reserve a table, receive stock, clock attendance, refund an order and print a receipt. Test the responsive layout on the phones/tablets that will be used in service.

Before live launch, follow `DEPLOYMENT.md`, create a fresh production database and real accounts, configure tax/service/delivery rules, confirm stock recipes, test credentials/integrations, establish off-server backups and perform a restore rehearsal.
