# REST API and data model

Base path: `/api/v1`. All frontend calls are same-origin. Request and response bodies use JSON unless specified. There is no separate browser API hostname.

## Authentication and scope

1. GET `/auth/csrf`; retain the cookie and returned `csrf` string.
2. POST `/auth/login` with email/password and `X-CSRF-Token: <csrf>`.
3. Preserve the HttpOnly access/refresh cookies. Send `X-CSRF-Token` on every POST/PATCH/DELETE.
4. Send `X-Branch-ID: <assigned branch id>` on restaurant endpoints. Download URLs may use `?branch_id=<id>` instead.
5. GET `/auth/me` supplies the user, allowed branches, permissions and plan features.

The browser client in `lib/client.js` performs a single shared refresh on 401 and retries once. Access tokens use HS256 with issuer/audience checks; the database session and active account are checked on each authenticated request. Refresh tokens rotate, and replay invalidates their session. Logout and password changes revoke sessions. Tokens are not saved to localStorage. Only the selected branch preference is saved there.

Unsafe requests with an Origin header must match the configured `APP_URL` origin. JWT/session cookies are HttpOnly/SameSite Lax; production also sets Secure. API responses use no-store. Authentication routes are rate-limited. Restaurant writes reject inactive subscriptions. Platform routes require a separate superadmin role.

| Status | Meaning                                                                 |
| ------ | ----------------------------------------------------------------------- |
| 400    | Invalid fields, rule violation, or missing context                      |
| 401    | Sign-in/session required                                                |
| 402    | Subscription/feature/seat limit                                         |
| 403    | Role, branch assignment, origin or CSRF failure                         |
| 404    | Scoped record not found                                                 |
| 409    | Conflict, duplicate key, insufficient stock or invalid state transition |
| 429    | Request rate limit                                                      |
| 500    | Unexpected server failure; details are not returned to clients          |

Errors have shape `{"error":"Readable explanation"}`. Resource and order lists return `{rows,total,page,limit}`. Resource page size is 25; KDS active orders are capped at 200. Operational history lists have explicit limits (100–250 records); they are not unlimited data exports.

## Endpoints

| Methods    | Path                                            | Purpose / access                                         |
| ---------- | ----------------------------------------------- | -------------------------------------------------------- |
| GET        | `/health/live`, `/health/ready`                 | Liveness and database readiness                          |
| GET        | `/auth/csrf`, `/auth/me`                        | CSRF bootstrap and identity                              |
| POST       | `/auth/login`, `/auth/refresh`, `/auth/logout`  | Sessions                                                 |
| POST       | `/auth/forgot`, `/auth/reset`, `/auth/password` | Password recovery/change                                 |
| GET        | `/lookups`                                      | Role-scoped frontend option data                         |
| GET, POST  | `/resources/:resource`                          | Paginated list / create                                  |
| PATCH      | `/resources/:resource/:id`                      | Validated edit of allowed fields                         |
| DELETE     | `/resources/recipes/:id`                        | Remove a recipe ingredient; prior costs remain snapshots |
| GET, POST  | `/orders`                                       | Orders / create POS order                                |
| GET        | `/orders/:id`                                   | Order, lines, payment records and paid balance           |
| PATCH      | `/orders/:id/status`                            | Validated status transition                              |
| POST       | `/orders/:id/payments`                          | Collection or refund entry                               |
| GET        | `/cash`                                         | Current user's drawer and history                        |
| POST       | `/cash/open`, `/cash/movement`, `/cash/close`   | Drawer operations                                        |
| GET, POST  | `/reservations`                                 | List/create reservation                                  |
| PATCH      | `/reservations/:id`                             | Edit/status reservation                                  |
| GET        | `/qr/:tableId`                                  | SVG QR code                                              |
| GET, POST  | `/inventory/movements`                          | Stock ledger / movement                                  |
| GET, POST  | `/purchases`                                    | Purchase orders                                          |
| POST       | `/purchases/:id/receive`                        | Receive once                                             |
| GET        | `/customers/:id/history`, `/customers.csv`      | Customer history/loyalty and CSV                         |
| GET, POST  | `/staff`                                        | Staff list/create                                        |
| PATCH      | `/staff/:id`                                    | Edit account, role, branches; revoke sessions            |
| GET, POST  | `/attendance`                                   | Attendance list / in, break, resume, out                 |
| PATCH      | `/attendance/:id`                               | Audited closed-session correction                        |
| GET        | `/attendance.csv`                               | Attendance export                                        |
| GET, POST  | `/shifts`                                       | Staff schedules                                          |
| GET        | `/dashboard`, `/reports`, `/reports.csv`        | Branch reports                                           |
| GET, PATCH | `/settings`                                     | Branch configuration (owner)                             |
| PATCH      | `/loyalty-settings`                             | Tenant loyalty configuration (owner)                     |
| POST       | `/branches`                                     | Add branch within plan limit (owner)                     |
| GET        | `/audit`                                        | Branch audit records (owner)                             |
| POST       | `/uploads`                                      | Multipart field `image`, menu permission                 |
| GET        | `/notifications`                                | Outbox; reset email contents owner-only                  |
| POST       | `/notifications/:id/retry`                      | Retry a failed scoped message                            |
| GET, POST  | `/platform/tenants`                             | Platform account management                              |
| PATCH      | `/platform/tenants/:id`, `/platform/plans/:id`  | Subscription/plan administration                         |
| GET        | `/public/menu/:slug`                            | Sanitized guest menu; optional `?table=<QR token>`       |
| POST       | `/public/menu/:slug/orders`                     | Guest checkout                                           |
| POST       | `/public/menu/:slug/reservations`               | Guest booking                                            |
| POST       | `/public/menu/:slug/feedback`                   | Guest feedback                                           |
| GET        | `/public/track/:token`                          | Limited order tracking; no customer phone/address/cost   |
| GET, POST  | `/webhooks/whatsapp`                            | Verification and HMAC-verified provider events           |

Allowed resource names are centrally defined in `src/resources.js`: categories, menu_items, menu_options, tables, ingredients, recipes, customers, suppliers, delivery_zones, coupons, expenses, feedback. The API never turns an arbitrary table name into a query. Permission and optional plan-feature checks are attached to each definition.

## Example order and payment

Obtain current item and branch IDs from `/lookups` and `/auth/me`; the IDs below are illustrative, not fixed production records.

```json
{
  "idempotency_key": "c64b8d72-641f-4fb9-9b26-e1fc81c4c219",
  "channel": "takeaway",
  "customer_name": "Example guest",
  "phone": "+923000000000",
  "notify_consent": false,
  "items": [{ "item_id": 6, "quantity": 2, "option_ids": [] }]
}
```

The server ignores any submitted price/total in favor of stored menu prices. Dine-in adds `table_id` for staff or `table_token` for guests. Delivery adds `delivery_zone_id` and `address`. Staff may use `customer_id`, `loyalty_points`, `discount_minor` plus `discount_reason`, or `hold: true`. Optional `scheduled_at` is ISO with a timezone offset or a branch-local ISO time. `coupon_code` is uppercased on lookup.

```json
{
  "idempotency_key": "9b6fe7cd-9b5a-49c2-bb9f-e58724959fbf",
  "kind": "payment",
  "method": "card",
  "amount_minor": 70000,
  "reference": "EXTERNAL-CONFIRMED-TRANSACTION"
}
```

A refund uses `kind: "refund"`, a positive amount and a reason. It cannot exceed net recorded collections. Cash requires the caller's open cash shift. `tendered_minor` records cash received before change; only `amount_minor` counts as collection.

## Realtime

Socket.IO uses the same access cookie as the API. On connection, emit `join` with a branch ID. The server checks tenant and branch assignment before joining `branch:<id>`. It rechecks session validity every ten seconds and disconnects expired/revoked sessions. Events contain only a change notification, not another branch's order data. Clients reload scoped API data after `changed`; the KDS also polls every 20 seconds. Reload reconnects a socket after a server-forced auth expiry disconnect.

## Schema and transaction boundaries

The executable schema source is `migrations/202609060001_schema.js`; no manual SQL import is needed after setup.

| Group               | Tables                                                                      |
| ------------------- | --------------------------------------------------------------------------- |
| Tenant and access   | plans, tenants, branches, users, user_branches, sessions, password_resets   |
| Menu/seating        | tables, categories, menu_items, menu_options, delivery_zones                |
| Sales/customers     | orders, order_items, payments, customers, coupons, loyalty_ledger, feedback |
| Stock/purchasing    | ingredients, recipes, stock_movements, suppliers, purchase_orders           |
| People/cash         | staff_shifts, attendance, cash_shifts, cash_movements, expenses             |
| Bookings/operations | reservations, outbox, audit_logs                                            |

Tenant-bound and branch-bound query filters are applied before reads/updates. Customers and loyalty are tenant-wide; order visibility follows allowed branches. Public tracking uses a random 192-bit token. Timestamps are stored in UTC, with display and reservation/report rules using branch timezones.

Order, reservation, payment and stock operations serialize on a branch row inside a MySQL transaction. Transfers lock both branches in ascending ID order. Stock rows and customer point balances are locked before mutation. User rows serialize attendance/shift changes; tenant rows serialize staff/branch limit changes. Money uses bounded integers and Decimal rounding; quantities use fixed precision. Unique keys enforce idempotency and relation uniqueness.

These locks favor correctness and straightforward operation on one VPS. They are not a claim of unlimited throughput. Run a representative load test before deploying a high-volume chain.
