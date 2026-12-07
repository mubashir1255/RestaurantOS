# Integration configuration and boundaries

## WhatsApp Cloud API

The application includes a real server-side adapter in `src/notifications.js`. It sends an approved template with **one body text parameter**. No browser SDK or unofficial WhatsApp session automation is used.

1. Provision your Meta WhatsApp Business account, phone number, credentials and approved template through Meta's current onboarding process.
2. Create a template whose approved body accepts one text parameter for the order/reservation message. If your template has a header, buttons, named variables or multiple parameters, adapt the payload in `deliver()` to that exact template.
3. Configure these environment values:

```dotenv
NOTIFICATIONS_MODE=live
WHATSAPP_PHONE_NUMBER_ID=YOUR_PHONE_NUMBER_ID
WHATSAPP_TOKEN=YOUR_ACCESS_TOKEN
WHATSAPP_API_VERSION=YOUR_SUPPORTED_GRAPH_API_VERSION
WHATSAPP_TEMPLATE_NAME=YOUR_APPROVED_TEMPLATE_NAME
WHATSAPP_TEMPLATE_LANGUAGE=en_US
WHATSAPP_APP_SECRET=YOUR_META_APP_SECRET
WHATSAPP_VERIFY_TOKEN=YOUR_RANDOM_WEBHOOK_VERIFICATION_TOKEN
```

`WHATSAPP_API_VERSION` must have the form `vNN.N` and be a version currently supported by your Meta app. It is intentionally not guessed or hardcoded.

Configure the callback at `https://your-domain/api/v1/webhooks/whatsapp`. Verification handles Meta's challenge; event bodies require a valid `X-Hub-Signature-256` HMAC. Delivery states appear in Notifications.

Only orders/reservations with a transactional-consent checkbox enabled generate WhatsApp messages, and the restaurant's plan must include WhatsApp. The adapter uses one deployment-level sender account; independent WhatsApp credentials per tenant require an additional encrypted per-tenant credentials design. Do not present the deployment sender as a restaurant's own WhatsApp number unless that relationship is actually configured.

## Development inbox and retries

With `NOTIFICATIONS_MODE=development`, queued messages are marked Development and appear in the admin inbox. **They are never sent.** Switching to Live does not replay old development messages. Create a new test event after configuring Live.

The outbox worker runs in the background after each API write, and at most once a minute after reads (Vercel has no always-on process). It leases rows, attempts delivery and retries failures with backoff, up to five attempts. An administrator can retry failed delivery. Outbox event keys prevent duplicate application events. Provider delivery is at least once: a timeout after a provider accepts a message can result in a duplicate retry. There is no claim of exactly-once external delivery.

## SMTP password-reset email

```dotenv
SMTP_HOST=YOUR_SMTP_HOST
SMTP_PORT=587
SMTP_USER=YOUR_SMTP_USERNAME
SMTP_PASSWORD=YOUR_SMTP_PASSWORD
SMTP_FROM=RestaurantOS <no-reply@your-domain>
```

Port 465 uses implicit TLS; other ports use the transport's normal SMTP negotiation. `NOTIFICATIONS_MODE=live` enables sending for both email and WhatsApp. Use a verified sender and your provider's approved settings. Password reset links expire after 30 minutes and are single use. Successful reset invalidates existing sessions.

In development, an owner can view their tenant's queued reset email in Notifications. A platform administrator has no tenant inbox; create a replacement platform administrator using the CLI if you are locked out of a development account. Production reset email needs working SMTP.

## POS and payments

The built-in POS is fully connected to the application's orders, KDS, inventory, cash shifts and customer records. Cash/card/bank transfer entries record payments taken by staff. They **do not charge a card, settle funds or refund a bank transaction**.

No external POS vendor was specified. There is therefore no claimed integration with a particular vendor or physical terminal. Use the REST service contract below as the integration boundary for a vendor adapter:

| Vendor action                             | RestaurantOS operation                                                                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Import an order                           | Authenticate a least-privilege staff integration user; POST `/api/v1/orders` with explicit branch header and a stable external-event idempotency key |
| Update fulfillment                        | PATCH `/api/v1/orders/:id/status` using allowed transitions                                                                                          |
| Record an externally confirmed collection | POST `/api/v1/orders/:id/payments`, `kind=payment`, relevant method/reference and stable external-event key                                          |
| Record an externally confirmed refund     | Same endpoint with `kind=refund`, manager authorization and reason                                                                                   |
| Read current menu                         | Authenticated `/lookups` or sanitized public menu endpoint                                                                                           |

For an automated production connector, implement a dedicated service credential and signed webhook verification rather than distributing a staff password. Keep external API secrets server-side, persist provider event IDs, map tenant/branch explicitly, and call the existing transactional order/payment services after verifying the vendor signature. Perform an actual provider sandbox test before declaring that integration working.

The API does not accept unauthenticated generic payment callbacks. Card numbers, CVVs, and banking credentials must not be stored in payment references or customer notes. Receipt printing uses the browser; direct ESC/POS, cash drawer opening, fiscal hardware and printer discovery are separate vendor integrations.

## Subscription billing

The platform UI supports Basic/Pro/Enterprise prices, active-user and branch limits, custom pricing, expiry and manual status changes. It does not charge subscription fees. Active/trial tenants may write within their validity; suspended/cancelled or expired subscriptions cannot write. A past-due subscription has a seven-day expiry grace period. Authorized staff retain read access to their existing records.

## Primary references

- [Meta template fundamentals](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview)
- [Meta template components](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/components/)
- [Meta messages API](https://developers.facebook.com/documentation/business-messaging/whatsapp/reference/whatsapp-business-phone-number/message-api)

Live WhatsApp, SMTP, subscription billing and any vendor POS were not exercised with real credentials during project creation.
