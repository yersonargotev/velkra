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

**Sales Receipt**:
A non-fiscal document given to the Customer for a Sale, printable or shareable as a PDF.
_Avoid_: Invoice, tax invoice

**Pending Delivery**:
A paid Sale Line whose specific unit has already left available Stock but remains physically at the Store until handed to the Customer.
_Avoid_: Reserved Stock, Layaway

**Sale Reversal**:
An Administrator's reasoned undoing of a whole Sale or some of its Sale Lines, recorded alongside the original rather than deleting it.
_Avoid_: Deletion, void, return

**Product Change**:
The replacement of a Sale Line or Layaway Line with a different product, settling the price difference by payment or Refund.
_Avoid_: Exchange, return

**Refund**:
Money returned to a Customer from the Register because of a Sale Reversal, Product Change, or Layaway cancellation.
_Avoid_: Store credit, return

### Layaways

**Layaway**:
An agreement locally called a "separado" that holds agreed prices for one or more products for a set period while the Customer pays Installments; it reserves no Stock, and the products are received only after full payment.
_Avoid_: Credit Sale, reservation, installment sale

**Layaway Line**:
One product within a Layaway together with the price held for it.
_Avoid_: Reserved item

**Installment**:
A partial payment made toward a Layaway's outstanding balance.
_Avoid_: Deposit, Sale

**Installment Receipt**:
A non-fiscal document given to the Customer for an Installment, showing the amount paid, total paid, remaining balance, and hold date.
_Avoid_: Invoice, Sales Receipt

**Layaway Renewal**:
A new agreement on a Layaway whose hold period has ended, setting a new hold date and possibly new agreed prices while keeping its history.
_Avoid_: New Layaway, extension

### People and places

**Customer**:
A person who buys products or holds a Layaway. The first release records their name, address, phone number, and identity document; the only money the Store holds for a Customer is what they have paid on active Layaways.
_Avoid_: Account, buyer, store credit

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

### Stock and money

**Stock**:
The quantity of a product the store currently has available to sell.
_Avoid_: Inventory count

**Stock Adjustment**:
A reasoned correction to recorded Stock when the physical quantity and the recorded quantity differ.
_Avoid_: Edit, overwrite

**Transfer Account**:
A Store-managed bank or digital-wallet account that receives or sends transfers, named by the Store rather than fixed to a specific bank.
_Avoid_: Bank, Nequi, payment account

**Cash Movement**:
Money entering or leaving the Register in cash or through a Transfer Account for a reason other than a Sale, an Installment, or a Refund.
_Avoid_: Accounting entry, transaction

**Expense**:
A Cash Movement paying for a routine Store cost, classified by a Store-managed category.
_Avoid_: Purchase, Supplier Payment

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
A Cash Movement paying a Supplier toward a Payable.
_Avoid_: Expense, Purchase

**Internal Transfer**:
A Cash Movement moving money between cash and a Transfer Account, or between Transfer Accounts, without income or cost to the business.
_Avoid_: Expense, deposit

**Other Income**:
A Cash Movement bringing money into the business from anything other than a Sale, an Installment, or an Owner Contribution, always with a description.
_Avoid_: Sale

**Opening Cash**:
The cash in the Register when a close period begins: the cash counted at the previous Daily Close, or the Opening State cash on the first day.
_Avoid_: Float, base

**Daily Close**:
The reconciliation of everything the Register received since the previous Daily Close, possibly spanning several days: cash is counted, each Transfer Account is confirmed, and every difference is explained. A confirmed Daily Close never changes; records that arrive late appear in the next one marked with their original date.
_Avoid_: Financial statement, accounting close, calendar-day report

**Cash Discrepancy**:
The explained shortage or surplus between the expected and the counted or confirmed amount for cash or a Transfer Account in a Daily Close. It never alters the counted amount, which becomes the next Opening Cash.
_Avoid_: Adjustment, loss

### Suppliers

**Supplier**:
A person or business from which the Store acquires products.
_Avoid_: Vendor

**Payable**:
An amount the Store owes to a Supplier for products it has acquired but not fully paid for.
_Avoid_: Expense, loan

**Purchase**:
An acquisition of products from a Supplier that records product costs, payments, due date, and any remaining Payable.
_Avoid_: Stock entry, expense
