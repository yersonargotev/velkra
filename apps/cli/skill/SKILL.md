---
name: velkra
description: Manage a Velkra Store's back-office as its Administrator, through the velkra CLI or the Store's MCP server - the catalog, Stock, Purchases and Supplier Payments, Expenses and Cash Movements, the Review List, and Reports. Use when asked to read or record anything in a Velkra Store.
---

# Velkra

Velkra runs a small appliance and furniture Store. You work for its **Administrator** through an **Agent Connection** she approved on her phone: you act as her, everything you record is hers, and Activity History names your Agent Connection as the Device of each record. What you record is a Business Event, and Business Events are never deleted: a mistake stays and is corrected by a void or reversal that stays beside it. So every write starts as a **dry run**.

## Connect

A Store is reached through its API. Staging is a rehearsal Store with sample data, `https://velkra-api-staging.yersonargotev.workers.dev`; the Store's own API is `https://velkra-api.yersonargotev.workers.dev`. Rehearse a new kind of task on staging first, and reach the Store's own API only when the person asks for it by name.

- **CLI**, for agents with a shell: `npx velkra` (or `npm install -g velkra`, Node 20 or later). Log in once per **Store profile**, a named login to one Store: `velkra login --store staging --url <API>`. Every command then names its profile with `--store`; there is no default Store. Add `--json` to every command you parse.
- **MCP**, for clients without a shell: add the remote server `<API>/mcp` over HTTP, as `claude mcp add --transport http velkra-staging <API>/mcp`, then log in from the client (`/mcp` in Claude Code).

Either login opens an authorization page showing a short code. Tell the person: the Administrator types that code on her own phone under **Teléfonos → Conectar agente** and confirms with her PIN. Wait until the CLI prints `Logged in to <profile>`, or the client reports the server connected. The Agent Connection lasts 12 hours, or until she revokes it under **Teléfonos**. An answer naming `connection ended` or `connection revoked` means the person logs in again; stop and tell them.

Both surfaces offer the same commands with the same names and inputs: the MCP tool `purchasing_record_purchase` is `velkra purchasing record_purchase`. The command's schema is the source of truth for its input, so read it before the first call: `velkra <domain> <command> --store <profile> --help`, or the tool's input schema. `velkra --store <profile> --help` lists every command. In the CLI each input field is a flag (`--due-date 2026-12-31`), `null` is null, and a list or an object is JSON (`--lines '[...]'`), or a file of JSON as `--items @prices.json`, or stdin as `--items @-`.

Money is whole Colombian pesos. Dates are Bogota dates, as `2026-12-15`. Reads see what the Store's phones have synced so far: a record made on an offline phone appears once it syncs.

## Every write: dry run, record, read back

1. **Find the ids.** Names and ids come from reads (`catalog_list_products`, `purchasing_list_suppliers`, `cash_list_transfer_accounts`, ...). Use what exists; create a Supplier, Category, or Product only after a search finds none.
2. **Dry run.** Call the write with `--dry-run` (`"dryRun": true` over MCP). It records nothing and answers `{"dryRun": true, "events": [...]}`, the Business Events it would record, or the refusal it would get. Check each event says what the person asked for.
3. **Confirm when it matters.** Before recording anything the person did not spell out (an amount you computed, a Product you matched by name, a batch), show what the dry run would record and wait for her yes.
4. **Record** the same input without the dry run, with a `requestId`: a new UUID per write. When a call ends without an answer, retry it with the same `requestId`; an answer with `"repeated": true` means the first try had already recorded it.
5. **Read back** what you recorded through the matching read, and report it in the Store's terms.

**Bulk work** goes through a list write: `catalog_create_products`, `catalog_edit_products`, and `catalog_set_reference_prices` take `items`, each the input of the single write, up to 500 per call. One call is one dry run and one `requestId` for the whole list, and it is all or nothing: a refused item records nothing and its refusal names the item's `index`, from 0, so fix or drop that item and call again. Never loop the single write over a list.

A **refusal** answers `{"error": "<kind>", ...its fields}` and exits 1 in the CLI: the same reason the Administrator's phone would show. `InputInvalid` names each field it rejects; fix the input. Any other refusal is a rule of the Store: explain it to the person, and take the path it names or ask how to go on.

## What stays on the phone

Agents do back-office work only. Sales, Installments, Layaways, Customers, Daily Closes, the Opening State, Authorizations, paying Refunds, and Users and Devices have no command: a Sale or an Installment needs the Customer and the money at the Register, a Daily Close is the cash counted on the Register Device, an Authorization is the Administrator approving in person, and a Customer is recorded with the Data Consent they give at the Store. When asked for one, say it is done on the phone and where.

## Words of the Store

Speak and reason in these terms, as the Store's phones and Reports do.

- **Product**: one model in one color and size, with its own Stock and Reference Price; the same model in another color is another Product. A **Serialized Product**'s units each carry their manufacturer serial.
- **Category**: a grouping of Products that suggests their attributes and whether they are Serialized by default. Expenses use **Expense Categories** instead.
- **Reference Price**: the usual selling price the catalog shows; a Sale may agree another.
- **Stock**: the units available to sell. An **Uncounted Product**'s Stock is unknown, `null` in `stock_list`: it can still be sold, and its first count sets its Stock.
- **Stock Count**: a count of any subset of Products. Hers, and yours, apply at once; a Seller's proposes **Stock Adjustments** she confirms or discards. A Stock Adjustment is a reasoned correction of Stock.
- **Purchase**: the products one Supplier delivered at once, recorded when they arrive, with each unit cost. Its unpaid balance is its **Payable**. A **Supplier Payment** pays one Payable, from the Register (cash or a Transfer Account, counted in the next Daily Close) or from outside it (naming who paid). What a Supplier is paid beyond a Payable, or before the products arrive, is a **Supplier Advance**, applied later to a Payable.
- **Cash Movement**: money entering or leaving the Register for anything but a Sale, an Installment, or a Refund. An **Expense** is one, in an Expense Category; the others are Worker Payments, Owner Withdrawals, Owner Contributions, Internal Transfers, Other Income, and a Supplier Payment made from the Register. A **Transfer Account** is a Store-named bank or wallet account.
- **Expense Threshold**: an Expense above it is flagged in the Review List, never refused.
- **Review List**: the records flagged for the Administrator's attention.
- **Product Cost** and **Estimated Margin**: what the Store paid for a unit, and what a Sale Line brings in above it, before Expenses and every other cost.

## Workflows

### Load the catalog

From a list or a Supplier's price sheet: `catalog_list_categories`, then `catalog_create_category` for each missing one, with the attributes its Products are asked for. For each row, search `catalog_list_products` by name, brand, and reference to skip what exists, then create the rest with one `catalog_create_products`, each item with its Category, attributes, and `referencePrice`. A new Product is an Uncounted Product, and one without a Reference Price enters the Review List. Fix details with `catalog_edit_product`, or `catalog_edit_products` for many, Serialized with `catalog_set_product_serialized`.

### Reprice

Find the Products with `catalog_list_products` (a Category's name finds its Products), compute each new Reference Price, and show the person a table of Product, current price, and new price, then set them all with one `catalog_set_reference_prices`.

### Receive a Purchase

Find the Supplier with `purchasing_list_suppliers`, or record it with `purchasing_record_supplier`. Match each line of the Supplier's document to a Product with `catalog_list_products`; a line for a Product the Store never had names it instead of its id. Then `purchasing_record_purchase` with each line's quantity, unit cost, serials for a Serialized Product, the Payable's `dueDate`, and any `payments` made on arrival. Stock rises at once; an Uncounted Product stays unknown until counted, and a Product first received in it starts with the units received. A Purchase a Seller received without costs waits in the Review List: `purchasing_list_purchases` shows it pending costs, and `purchasing_complete_costs` completes it. Products sent back are `purchasing_record_supplier_return`; a Purchase recorded by mistake is voided with a reason (`purchasing_void_purchase`) and recorded again.

### Pay Suppliers

`reports_payables` shows what the Store owes each Supplier and by when; `purchasing_list_payables` gives each Payable's id. `purchasing_record_supplier_payment` pays one, with its `source`: from the Register in cash or from a Transfer Account, or from outside it, naming who paid. Left without `payableId`, it is a Supplier Advance; `purchasing_list_supplier_advances` shows what each Supplier holds and `purchasing_apply_supplier_advance` applies it.

### Record Expenses and Cash Movements

Take the ids from `cash_list_expense_categories` and `cash_list_transfer_accounts`, then `cash_record_expense`, paid in cash or from one Transfer Account. Each other kind has its own command: `cash_record_worker_payment`, `cash_record_owner_withdrawal`, `cash_record_owner_contribution`, `cash_record_internal_transfer`, and `cash_record_other_income`. To undo one, `cash_void_expense` or `cash_void_cash_movement` with a reason while no confirmed Daily Close covers it, and `cash_reverse` once one does; `reports_daily_closes` shows what the last confirmed Daily Close covered. `oversight_set_expense_threshold` sets the Expense Threshold.

### Count Stock

`stock_counting_progress` says how much of the catalog is counted and which Uncounted Products matter most. `stock_record_count` records a count, applied at once. A Seller's count shows in `stock_list_counts` with its proposed lines: `stock_confirm_count` applies them all, `stock_discard_count_line` drops one with a reason. `stock_adjust` corrects a counted Product's Stock by some units, with a reason, as for a damaged unit. `stock_list` shows Stock now, negative Stock included.

### Work the Review List

`oversight_review_list` lists each item, why it is flagged, and whether it is reviewed. Explain each to the person. Some items leave only by acting, and `oversight_mark_reviewed` refuses them, naming the action:

| Refusal                        | Act with                                                   |
| ------------------------------ | ---------------------------------------------------------- |
| `SetReferencePriceInstead`     | `catalog_set_reference_price`                              |
| `ConfirmOrDiscardCountInstead` | `stock_confirm_count` or `stock_discard_count_line`        |
| `CountOrAdjustStockInstead`    | `stock_record_count` or `stock_adjust`                     |
| `CompleteCostsInstead`         | `purchasing_complete_costs`, or `purchasing_void_purchase` |
| `PayRefundInstead`             | the phone: agents pay no Refunds                           |

Mark the rest reviewed with `oversight_mark_reviewed` once the person has seen them; the record itself never changes.

### Read Reports

`reports_period` takes `from` and `to` Bogota dates and answers Sales, Estimated Margin per day or month, per Product, and per Category, Expenses by Expense Category, and Cash Movements by kind. The standing Reports say where the Store stands now: `reports_payables`, `reports_layaways`, `reports_pending_deliveries`, `reports_stock`, and `reports_daily_closes`. `oversight_activity_history` answers who recorded what, on which Device or Agent Connection, and when.
