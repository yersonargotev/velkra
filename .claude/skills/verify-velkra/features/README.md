# Velkra verification map

The maintained source for verifying Velkra's user-facing behavior. Read this index, then use the matching feature file as the recipe.

## Baseline preconditions

- The run holds a verify slot (see Slot in [SKILL.md](../SKILL.md)); every `$VELKRA_*` name below is its value.
- The production build is current and served by this run at `$VELKRA_APP_URL` (see Launch in [SKILL.md](../SKILL.md)).
- The API is served by this run at `$VELKRA_API_URL` on its own access database, without `SYNC_URL`.
- `.claude/skills/verify-velkra/scripts/doctor.sh $VELKRA_APP_PORT` prints `DOCTOR OK`.
- A fresh `$VELKRA_SESSION` session, opened with `--device "Pixel 7"` and the skill's `playwright-cli.json` (time zone `Asia/Tokyo`), enrolled with a bootstrap code as in [Enroll a Device](./enroll-device.md).
- After enrolling, the session's empty Store asks for its first Administrator: create `Marta` with PIN `4821` as in [Unlock a session](./unlock-session.md). Every record then belongs to the unlocked User.

## Driving conventions

- Start every recipe from the baseline unless its preconditions say otherwise.
- Use roles and accessible names (`getByRole`, `getByLabel`) as targets.
- Screens are in Spanish. Quote names exactly, accents included.
- Money is typed as digits and shown grouped, as in `12.000`. Times are shown in America/Bogota, as in `6:23 p. m.`.

## Proof and skip reporting

- Capture an ARIA snapshot and a screenshot before and after each user action that changes data.
- Prove each stored record from a second view: reload, offline when the feature works offline.
- Report a path you could not reach with the command tried and the unmet precondition. Do not report it as verified through another path.

## Features

- [Enroll a Device](./enroll-device.md): a new Device opens on `Vincular este teléfono` and enrolls online with a single-use code.
- [Issue an enrollment code](./issue-enrollment-code.md): an enrolled Device issues a 10-minute code that enrolls another Device with the receipt prefix assigned to it.
- [Unlock a session](./unlock-session.md): a Device with no Users creates its first Administrator; Users unlock with their PIN, offline, switch Users, and lock after 10 idle minutes; Sellers see no Administrator-only screen.
- [Manage Users](./manage-users.md): the Administrator creates Administrators and Sellers with a personal PIN, changes any User's PIN, and removes a departed User, whose records are kept.
- [Manage Devices](./manage-devices.md): the Administrator lists the Store's Devices online, designates the Register Device, and revokes a lost one, which sends what it recorded and loses access at its next sync; what it recorded after its revocation is flagged in the Review List.
- [Device status](./device-status.md): Home shows the Device's receipt prefix, its last sync time, its count of records not yet sent, and a warning when the browser may evict its data; a second tab waits for the first.
- [Recover from a backup](./recover-from-backup.md): a backup restored into a separate database holds the Store's Business Events, and a replacement Device enrolled against it recovers the Store with its Users and records.
- [Offline app](./offline-app.md): the installed app opens Home without a network.
- [Manage Transfer Accounts and Expense Categories](./manage-accounts-and-categories.md): the Administrator creates, renames, and deactivates Transfer Accounts and Expense Categories, each with its change history; Sellers cannot.
- [Record an Expense](./record-expense.md): the Expense screen records an Expense in an active category, paid in cash or from one active Transfer Account, refuses incomplete ones, and works offline.
- [Record a Cash Movement](./record-cash-movement.md): the Administrator records Worker Payments, Owner Withdrawals, Owner Contributions, Internal Transfers, and Other Income, each with one payment method (a transfer's source and destination) and an optional evidence photo, offline too; Sellers cannot.
- [Cash Movement list](./cash-movement-list.md): Home lists every Cash Movement no Daily Close covers yet, Expenses included, newest first, in Bogota time, voided ones marked, and keeps it across reloads.
- [Void a Cash Movement](./void-cash-movement.md): a Cash Movement's detail shows its evidence photo, and the User who recorded it voids it with a reason, keeping it listed as `Anulado`.
- [Record a Customer](./record-customer.md): any User records a Customer with name, phone, and Data Consent after the privacy text, with optional address and identity document, offline too.
- [Customer profile](./customer-profile.md): a Customer's details, Data Consent, and change history; any User edits, and only the Administrator anonymizes, erasing personal data while the Customer stays.
- [Activity History](./activity-history.md): the Administrator's list of every record with who made it, on which Device, its Device time, and when the Store acknowledged it, filtered by person, kind, and date, offline too; Sellers never see it.
- [Void an Expense](./void-expense.md): a Seller voids her own Expense, an Administrator any, with a reason; it stays listed as voided, offline included.
- [Review List](./review-list.md): the Administrator's `Revisión` holds her Expense threshold and the Discount Limit, and lists Expenses above her threshold, Sellers' voids, Products without a Reference Price (priced inline), Purchases pending costs (completed from the Purchase), Sellers' Stock Counts (confirmed or discarded per line), negative Stock, serials sold twice, and records from removed Users or revoked Devices; she marks each reviewed without changing it.
- [Manage Categories](./manage-categories.md): the Administrator creates, edits, and deactivates Categories of Products, each with its suggested attributes, its Serialized default, and its change history; Sellers cannot.
- [Create and duplicate a Product](./record-product.md): any User creates a Product (name required) with brand, reference, color, Category attributes, and one photo, offline too, and duplicates one for another color or size; only the Administrator sets its Reference Price or Serialized; it starts `Sin contar`.
- [Search Products](./search-products.md): one search box on `Productos` finds Products offline by name, brand, reference, color, Category, or serial, every word typed in any field, ignoring case and accents, within 300 ms over 5,000 Products; a sold serial also lists its Sale.
- [Product](./product-detail.md): a Product's details, photo, Stock (with a Serialized Product's serials in Stock and pending), Reference Price, and change history; any User edits it, changes its photo, and starts a count from it; only the Administrator sets its price, whether it is Serialized, and records a reasoned Stock Adjustment; negative Stock is red.
- [Record a Sale](./record-sale.md): any User records a Sale from `Nueva venta`: Sale Lines by search at agreed unit prices with the Discount as a percentage, a Seller's Discount beyond the Discount Limit authorized in person with an Administrator's reason and PIN, offline, Products without a Reference Price refused, each serialized unit's serial required, payment in cash and any Transfer Accounts auto-balanced and confirmed only when exact, cash change shown but not recorded, transfer evidence photos, drafts discarded with nothing recorded, and Stock taken down without ever blocking, offline too.
- [Pending Deliveries](./pending-deliveries.md): a Sale Line marked `Se entrega después` leaves Stock at Sale time and needs the Sale's Customer, picked or recorded on the spot; `Entregas` lists what waits, oldest first, and any User records who delivered it and when; none expires, offline too.
- [Sales Receipt](./sales-receipt.md): every confirmed Sale's non-fiscal Sales Receipt, numbered with the Device's prefix and its own sequence, prints at 58 mm through the print dialog or shares as a PDF, and shows an optional, manually typed Fiscal Document Reference, offline too.
- [Layaways](./layaways.md): any User opens a Layaway from `Separados` for a Customer with an identity document, holding each line's price for five months without reserving Stock, a Seller's Discount beyond the Discount Limit authorized in person; Installments of any amount up to the balance split across cash and Transfer Accounts each issue a numbered, non-fiscal Installment Receipt in the Device's receipt sequence, printable at 58 mm and shareable as PDF; Active, Expired (still taking Installments, hold date kept), Paid in full, and Completed are derived; an Expired Layaway is renewed with a new hold date and possibly new prices under the Discount Limit; a line changes product at its Reference Price, keeping the money paid, any excess a pending Refund; a Layaway paid in full converts into a Sale its Installments paid, picked up or as a Pending Delivery, never blocked by Stock; the Daily Close shows `Abonos` per payment method and conversions only as information; offline too.
- [Sale](./sale-detail.md): a recorded Sale with its lines, each unit's serial, its payments, and who sold it, opened from a sold serial's search, the Review List, or the Administrator's `Ver costo y margen` after a Sale, offline too; the Administrator also sees each line's Product Cost and Estimated Margin.
- [Manage Suppliers](./manage-suppliers.md): the Administrator records and edits Suppliers with a name, a phone, an optional NIT, and notes, each with its change history and what the Store owes it; Sellers cannot.
- [Receive a Purchase](./receive-purchase.md): the Administrator receives a Purchase from a Supplier with each Product's quantity and unit cost beside its previous cost and Reference Price, which she may update, serials or pending, new Products created on the spot, and one Payable with an optional due date; Stock rises at once, a new Product starts with known Stock, an Uncounted one stays Uncounted and is suggested for counting; a Seller receives products and quantities only, without seeing costs, and the Purchase stays pending costs until the Administrator completes its costs and Payable; offline too.
- [Pay Suppliers and view Payables](./pay-suppliers.md): the Administrator's `Por pagar` lists open Payables by due date, undated last, with overdue and due-soon markers and totals per Supplier; she pays one Payable from the Register (counted in the Daily Close) or outside it with who paid, never beyond its balance, records Supplier Advances, overpayments included, and applies them to a later Purchase; Sellers never see it; offline too.
- [Return products to a Supplier and void a Purchase](./purchase-corrections.md): on a Purchase, the Administrator sends products back to the Supplier (a serialized unit by its serial), which leave Stock and lower its Payable, never below zero, with money beyond it recorded as Other Income only when received; and voids it with a reason, keeping it listed as `Anulada`, taking its units out of Stock, holding what was paid as the Supplier's advance, refusing a void that would take known Stock below zero in favor of a Stock Adjustment, and recording it again from it; offline too.
- [Daily Close](./daily-close.md): on the Register Device, which the Administrator designates under `Teléfonos`, any User reconciles everything since the previous close by Bogota date: Opening Cash, what cash and each Transfer Account should hold, the cash counted, each account confirmed with a switch, a live Cash Discrepancy explained only when present, and a hold to confirm; a confirmed close never changes, late records land in the next one with their original date, and Home warns when the last close is a day old, offline too.
- [Count Stock](./stock-count.md): any User counts any subset of Products, a Serialized Product's units with their serials or pending; a Seller's blind count goes to the Review List, the Administrator's applies at once; Home shows how much of the catalog is counted and suggests what to count, offline too.
