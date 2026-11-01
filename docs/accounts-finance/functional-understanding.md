# Accounts & Finance — Functional Understanding

## Scope and evidence

This is a read-only review of the current application source, UI components, API routes, declared database schema and automated tests. It does **not** confirm what tables, mappings or records exist in either live database. No database was queried and no transactions were created.

“Verified in code” means the behavior is present in the implementation; it does not mean the complete browser flow was manually exercised. If a feature is not connected to an accounting posting path, that is stated rather than assumed.

## Module inventory

| Module / entry point | Availability | What it does and how it affects accounting |
|---|---|---|
| Chart of Accounts — `/finance/chart-of-accounts` | UI + API | Lists and maintains accounts and hierarchy. New accounts start at zero; account creation itself makes no journal. |
| Account classifications / groups | Within Chart of Accounts | Classification and Group/Posting role are form fields, not separate menu pages. Group accounts are not postable. Classification choices are served by the API from code-defined options. |
| Finance account mappings | Within Chart of Accounts | Saves base and branch-specific posting accounts in `company_settings.finance_account_mappings`. |
| Posting review | Within Chart of Accounts | Lists finance posting events, reasons and retry eligibility. Retry is an action, not a substitute for correcting the source/mapping. |
| Journal Entries — `/finance/journal-entries` | UI + API | Creates manual journals, approval decisions and reversals. Posting is distinct from approval. |
| Journal Register — `/finance/journal-register` | UI + API | Searches journals by voucher, status and type; viewing/reporting only. |
| General Ledger — `/finance/general-ledger` | UI + API | Shows posted journal lines, running account balances and filters by date, voucher, account and branch. |
| Trial Balance — `/finance/trial-balance` | UI + API | Shows opening, period, closing, PTD and YTD values by account for a selected month. It is consolidated in the current UI. |
| Profit & Loss — `/finance/pnl` | UI + API | Calculates income and expense activity from posted journals in a date range; branch filter is available. |
| Balance Sheet — `/finance/balance-sheet` | UI + API | Shows Assets, Liabilities and Equity as of a date, including unclosed profit in equity. Current UI is consolidated, without a branch filter. |
| Accounts Payable — `/finance/payable` | UI + API | Shows supplier invoices, payments, credits, posting state and document-to-ledger reconciliation. |
| Accounts Receivable — `/finance/receivable` | UI + API | Shows back-office and legacy invoices as distinct sources and offers receipt entry where available. |
| Expenses — `/finance/expenses` | UI + API | Saves expenses and submits them for approval. Approval posts category expense against AP; the saved payment method is not used by that posting. |
| Vendor Payments — Purchase → Payment | UI + API, outside Finance menu | Completes payment against a finalized supplier invoice; this is the supported supplier settlement flow. |
| Cash & Bank Ledger — `/finance/cash-bank-ledger` | UI + API | Displays posted cash/bank-account activity from the ledger, not raw bank statement rows. |
| Bank Reconciliation — `/finance/bank` | UI + API | Displays statement transactions and reconciliation status. Matching changes status; it does not create a journal. |
| Cashier Adjustments — `/finance/cashier-adjustment` | UI + API | Records a cash shortage or excess and posts the mapped variance entry. |
| Daily Cash Closing — `/finance/cash-closing` | UI + API | Records closing information and POS/declared totals by enabled payment method. Variances may post; it is not a second sales journal. |
| Petty Cash — `/finance/petty-cash` | UI + API | Draft/approval/post workflow for voucher lines, including expense accounts and VAT. Refill is a separate cash/bank transfer action. |
| VAT Reports — `/finance/vat` | UI + API | Source-transaction VAT summary. It is not a direct trial balance of VAT control accounts. |
| Revenue Management — `/finance/revenue` | UI + API | Operational/source revenue view with POS posting status; not the formal ledger P&L. |
| E-Invoices / Back Office Invoice | UI + API, under Invoicing | Sales invoice and receipt flows can post revenue, VAT and AR/payment effects. |
| Sales Returns and Refunds | UI + API, under Invoicing | Verified full-value return credit and separate refund workflow. Partial/differently valued returns need review; no ingredient restock is made. |
| POS Sales and Payments | UI + API, under Restaurant Operations | A served order posts sales/tender/VAT from saved transaction details. Recipe consumption and COGS are a separate posting event. |
| Purchase Orders — Purchase → Purchase Order - LPO | UI + API | Creates/approves a commitment document. It does not create a journal or stock movement. |
| Goods Receiving — Purchase → Local Purchase - Goods Receiving | UI + API | Draft/Verified/Posted GRN. New GRNI flow posts when Posted and updates inventory; old receipts are not automatically backfilled. |
| Supplier / Purchase Invoices — Purchase → Vendor Invoice Register | UI + API | Direct invoices or invoices matched to a GRN; posting creates AP/VAT and either purchase cost or GRNI clearing. |
| Inventory Transactions / COGS | API-backed operations and reports | Inventory movements are stored in `inventory_transactions`. POS COGS needs a unique usable recipe and verified ingredient cost; unresolved cost is review work. |
| Stock Adjustments | UI + API, under Inventory & Warehouse | Creates branch-specific stock adjustment, then approval/posting path applies stock and accounting effects. |
| Stock Transfers | UI + API, under Inventory & Warehouse | Draft → In Transit → Received. Dispatch and receipt have separate branch accounting entries. |
| Wastage | UI + API, under Inventory & Warehouse | Records a stock movement. Current implementation has no corresponding finance journal. |
| Payroll | UI + API, under Human Resources | Generates monthly drafts, runs HR review checks, approves/posts salary payable and supports bank payment. Non-zero deductions/social insurance are blocked pending liability mappings. |
| Employee deductions / social insurance | Fields exist; accounting is incomplete | Payroll rows store these values, but the current finance posting path does not map or post them. |
| Fixed Assets | UI + API | Registers an asset and submits purchase for approval; purchase can post fixed asset/AP. Depreciation and disposal accounting were not found. |
| Approval Workflow — Administration → Approval Workflow | UI + API | Shared approval queue for linked sources, including journals and purchase/expense/asset records. Approval does not always equal posting. |
| Branch-level finance configuration | Within Chart of Accounts mappings | Base mapping plus explicit branch overrides. A branch is not inferred from a similar name. |
| Company financial settings | Supporting Settings pages | Payment-method, tax/VAT and branch settings supply choices and VAT configuration; they do not themselves post accounting transactions. |
| Cash flow statement | Not implemented as a dedicated Finance page/API | The legacy financial summary is not a cash-flow statement. |
| Depreciation / asset disposal posting | Not implemented in reviewed Finance routes | The asset register status can change, but no depreciation/disposal journal flow was found. |

All `/finance/*` navigation items require the Finance module permission. API routes also run staff authentication, module-permission checks and branch-scope enforcement. Some linked processes live under Purchase, HR, Inventory, Invoicing or Administration and require access to those modules as well.

## UI fields, filters and actions

These are controls found in the current frontend source. Grid columns and filters are listed where they affect a tester's interpretation.

| Page / form | Fields and controls | Meaning and effect |
|---|---|---|
| Chart of Accounts — Add/Edit Account | Account Code, Account Name, Type, Classification, Account role (Posting / Leaf account or Group account), Status, Parent Account, Branch | Identifies the account, its reporting category, hierarchy, posting eligibility and branch ownership. Code must be unique. Creating an account does not create a journal or opening balance. |
| Chart of Accounts — list | Search accounts; summary cards Total Accounts, Active, Assets, Liabilities, Revenue, Expenses; account name/code/type/branch/status; view GRNs; status toggle; edit | Search/cards filter the list. Deactivation changes future posting eligibility; it does not erase posted history. There is no opening balance input in this form. |
| Finance account mappings | Base/branch selector; account dropdowns for Accounts receivable, Accounts payable, Cash on hand, Petty cash, VAT control, Sales revenue, Service-charge revenue, Operating expense, Payroll expense/payable, Fixed assets, Cash overage/shortage, GRNI clearing, Ingredient inventory asset, POS ingredient cost of sales, Opening stock equity, Stock adjustment gain/loss, Due from/to branches; bank, payment-method, expense-category, purchase-category and Input VAT controls; Save mappings | Each dropdown chooses an existing account. Values are checked for account type, active status and posting eligibility. Branch overrides are explicit. |
| Posting review | Event/source/status/reason; retry where shown as eligible | A retry reuses the supported source snapshot and current mappings. It should be used only after understanding and correcting the stated cause. |
| Journal Entries — New Entry | Date, Branch, Voucher Type, Reference No, Description; Journal Lines: Account, line description, line branch, Debit, Credit; Add Line/remove line; Save Draft; Submit for Approval | Manual source and debit/credit detail. Amounts use BHD to three decimals. Each line must use an active postable branch-compatible account; journal totals must balance. |
| Journal Entries — approval/reversal | Approve, Return, Reject; optional comment; Reverse posted entry; required reversal reason; status action to post after approval | Approval is a decision; posting changes account balances. A reversal creates a separate correcting draft and does not erase the original. |
| Journal Register | Search vouchers; status filter; type filter; date range; table columns Voucher No, Date, Type, Description, Branch, Debit, Credit, Status, Created By | A journal listing. Use the source reference and status to trace the transaction; do not infer posting from source status alone. |
| General Ledger | From date, To date, search voucher/reference/account/description, voucher type, account, branch; Clear filters; pagination; account line detail | Posted journal movements and running balances. A ledger row is evidence of posted GL activity. |
| Trial Balance | Report month, account search, expand/collapse account groups, export | Shows opening and closing debit/credit, period debit/credit, PTD and YTD. YTD fiscal year starts April 1. No branch filter is present on the current page. |
| Profit & Loss | Branch, From date, To date, search by account name/code/type; financial-year close controls when available: Financial year, Branch, Equity account; draft close action | Report uses posted journals dated in the selected range. Year-end close creates a branch-scoped Draft journal; it is not an automatic posted close. |
| Balance Sheet | As-of date, account search, export | Displays Assets, Liabilities, Equity at a point in time, not period movement. No branch selector is present. |
| Accounts Payable | Search vendors; invoice/payment/credit and reconciliation summaries | Document-based outstanding balance is compared with mapped AP ledger balance. A missing posting, old unallocated payment or review event can produce a difference. |
| Accounts Receivable — Record Receipt | Date, Amount, Payment method, Reference (optional); select invoice then Record Receipt | Applies a receipt to an invoice's saved balance and creates a finance event. Amounts above the saved balance are rejected. |
| Expenses — Add Expense | Category, Branch, Description, Supplier, Amount (BHD), Date, Payment Method, Reference No | Saves the source expense and submits it for approval. Current posting uses Category/amount but credits AP regardless of Payment Method. |
| Vendor Payments — Record Payment | Vendor, Amount (BHD), Payment Method, Payment Date, Status, Reference, Supplier Invoice, Paying Bank Account when required, Notes | Completed status requires a finalized supplier invoice. A non-cash completed payment requires a bank account and reference. |
| Cashier Adjustments — New Cashier Adjustment | Branch, Cashier, Date, Shift, Expected Cash, Actual Cash, Approved By, Remarks | Difference is classified Short or Excess and mapped to cash-shortage/overage. |
| Daily Cash Closing — New Cash Closing | Date, Shift, Branch, Cashier, Opening Cash, POS totals and declared sales by method, Closing Cash, Notes | Saves a close and its payment-method snapshot. Required fields include date, cashier, branch and closing cash. It does not re-post POS revenue. |
| Petty Cash — voucher | Voucher No (generated), Voucher Date, Petty Cash Account, Reference, Branch / Outlet, Currency, Voucher Description; line date, expense account, description, reference, outlet/cost centre, VAT code, amount; Narration; Save Draft / Submit for Approval | Saves a multi-line voucher. Post is a separate Finance action available only after approval. Supported input is BHD and VAT comes from saved settings. |
| Petty Cash — refill | Branch / Outlet, Transfer Date, Petty Cash Account, From Cash / Bank Account, Amount (BHD), Completed Transfer Reference, Description | Records a refill/transfer between mapped cash accounts; separate from expense voucher posting. |
| Fixed Assets — Register New Asset | Asset Name, Category, Branch, Vendor, Purchase Value (BHD), Purchase Date, Warranty Expiry, Assigned To | Creates the asset record and submits purchase for approval. Asset status actions include maintenance and disposed, with Reason / Note. Status changes currently do not create a disposal journal. |
| Bank Reconciliation | Search/statement lines and reconciliation status (the source has no manual match journal form) | Reconcile/unreconcile changes status; it does not post accounting. Exact matching behavior should be manually checked with a safe test statement row. |
| VAT Reports | Source invoice/POS/purchase listings with Date, Reference, Party, Net Amount, VAT columns | Source-level report; compare its output to VAT control account GL activity. |
| Revenue Management | Period/source revenue views, POS posting summary, unresolved POS posting list | Operational/source view; use P&L for posted accounting revenue. |
| Purchase Order - LPO | Vendor, Expected Delivery, Notes, VAT Rate (estimate), Order Lines (Item, Qty, Unit, Unit Price); Create PO | Estimate VAT is not a posting. PO create/approval makes no journal and no stock change. |
| Goods Receipt Note | PO Reference, Vendor, Branch, Account, Receiving Date, VAT Rate (estimate), Remarks; line Item, received quantity, unit, unit cost; Add Line; Create GRN; Verify; Post | PO selection supplies vendor/details when available. Account is the debit account for the new GRNI flow; branch is required. Posting is the inventory/GL transition. VAT estimate does not change inventory value or post VAT. |
| Supplier invoice | Vendor, branch/date, invoice/reference, GRN link or direct purchase category, amounts/lines/VAT (exact controls depend on current invoice form) | Draft/approval/received states control source posting. A GRN-linked invoice must match the verified receipt; a direct invoice follows its mapped purchase category. Confirm any label not visible in the running UI before entering data. |
| Stock Adjustment | Branch, Adjustment Type (Opening Stock / Increase / Decrease), Date, Reason, Line Items (Item, quantity/unit/cost as displayed); Add Line | Source adjustment is reviewed/approved before stock and financial posting. Branch-specific mapping and valid valuation are prerequisites. |
| Stock Transfer | From Location, To Location, Date, Notes, Items (item and quantity); Add Line | Draft has no effect. Dispatch and receipt are distinct status actions with separate stock and inter-branch entries. |
| Wastage | Branch, Item, Qty, Unit, Unit Cost, Reason, Approved By, Date | Current source route writes the wastage record and inventory movement; it does not create a finance journal. |
| Payroll | Payroll period, branch selection for generating drafts, search employees; payroll rows include basic salary, allowances, overtime, deductions, social insurance; view/approve/payment fields | HR review confirmation is required before approval. Payment form uses mapped bank account, payment date and reference. Non-zero deductions/social insurance block finance posting pending explicit mappings. |
| POS Terminal | Search by item name/code; order items/quantities; customer and order notes where used; tender rows/payment method/amount/reference; checkout/serve | Operational order snapshots drive sales posting. Tender splits must total the order; exact tax/discount/service charge is calculated and saved by POS logic, then posting uses that evidence. |
| Sales Return | Invoice / POS receipt reference, Customer, Branch, Return Reason, Date, Notes, Return Items (item, qty, unit price); status action; Record Refund payment method/reference/date/amount | Return approval validates a posted original and only automatically credits supported full-value returns. Refund is separate. No stock is restored. |

## Data model, services and relationships

| Data area | Declared records / fields | How they relate |
|---|---|---|
| Chart and ledger | `accounts` (unique code, name, type, classification, parent, branch, status, group flag, current balance); `journal_entries` (number/date/branch/voucher/reference/description/status, JSONB `lines`, approval history) | Journal lines carry account IDs and amounts in JSON. Posting updates account balances and journal status. The live schema was not queried. |
| Mapping / review | `company_settings` key `finance_account_mappings`; `finance_posting_events` (source type/id/event type, journal id, status/reason, JSON source payload; unique source+event) | Mapping choices control auto journal accounts. NeedsReview events do not count as posted GL. |
| Approvals | `approvals`; linked source IDs/types and decision/status; journal approval history | Shared workflow, distinct from posting. Approval schema setup is performed only in development by the reviewed helper; repository production migration was not found. Verify deployment schema. |
| Purchasing | `purchase_orders`, `purchase_order_lines`, `goods_receiving`, `goods_receiving_returns`, `purchase_entries`, `vendor_payments`, `purchase_returns`, `vendors` | PO is commitment. GRN is physical receipt. Invoice establishes AP. Payment and credit reduce invoice document balance. GRN/invoice relationship uses `goods_receipt_id` in the new workflow. |
| Sales / receivables | `orders`, `order_payments`, legacy `invoices`, `back_office_invoices`, `invoice_lines`, `customers`, sales return/refund records | Operational and invoice sources are kept distinct in reports; receipts produce finance events and update document balances. |
| Inventory / COGS | `inventory_items` (stock, unit cost, location), `inventory_transactions`, `recipes`, `stock_adjustments`, `stock_transfers`, `wastage` | New inventory events are idempotent per source line. POS COGS depends on recipe and stock valuation. |
| Other finance | `expenses`, `payroll_entries`, `employees`, petty-cash voucher/lines, `cash_closings`, `cashier_adjustments`, `bank_accounts`, `bank_transactions`, `fixed_assets` | Operational rows feed approval and/or finance posting. Some are source-only or incomplete for accounting, as listed above. |

API routers are mounted behind staff authentication, Finance/module permission checks and branch-scope enforcement. Main finance endpoints include `/accounts`, `/finance/account-mappings`, `/finance/posting-events`, `/journal-entries`, `/general-ledger`, `/trial-balance`, `/pnl`, `/balance-sheet`, `/accounts-payable`, `/accounts-receivable`, `/invoice-receipts`, `/revenue-management`, `/bank-reconciliation`, `/vat-reports`, `/cash-closings`, `/petty-cash/*`, and `/fixed-assets`. Related routers handle `/expenses`, `/purchase-orders`, `/goods-receiving`, `/purchase-entries`, `/vendor-payments`, `/payroll`, `/stock-transfers`, `/stock-adjustments`, `/wastage`, POS orders, invoices and returns.

## Source-to-ledger map

| Source action / required state | Posting event and journal | Inventory / cash | AP / AR / VAT | Reports |
|---|---|---|---|---|
| PO create or approve | None | No stock/cash effect | No AP/VAT effect | PO list only |
| New GRN Posted | Dr selected receipt account; Cr GRNI | Inventory movement on successful posting | GRNI liability; estimate VAT is not posted | Journal/GL/TB/BS; inventory |
| GRN-linked invoice received | Dr GRNI; Dr Input VAT when actual invoice VAT exists; Cr AP | No duplicate stock increase | AP increases; input VAT recorded | AP, GL, TB, BS, VAT source report |
| Direct purchase invoice received | Dr mapped purchase/category account; Dr Input VAT when applicable; Cr AP | Inventory depends on actual source flow; confirm item movement status | AP increases | AP, GL, TB, P&L or BS depending debit account |
| Vendor payment Completed | Dr payable account verified from source invoice; Cr mapped cash/bank account | Cash/bank decreases | AP decreases | AP, cash/bank ledger, GL, TB, BS |
| POS order Served | Dr each tender; Cr net sales, service charge if mapped, output VAT | No ingredient effect in sales event | Output VAT liability | Revenue, GL, TB, P&L |
| POS recipe consumption | Dr COGS; Cr inventory | Inventory decreases by recipe quantity and saved unit cost | None | Inventory, GL, TB, P&L |
| Invoice issued | Dr AR; Cr revenue and output VAT | None | AR and output VAT increase | AR, VAT source report, GL, TB, P&L, BS |
| Customer receipt | Dr mapped payment; Cr AR | Cash/bank increases | AR decreases | AR, cash/bank, GL, TB, BS |
| Expense Approved | Dr mapped category; Cr AP | Current code does not credit cash/bank from the saved method | AP increases | GL/TB/P&L; source expense |
| Petty-cash voucher Posted | Dr saved expense lines; Dr Input VAT if applicable; Cr selected petty-cash account | Petty cash decreases | VAT input asset increases | GL/TB/P&L/BS |
| Payroll Approved (only supported zero-deduction case) | Dr payroll expense; Cr payroll payable | No bank change until payment | Payroll payable increases | GL/TB/P&L/BS |
| Payroll Paid | Dr payroll payable; Cr mapped bank | Bank decreases | Payroll payable decreases | GL/TB/BS |
| Transfer dispatch / receipt | Dispatch Dr interbranch receivable, Cr sending inventory; receipt Dr receiving inventory, Cr interbranch payable | Stock leaves/sends then arrives; branch-specific valuation | Interbranch balances | GL/TB/BS, inventory |
| Stock adjustment Posted | Branch/type mapping; opening stock credits opening equity; increases/decreases use adjustment gain/loss mapping | Stock and inventory value change | May change equity or P&L based on adjustment | GL/TB/P&L/BS, inventory |
| Wastage recorded | No finance journal found | Inventory decreases | No corresponding expense recognized in GL | Inventory changes; P&L does not receive matching expense |
| Sales return Approved / refund | Verified credit journal; refund is separate payment journal | No restock | Customer credit/AR; refund reduces cash/bank | GL/TB/P&L/BS, return/refund |
| Cash closing / cashier adjustment | Cash variance event only when supported variance exists | Cash variance | Over/short account | GL/TB/P&L/BS |
| Bank reconciliation match | No journal | Only match status | No AP/AR change | Reconciliation page; ledger unchanged |

## Accounting and report rules

| Account type | Normal balance | Normal increase |
|---|---|---|
| Assets | Debit | Debit |
| Expenses / Cost of Goods Sold / Other Expenses | Debit | Debit |
| Liabilities | Credit | Credit |
| Equity | Credit | Credit |
| Revenue / Other Income | Credit | Credit |

The exact entry depends on the actual transaction and selected mappings. P&L uses Posted journal lines within its selected dates and optional branch. The Trial Balance is month-based and derives PTD/YTD; fiscal year begins April 1. The Balance Sheet is an as-of-date report, not a period movement, and is consolidated in this UI. The account’s stored balance and posted journal activity both participate in balance reporting, so legacy balance differences require reconciliation.

The VAT report is source-based, while VAT control accounts are ledger-based. Revenue Management and the legacy `/reports/financial` view are also source/operational reports and can differ from the posted-ledger P&L. Do not treat a balanced Trial Balance alone as proof that transactions used the right accounts.

