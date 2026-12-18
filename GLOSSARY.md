# Velkra

Velkra supports the day-to-day operation of a small appliance and furniture retail store. Its first product boundary is operational control rather than formal accounting or tax compliance.

## Language

### Sales

**Sale**:
A completed exchange in which the Store provides one or more products and the Customer pays the full amount, possibly split across several payment methods, when it is confirmed.
_Avoid_: Invoice, transaction, Credit Sale

**Sale Line**:
One product and quantity within a Sale, recording the unit price actually agreed with the customer.
_Avoid_: Product price, discount record

**Reference Price**:
The usual selling price shown in the catalog when a Sale is made. A Sale Line may preserve both this value and a different price agreed with the customer.
_Avoid_: Final price

**Discount**:
The difference between a line's Reference Price and its agreed unit price; never a separate amount applied to a whole Sale.
_Avoid_: Sale-level discount, coupon

**Discount Limit**:
The largest Discount, as a percentage of a line's Reference Price, that a Seller may give without an Authorization. The Administrator sets it; until then it is zero.
_Avoid_: Approval threshold, max discount

**Sales Receipt**:
A non-fiscal document given to the Customer for a Sale, printable or shareable as a PDF, numbered with its Device's prefix and that Device's own sequence.
_Avoid_: Invoice, tax invoice

**Fiscal Document Reference**:
An optional note on a Sale naming the fiscal document, such as an electronic invoice, that another system issued for it. Velkra never issues fiscal documents itself.
_Avoid_: Invoice number, CUFE

**Pending Delivery**:
A paid Sale Line whose specific unit has already left available Stock but remains physically at the Store until handed to the Customer.
_Avoid_: Reserved Stock, Layaway

**Sale Reversal**:
An Administrator's reasoned undoing of a whole Sale or some of its Sale Lines, recorded alongside the original rather than deleting it. A reversed unit returns to Stock only when she says it came back sellable; reversing a Sale converted from a Layaway takes the whole Sale and returns the Layaway to Paid in full.
_Avoid_: Deletion, void, return

**Product Change**:
The replacement of a Sale Line or Layaway Line with a different product, settling the price difference by payment or Refund.
_Avoid_: Exchange, return

**Refund**:
Money returned to a Customer from the Register because of a Sale Reversal, Product Change, or Layaway cancellation. It is pending until the Administrator records it paid, from cash or one Transfer Account; only then does it leave the Register and count in the Daily Close.
_Avoid_: Store credit, return

### Layaways

**Layaway**:
An agreement locally called a "separado" that holds agreed prices for one or more products for a set period while the Customer pays Installments; it reserves no Stock, and the products are received only after full payment, when it converts into a Sale its Installments paid and is Completed. Money paid beyond its total, as a Product Change to a cheaper product leaves, is a pending Refund. Only the Administrator cancels a Layaway, owing back everything paid as a pending Refund.
_Avoid_: Credit Sale, reservation, installment sale

**Layaway Line**:
One product within a Layaway together with the price held for it.
_Avoid_: Reserved item

**Installment**:
A partial payment made toward a Layaway's outstanding balance.
_Avoid_: Deposit, Sale

**Installment Receipt**:
A non-fiscal document given to the Customer for an Installment, showing the amount paid, total paid, remaining balance, and hold date, numbered like a Sales Receipt.
_Avoid_: Invoice, Sales Receipt

**Layaway Renewal**:
A new agreement on a Layaway whose hold period has ended, setting a new hold date and possibly new agreed prices while keeping its history.
_Avoid_: New Layaway, extension

### People and places

**Customer**:
A person who buys products or holds a Layaway. The first release requires their name, phone number, and Data Consent, and optionally records their address and identity document, which a Layaway requires; the only money the Store holds for a Customer is what they have paid on active Layaways.
_Avoid_: Account, buyer, store credit

**Data Consent**:
A Customer's recorded permission for the Store to keep their personal data, captured when the Customer is first recorded, with who captured it and when. A Customer who later asks for removal has their personal data anonymized while their Sales are kept.
_Avoid_: Authorization, privacy approval

**Store**:
The single business location covered by the first Velkra release.
_Avoid_: Branch, tenant

**Register**:
The single point of sale whose daily balance is reconciled in the first Velkra release.
_Avoid_: Account

**Administrator**:
A user who may view business results and perform restricted corrections or Stock adjustments. The store owner fills this role in the first release.
_Avoid_: Owner

**Seller**:
A user who records routine store operations but cannot perform restricted administrative actions.
_Avoid_: Cashier, employee

**User**:
One person's identity in Velkra, holding exactly one role: Administrator or Seller. Several people may share a device, but never a User.
_Avoid_: Shared login, account

**Device**:
A phone or other device an Administrator has enrolled for the Store, on which Users unlock their own sessions with a personal PIN. Removing a User or revoking a Device takes effect on each Device when it next synchronizes.
_Avoid_: Terminal, account

**Agent Connection**:
An AI agent's link to the Store, such as Claude Code on one computer, that the Administrator approves from her own Device and through which the agent acts as her. It ends 12 hours after she approves it, or at once when she revokes it, and Activity History names it as the Device of everything it records.
_Avoid_: API key, bot, integration

**Store profile**:
The CLI's named login to one Store's API: its URL and its Agent Connection's tokens. Every CLI command names one with `--store`.
_Avoid_: Session (a User's unlocked session on a Device), account

**Enrollment Code**:
A single-use code, valid for 10 minutes, that an Administrator's Device issues to enroll another Device, carrying the Receipt Prefix she assigns to it. The Store's first Device, or a new first Device after losing all of them, uses a Bootstrap Code the operating developer issues on the server instead.
_Avoid_: Password, invite link, pairing code

**Receipt Prefix**:
The one to three letters, unique to one Device, that begin every receipt number it issues, as the "A" in "A-000123".
_Avoid_: Series, terminal number

**Register Device**:
The single Device, designated by the Administrator, on which Daily Closes are confirmed.
_Avoid_: Main phone, POS terminal

**Authorization**:
An Administrator's in-person approval of one restricted action inside another User's session, recorded with her identity and a reason.
_Avoid_: Remote approval, override

**Activity History**:
The Administrator's view of who recorded, corrected, or authorized each record, on which device, and when.
_Avoid_: Log, audit table

**Business Event**:
One fact the Store recorded, such as a Sale, an Expense, or a Stock Adjustment, with the User who recorded it, the Device, and when. It is never changed or deleted: a correction is a later Business Event linked to it, with its reason.
_Avoid_: Transaction, log entry

**Review List**:
The Administrator's single list of records flagged for her attention, each of which she marks as reviewed without changing the record. Five items are resolved by acting instead: a Product without a Reference Price leaves the list once she sets its price, a Seller's Stock Count once she confirms or discards each of its proposed Stock Adjustments, a Product with negative Stock once a count or a Stock Adjustment raises it, a Purchase pending costs once she completes its costs or voids it, and a pending Refund once she records it paid.
_Avoid_: Inbox, approvals queue

### Stock and money

**Product**:
A sellable model, such as one appliance or furniture model in one color and size, with its own Stock and Reference Price. The same model in another color or size is another Product.
_Avoid_: Variant, item, SKU

**Category**:
A Store-managed grouping of Products that suggests the descriptive attributes they record, beyond brand, reference, and color, and whether they are Serialized by default.
_Avoid_: Department, product type

**Serialized Product**:
A Product whose every unit is identified by its manufacturer serial. A unit's serial may stay pending when it is received or counted, but is required before the unit is sold.
_Avoid_: Tracked item

**Stock**:
The quantity of a Product the store currently has available to sell.
_Avoid_: Inventory count

**Uncounted Product**:
A Product whose Stock is unknown because it has been neither counted nor first received in a Purchase. Unknown is not zero: an Uncounted Product can still be sold, and its first confirmed Stock Count establishes its Stock.
_Avoid_: Zero Stock, out of stock

**Product Cost**:
What the Store paid for a product: the exact Purchase cost of a serialized unit, or the weighted average cost of a non-serialized product. It is fixed on the Sale Line when the Sale is made, and may be unknown for Stock with no recorded cost.
_Avoid_: Price, landed cost

**Estimated Margin**:
What a Sale Line's units bring in at their agreed unit price, minus their Product Cost. It excludes Expenses, freight, and every other cost, and is unknown when the Product Cost is unknown.
_Avoid_: Profit, earnings, utility

**Stock Adjustment**:
A reasoned correction to recorded Stock when the physical quantity and the recorded quantity differ.
_Avoid_: Edit, overwrite

**Stock Count**:
A physical count of any subset of Products, recorded by any User. A Seller counts blind, and each difference from the Stock recorded when a line was noted becomes a proposed Stock Adjustment that changes Stock only once the Administrator confirms it; her own counts apply at once. Applying a line sets Stock to the count plus what Sales and Purchases moved since it was noted.
_Avoid_: Inventory, Stock Adjustment

**Transfer Account**:
A Store-managed bank or digital-wallet account that receives or sends transfers, named by the Store rather than fixed to a specific bank. The Administrator creates, renames, and deactivates them; a deactivated one stays on the records that used it.
_Avoid_: Bank, Nequi, payment account

**Cash Movement**:
Money entering or leaving the Register in cash or through a Transfer Account for a reason other than a Sale, an Installment, or a Refund. Once a confirmed Daily Close covers one, it is not voided: the Administrator reverses it, and the reversal counts in the next Daily Close.
_Avoid_: Accounting entry, transaction

**Expense**:
A Cash Movement paying for a routine Store cost, classified by one Expense Category and paid with exactly one payment method: cash or one Transfer Account.
_Avoid_: Purchase, Supplier Payment

**Expense Category**:
A Store-managed classification of Expenses, separate from the Categories of Products. Every Store starts with Servicios, Transporte, Aseo, Arriendo, and Otro; the Administrator creates, renames, and deactivates them.
_Avoid_: Category (for Expenses), expense type

**Expense Threshold**:
The amount above which an Expense is flagged in the Review List when it is recorded. It never refuses an Expense. The Administrator sets it; until then no Expense is flagged for its amount.
_Avoid_: Expense limit, approval threshold

**Worker Payment**:
A Cash Movement paying a person for work done for the Store.
_Avoid_: Payroll, salary

**Owner Withdrawal**:
A Cash Movement in which the store owner takes money out of the business for herself.
_Avoid_: Expense, Worker Payment

**Owner Contribution**:
A Cash Movement in which the store owner puts her own money into the business.
_Avoid_: Sale, loan

**Supplier Payment**:
A payment to a Supplier toward exactly one Payable or as a Supplier Advance. It never takes the Payable below zero: what it pays beyond the balance is held as a Supplier Advance. It is a Cash Movement when made from the Register; when paid outside the Register it lowers the Payable, records who paid, and stays out of the Daily Close.
_Avoid_: Expense, Purchase

**Internal Transfer**:
A Cash Movement moving money between cash and a Transfer Account, or between Transfer Accounts, without income or cost to the business.
_Avoid_: Expense, deposit

**Other Income**:
A Cash Movement bringing money into the business from anything other than a Sale, an Installment, or an Owner Contribution, always with a description.
_Avoid_: Sale

**Opening State**:
The Stock counted so far, active Layaways, Opening Payables, open Supplier Advances, and cash with which the Store starts using Velkra. Products not counted by then stay Uncounted Products. The Administrator confirms it once; afterwards it is corrected only through ordinary corrections.
_Avoid_: Migration, historical data

**Opening Cash**:
The cash in the Register when a close period begins: the cash counted at the previous Daily Close, or the Opening State cash on the first day.
_Avoid_: Float, base

**Daily Close**:
The reconciliation, confirmed on the Register Device, of everything the Register received since the previous Daily Close, possibly spanning several days: cash is counted, each Transfer Account is confirmed, and every difference is explained. A confirmed Daily Close never changes; records that arrive late appear in the next one marked with their original date.
_Avoid_: Financial statement, accounting close, calendar-day report

**Cash Discrepancy**:
The explained shortage or surplus between the expected and the counted or confirmed amount for cash or a Transfer Account in a Daily Close. It never alters the counted amount, which becomes the next Opening Cash.
_Avoid_: Adjustment, loss

### Suppliers

**Supplier**:
A person or business from which the Store acquires products.
_Avoid_: Vendor

**Payable**:
The unpaid balance of one Purchase, or an Opening Payable, with at most one due date. A Supplier's debt is the sum of its open Payables.
_Avoid_: Expense, loan, Supplier balance

**Opening Payable**:
A Payable brought into the Opening State with its Supplier, balance, and due date, without Purchase lines.
_Avoid_: Historical Purchase

**Purchase**:
Products received from a Supplier in one delivery, recorded when they physically arrive, adding to Stock at once and preserving each unit cost, payments, and any remaining Payable. A Seller may record the products and quantities alone, leaving the Purchase pending costs until the Administrator completes it. A Purchase recorded by mistake is voided with a reason and recorded again; it stays listed.
_Avoid_: Purchase order, Stock entry, expense

**Supplier Advance**:
A Supplier Payment made before the products arrive, or the part of one beyond its Payable's balance, held for that Supplier and applied as payment to the Purchase that later receives them.
_Avoid_: Deposit, Supplier credit, Expense

**Supplier Return**:
Products from a Purchase sent back to the Supplier, removing them from Stock and reducing that Purchase's Payable. Money the Supplier hands back beyond the Payable enters only when received, as Other Income.
_Avoid_: Refund, Sale Reversal, Supplier credit
