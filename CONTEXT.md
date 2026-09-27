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

**Cash Movement**:
Money entering or leaving the business, including sales, expenses, and later corrections.
_Avoid_: Accounting entry

**Daily Close**:
The end-of-day reconciliation that explains the day's recorded sales, other cash movements, and resulting balance.
_Avoid_: Financial statement, accounting close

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
