# RestaurantOS operating guide

## First local demonstration

1. Run setup and sign in as `owner@restaurantos.local` with the generated password.
2. Use the branch selector to choose **Ember Kitchen · Gulberg**. Demo records are fictional and include completed sales, active kitchen tickets and low stock.
3. Open **Inventory → Ingredients** and inspect current quantities. Open **Recipes** to see how stock is consumed per menu item.
4. Open **Cash register**, then open your shift with a counted opening float, for example PKR 5,000.
5. Open **Point of sale**. Add House fries and a Flat white, choosing its required size. Select a customer if you want loyalty history. Choose takeaway and enter a contact phone.
6. Send the order to the kitchen. Open its detail, collect payment, and progress Accepted → Preparing → Ready → Picked up. A cash payment requires your own open cash shift. A card/bank transfer entry records a payment already taken externally.
7. Print the receipt. Check the customer's history and points after completion.
8. In **Tables & QR**, open a table QR code. Print or save the SVG through your browser. On the same computer its URL opens the guest menu; for a phone use a reachable LAN address or your live domain.
9. Create a reservation and try another reservation for the same table and overlapping time. The second request should be rejected.
10. Create a purchase order, receive it and check the stock ledger. Repeating Receive cannot duplicate the receipt.
11. Close the cash shift with your physical cash count. Review its variance and the sales/profit report.

## Menu and pricing

All money is stored as integer **minor units**. For PKR/USD, 100 minor units equals 1 currency unit. Most monetary UI fields display normal currency amounts; fields explicitly labelled “minor units” are different, such as ingredient cost per gram. Example: PKR 1,200/kg equals 1.2 minor units per gram.

Variant and add-on prices are additions to the item's base price. An item requiring a variant must have exactly one selected variant. Add-ons are optional and an option can appear only once per line. For recipe costing, every size/extra uses the base item's recipe in this release; create separate menu items when sizes require different ingredient quantities or recipes.

Tax and service rates use basis points: 500 means 5%, 1,600 means 16%. The server calculates tax and service on subtotal after discount, then adds delivery. Verify that this rule matches the restaurant's intended pricing and accounting configuration before service.

Menu photos accept JPEG, PNG and WebP up to 5 MB. They are decoded, resized and re-encoded to WebP. The server rejects arbitrary SVG/HTML uploads. Images are public menu content. Replacing an image does not automatically delete the old file; include image retention in your maintenance process.

Archive menu items, categories, options and ingredients using their Available switch. Historical order names, category names, options, prices, allergens and food costs are snapshots and do not change when the menu is edited.

## Orders, payments and kitchen

| State                          | Meaning / next step                         |
| ------------------------------ | ------------------------------------------- |
| Held                           | Saved POS bill; send to Pending when ready  |
| Pending                        | New order waiting for acceptance            |
| Accepted                       | Kitchen has acknowledged it                 |
| Preparing                      | Preparation started                         |
| Ready                          | Ready to serve, collect or deliver          |
| Served / Picked up / Delivered | Completed using the matching order channel  |
| Cancelled / Rejected           | Closed without fulfillment; reason required |

Stock is reserved by deducting recipe quantities as soon as an order is created, including held and scheduled orders. Release unused held bills by cancelling them; there is no automatic hold expiry. Scheduled orders appear immediately with a scheduled time, so the kitchen must start them at the appropriate time.

Before preparation, cancellation restores reserved stock once. After Preparing/Ready, cancellation requires confirmation that prepared food is waste; ingredient quantities are not restored. Refund payments before cancelling a paid order. A refund alone does not return ingredients. A completed order may be refunded with a reason; its food cost remains recorded.

Kitchen users may accept, prepare and mark ready. Only service roles can close or cancel orders, and only owners/managers can record refunds. An order cannot complete until its recorded balance is zero. Partial payments and mixed methods are supported. Payment and refund entries are append-only; correct a payment through a refund and a new correct entry.

Cash tendered can exceed the payment amount; return the difference to the guest. Only the amount applied to the order contributes to expected drawer cash. The register includes opening float, recorded cash payments/refunds, and cash in/out. Physical terminals, drawers and printers are not directly controlled. Browser printing supports 80 mm and A4 layouts, with final paper/margin settings chosen in your printer dialog.

Order and payment requests use idempotency keys. The same key with the same payload returns the prior result; reusing it with different data is rejected. If a network failure occurs, retry the unchanged request. Reloading the page loses an unsaved cart, so check Orders before creating the bill again if a submission's result was uncertain.

## Reservations and tables

Reservations use the branch's timezone, duration and cleaning buffer. Capacity and overlap are checked transactionally. Confirmed and seated reservations occupy a booking slot; waitlisted entries need no table until confirmed. Public bookings are limited to the next 90 days and current opening hours.

Seat a reservation when its table is Available. Close its active orders before completing the seated reservation. When service finishes, the table becomes Cleaning; mark it Available after cleaning. A closed reservation cannot be reopened. No-show status is set by staff; there is no automatic no-show job.

Table QR tokens are unguessable identifiers but are public to anyone holding the printed code. They are not proof of a guest's physical presence. Staff acceptance of Pending orders provides an operational check against unwanted orders.

## Inventory and purchasing

- Create an ingredient with a fixed stock unit: g, kg, ml, l or pcs. Enter stock through movements, not by editing a balance.
- Recipe quantity is per menu item in that ingredient's stock unit. Stock unit cannot change after creation.
- Receipts and positive adjustments update weighted-average unit cost. Waste and negative adjustments use the current average cost.
- Transfers are owner-only between the same restaurant's branches. Supply the destination ingredient ID, visible in its branch's ingredient records/API. Compatible mass/volume units are converted; pcs cannot convert to mass or volume.
- Purchase orders use one line per ingredient and its stock unit. Receive confirms the entire PO once. Partial receiving, purchase returns and supplier credit notes are not included.
- Manual stock movements require a reason and are append-only. Correct an error with an opposite audited movement and an explanatory reason.

## Customers and loyalty

Staff must verify and select an existing customer account for points redemption. Guest checkout does not automatically link a profile by phone or allow redemption; this prevents someone redeeming points just by knowing another customer's number. Customer phone numbers are unique per tenant.

Points are earned on the final paid total after a completed order, according to the tenant's settings. Redemptions use the earliest-expiring unexpired points first. Coupons, loyalty and manual discounts cannot stack. Loyalty awards are reduced proportionally after refunds. If awarded points were already spent, a reward debt is recorded and consumes future point credits before new points become available. Full refunds or cancellations restore redeemed points once.

Tiers use lifetime net earned points (earn entries less refund reversals). Stored remaining amounts in the ledger may still be positive after expiry; available-balance calculations exclude expired lots. Current tier thresholds and point rules apply prospectively; past order amounts remain unchanged.

Consent is recorded separately for marketing and order notifications. This release sends only consented transactional notifications; it does not provide bulk marketing campaigns. Feedback response fields store internal resolution notes and do not send replies.

## Staff and attendance

Owners can manage staff and all branches within their tenant. Managers can manage operational staff only within their assigned branches, and cannot appoint managers or edit owners. Account/role changes revoke all that staff member's sessions.

Attendance allows one open session per user across branches. Staff clock themselves in, start/resume a break and clock out. Owners/managers can correct a closed session with a reason. Overlapping attendance or scheduled shifts are rejected. Reports include basic late/absence indicators by matching clock records and scheduled shifts; this is not a payroll engine, biometric attendance system, or employment-rule calculation.

## Reports

Report dates follow the selected branch's timezone. Completed sales use completion time. Subsequent refunds restate the original sale date; cash-flow totals use the actual payment/refund date. Daily figures may therefore change after a later refund.

Estimated profit = net sales − food cost + net service charges + net delivery fees − recorded operating expenses − recorded waste. It excludes unrecorded overhead and is not a formal accounting statement. Top item/category figures are item amounts before discounts/refunds; customer repeat counts describe identified accounts within the selected period. Guest orders are not inferred as the same person.

There is no external accounting synchronization, automatic payroll expense, payment-gateway reconciliation, delivery-driver tracking or fiscal e-invoicing. Add real operating expenses to obtain a more useful profit estimate.
