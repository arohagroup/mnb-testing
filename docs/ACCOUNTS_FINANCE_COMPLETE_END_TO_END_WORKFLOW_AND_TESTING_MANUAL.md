# Accounts & Finance: End-to-End Workflow and Testing Manual

**Application:** Restaurant Management Software  
**Reviewed:** 2026-11-04  
**Purpose:** Explain the workflows present in this application and provide a controlled, repeatable verification plan.  
**Evidence standard:** “Implemented” means the route/page/logic is present in source. It does not mean this manual completed a live end-to-end transaction or certified the books.

> ## Stop: write testing is not currently safe
>
> This was a read-only source/configuration review. The workspace secret-name inventory lists `NEON_DATABASE_URL` and `DATABASE_URL` in both Development and Production; it does not list `PRODUCTION_NEON_DATABASE_URL`. The database package selects `NEON_DATABASE_URL` first in Development and prefers `PRODUCTION_NEON_DATABASE_URL` in Production, falling back to `NEON_DATABASE_URL` and then `DATABASE_URL`. Secret values were not accessed. Same-name secrets may be scoped to different values, so the actual host/database identities could not be compared and independent isolation is **unverified**. The `USE_PRODUCTION_DATABASE=false` flag does not override the package’s Development URL selection.
>
> **Do not create, edit, approve, post, reverse, delete, or import test transactions; do not run database-backed test suites or seeders until a distinct Development database has been configured and its isolation verified.** Synthetic examples and test cases below are documentation only. No transaction or workflow was changed while preparing this manual.

## 1. What the application supports

This is a multi-branch restaurant operations and accounting application, not a hotel PMS. Its Accounts & Finance module includes a chart of accounts, explicit posting mappings, journal workflow, GL, trial balance, P&L, balance sheet, AP/AR views, receipts, cash and bank ledgers, VAT reports, expenses, petty cash, cash closing, cashier adjustments, and a fixed-asset register.

The application does **not** currently expose a Cash Flow Statement page/API or a depreciation calculation/posting workflow. The Fixed Assets page description mentions lifecycle/depreciation tracking, but no depreciation journal workflow was found. There is no hotel room/folio/night-audit revenue flow. Do not treat those as implemented.

The source review found API and UI tests for several accounting areas, but none were run for this task. Runtime correctness, current production balances, and current live approval/posting states are therefore **unverified** by this manual.

### Evidence labels used below

- **Implemented**: a relevant page/route and source logic are present. This is not a claim that a live transaction was tested.
- **Partial**: a flow exists but has a known exception, a limited path, or a missing accounting leg/control.
- **Missing**: no supporting page/API/calculation was found in the reviewed application.
- **Unverified**: the available source does not establish a current live-data state or behavior; no safe runtime test was performed.

Workflow status in the traceability matrix refers to source implementation. No workflow is certified as working against a live database; all end-to-end runtime behavior remains **unverified** because no live or isolated-Development transaction was run.

## 2. Navigation and branch scope

### Accounts & Finance

Open the left navigation **Accounts & Finance** section:

| Screen | Route | Primary use |
|---|---|---|
| Chart of Accounts | `/finance/chart-of-accounts` | Account master, finance mappings, posting review |
| General Ledger | `/finance/general-ledger` | Posted journal lines by account |
| Journal Entries | `/finance/journal-entries` | Manual journals, drafts, journal approvals and reversals |
| Journal Register | `/finance/journal-register` | Journal register and review queue |
| Trial Balance | `/finance/trial-balance` | Account totals and period/YTD movement |
| Profit & Loss | `/finance/pnl` | Posted income and expense activity for a date range |
| Balance Sheet | `/finance/balance-sheet` | Asset, liability and equity balances as of a date |
| Accounts Payable | `/finance/payable` | Supplier document/payable view |
| Accounts Receivable | `/finance/receivable` | Customer invoice/receipt view |
| Cash & Bank Ledger | `/finance/cash-bank-ledger` | Cash/bank account activity |
| Expenses | `/finance/expenses` | Expense request and approval |
| Cashier Adjustments | `/finance/cashier-adjustment` | Cash over/short records |
| Revenue Management | `/finance/revenue` | Revenue by source, branch, period and channel |
| Bank Reconciliation | `/finance/bank` | Bank transactions and reconciliation status |
| VAT Reports | `/finance/vat` | Output/input VAT source lines |
| Daily Cash Closing | `/finance/cash-closing` | POS tender comparison and cash count |
| Petty Cash | `/finance/petty-cash` | Multi-line petty-cash vouchers |
| Fixed Assets | `/finance/fixed-assets` | Asset register and approval submission |

### Related operational screens

| Work | Route |
|---|---|
| POS Terminal | `/pos-terminal` |
| Customer invoice register | `/invoicing/invoices` |
| Quotations | `/invoicing/quotations` |
| Sales Returns | `/invoicing/sales-returns` |
| Back Office Invoice | `/invoicing/back-office-invoice` |
| Recipe Management | `/inventory/recipes` |
| Inventory Management | `/inventory` |
| Stock Adjustments | `/inventory/stock-adjustments` |
| Stock Transfers | `/inventory/stock-transfers` |
| Wastage Management | `/inventory/wastage` |
| Supplier Master | `/procurement/vendors` |
| Purchase Request | `/procurement/requests` (route exists; current Purchase sidebar list does not show a separate link) |
| Purchase Order (LPO) | `/procurement/orders` |
| Goods Receipt Note | `/procurement/receiving` |
| Vendor Invoice Register | `/procurement/purchase-entry` |
| Purchase Payment | `/procurement/vendor-payments` |
| Purchase Return | `/procurement/purchase-returns` |
| Approval Workflow | `/admin/approvals` |
| Tax & VAT Settings | `/settings/tax` |

There are eight canonical outlets: **Hoora, Muharraq, Juffair, Isa Town, Zallaq, Riffa, Nuwaidrat, and Budaiya**. Choose the correct outlet on the transaction and check that the logged-in user has access to it. The code preserves some historical names/aliases; do not rename or reassign historic rows as part of a routine test.

## 3. Accounting rules to use throughout

1. **Only a Posted journal is in the General Ledger.** A Draft, Pending Approval, Approved, or NeedsReview source is not proof that the corresponding ledger movement exists.
2. **A source record and its posting event are different records.** `finance_posting_events` is the link between a source transaction and an automatically generated journal. Review both the event status/reason and its linked journal.
3. **NeedsReview is a hold, not a partial success.** Resolve the source detail or mapping first. Do not duplicate the transaction or create a compensating invoice/journal to make a screen look complete.
4. **Postings use BHD to three decimal places.** Journal entries need at least two lines, one debit or credit per line, positive non-zero totals, and equal debit/credit totals.
5. **Use an active posting-level account.** Inactive accounts, group/parent accounts, incompatible account types, and accounts assigned to a different branch are rejected by validation.
6. **Mappings are explicit and branch-aware.** The application does not infer a missing account from an account name, supplier, payment method, or another outlet’s balance. Branch overrides are stored in `company_settings.finance_account_mappings`.
7. **Approval is not the same as posting.** A document can be approved while its finance event is NeedsReview. Check that the event and journal are Posted.
8. **Do not backfill historical transactions.** The code intentionally refuses some legacy receipt/POS paths. A later recipe or mapping does not silently rewrite the historical sale.
9. **Do not edit a posted journal to correct it.** Use an approved reversal/correction workflow and retain the original source and audit history.
10. **Minimum stock is not on-hand stock.** Minimum quantity drives warnings; only posted receipts, adjustments, transfers, production, or valid recipe consumption change actual stock.

## 4. Chart of Accounts and posting mappings

### 4.1 Maintain the chart

In **Chart of Accounts**, review account code, name, type, classification, branch, parent/group status, and active status. Keep control accounts and posting accounts distinct. Use leaf accounts for journals. An account’s stored balance is not a substitute for missing posted source activity.

The supported classifications include:

- Assets: Fixed Assets, Current Assets, Other Assets
- Liabilities: Current Liabilities, Long Term Liabilities, Non Current Liabilities, Investments
- Equity: Equity / Capital
- Revenue: Income, Other Income
- Expenses: Cost of Sales, Expenses
- Cost of Goods Sold: Cost of Sales
- Other Income: Other Income
- Other Expenses: Expenses

Do not change a classification, branch, opening balance, or historical account mapping solely to make a report display a desired amount. Review the effect on posted journals and obtain accounting approval first.

### 4.2 Configure finance mappings

Use **Chart of Accounts → Finance Mappings** (or the equivalent mapping panel on that page). Configure and review mappings for each outlet. The API validates account type, active status, leaf/posting-level status, and branch compatibility.

| Mapping | Expected account type |
|---|---|
| `accountsReceivable` | Assets |
| `accountsPayable` | Liabilities |
| `cashOnHand` | Assets |
| `pettyCash` | Assets |
| `vatControl` | Liabilities (output VAT) |
| `salesRevenue` | Revenue |
| `serviceChargeRevenue` | Revenue |
| `operatingExpense` | Expenses |
| `payrollExpense` | Expenses |
| `payrollPayable` | Liabilities |
| `fixedAssets` | Assets |
| `cashOverage` | Other Income |
| `cashShortage` | Other Expenses |
| `grniClearing` | Liabilities |
| `inventoryAsset` | Assets |
| `costOfSales` | Cost of Goods Sold |
| `openingBalanceEquity` | Equity |
| `inventoryAdjustmentGain` | Other Income |
| `inventoryAdjustmentLoss` | Other Expenses |
| `interbranchReceivable` | Assets |
| `interbranchPayable` | Liabilities |
| `vatInputControl` | Assets |
| `paymentMethodAccounts` | Payment-method ID → active leaf Assets or Liabilities account |
| `expenseCategoryAccounts` | Expense category → active leaf Expenses account |
| `purchaseCategoryAccounts` | Purchase category → active leaf Assets, Cost of Goods Sold, or Expenses account |
| `bankAccounts` | App bank-account ID → active leaf Assets account |

Branch overrides merge explicitly with the base mapping. Do not copy another branch’s account IDs without checking the account’s branch. Older `cardClearing`, `benefitClearing`, and `onlineClearing` values are preserved for compatibility but are not used by the current tender posting path; current POS posting uses `paymentMethodAccounts`.

### 4.3 Posting Review

Open **Chart of Accounts → Posting Review** or the review area linked from the Journal Register. Filter by status/source, open the source, read the review reason, and correct only the underlying verified issue. The posting-event endpoint supports review and eligible retries; it does not authorize historical backfill. For GRNs, a finance-account correction is narrowly limited to eligible new-flow posted receipts with no linked journal; the route rejects legacy records and already-linked journals.

## 5. Journal entry workflow

### Manual journal steps

1. Open **Accounts & Finance → Journal Entries → New Entry**.
2. Enter date, branch, voucher type, reference, and a clear description.
3. Add at least two lines. Select an active posting-level account for the chosen branch; add a line description, optional line branch/cost center where shown, and a debit or credit amount.
4. Confirm debits equal credits to BHD 0.001. Save as **Draft** to hold it, or submit as **Pending Approval**.
5. A separate authorized approver reviews it in the journal approval queue / Approval Workflow. The creator cannot approve their own journal.
6. Once Approved, an authorized user posts the journal. Confirm **Posted** status and then verify the same reference in Journal Register and General Ledger.
7. Draft or Returned entries may be edited; only Draft/Returned entries can be deleted. Posted journals require a reversal with a reason; the reversal is a new journal, not deletion.

### Example only — not a real transaction

For a synthetic BHD 11.000 customer invoice (BHD 10.000 net plus BHD 1.000 VAT):

| Account | Debit | Credit |
|---|---:|---:|
| Accounts Receivable | 11.000 | — |
| Sales Revenue | — | 10.000 |
| Output VAT Control | — | 1.000 |

On receipt, a separate journal would debit the mapped cash/bank account and credit Accounts Receivable. Never create this example in the current database.

## 6. End-to-end transaction workflows

### 6.1 POS sale, tender, tax, stock and cost

1. In **POS Terminal**, choose the correct branch/table/order type, menu items and quantities, discounts, and configured payment method(s).
2. For cash, tendered amount must cover the cash allocation; for a voucher, a reference is required. In Mixed mode, add at least two tenders. Allocations must sum exactly to the server-calculated total.
3. Finalize/serve the order once. The server recalculates tax from saved tax settings and creates the order/payment rows in one transaction.
4. Check **E-Invoices**: completed POS bills appear in the register as POS source rows. This is a combined read view, not a second customer invoice and not a second accounting posting.
5. Check **Journal Entries** by order number. A posted POS sales journal separates payment/tender debit, net sales/service charge credits, and output VAT credit according to the configured mappings. Then check GL, Trial Balance, P&L, VAT Reports, Revenue Management, and Sales Reports.
6. Recipe cost is a distinct event: it requires exactly one valid recipe for each sold item, positive yield, every ingredient mapped to stock at that branch, sufficient on-hand quantity, valid units, and positive verified costs. If any line fails, the app holds the whole recipe movement for review; it does not deduct a partial recipe. Check Inventory Management / Inventory Posting Review and the `pos_order_cost` posting event.
7. Do not retry by creating a second sale. A later recipe edit does not backfill the old sale.

**Typical posting shape (synthetic):** Dr payment account 11.000; Cr Sales Revenue 9.000; Cr Service Charge Revenue 1.000; Cr Output VAT 1.000. Cost is separate: Dr Cost of Sales / Cr Inventory Asset for the verified recipe cost.

### 6.2 Customer E-Invoice / Back Office Invoice / POS register

1. Create/confirm a customer in **CRM & Loyalty → Customer Management** when the customer invoice needs an identified customer. POS walk-in orders can remain a walk-in customer and do not need a customer master record.
2. In **Restaurant Operations → Invoicing → E-Invoices**, create a customer invoice with customer, branch, issue date, due date, at least one line, description, quantity, unit, unit price, and optional note. The line may optionally link to branch stock.
3. Save as Draft to review. Issue only after checking date, customer, branch, price and VAT. Issuing posts the receivable, revenue and VAT event when mappings are valid. A Draft is not an issued receivable.
4. For payment, record an invoice receipt against the correct source (legacy or back-office), invoice, enabled payment method, positive amount, date, and reference if applicable. Amount cannot exceed the outstanding balance. Check Accounts Receivable and the receipt posting journal.
5. For a Back Office Invoice, link physical goods only when appropriate. Stock is decremented on dispatch, not when the invoice is drafted. Dispatch requires a stable idempotency key and selected lines. Check the dispatch and inventory movement; do not dispatch twice.
6. The E-Invoice register combines source-tagged customer invoices, Back Office invoices, and completed POS bills. POS orders remain their own source and do not get reconstructed as customer invoices or posted twice.

The in-app “E-Invoice” feature is an internal invoice workflow; it does not submit documents to a government e-invoicing portal.

### 6.3 Quotation

Create a quotation with customer/prospect, branch, date, expiry, items, quantities, prices, tax and notes. Save and review the quote state. A quotation is not a posted sale, AR balance, VAT sale, or inventory issue until the supported conversion/fulfillment process creates a final invoice/order. Verify the quote’s source link before treating it as accounting activity.

### 6.4 Sales return and customer refund

1. Open **Sales Returns** and select the actual original invoice/POS source, branch, date, returned item/quantity, reason and evidence.
2. Submit for approval; the approval decision updates the linked return. Do not approve a return without confirming the original posted sale and remaining refundable amount.
3. A credit journal is automatic only when the source sale has a complete verified posted journal and the return is the full original invoice value. Partial or differently valued returns go to finance review for manual accounting.
4. Returns do not put cooked ingredients back into stock. The current source payload marks stock effect `none`.
5. A refund is a separate step after the credit is posted. Choose an enabled cash/card/bank payment method and amount no greater than the verified refundable balance. Non-cash refunds require a transaction reference. Check the refund posting in Journal Entries/GL and the refund record.
6. Never issue a second credit or refund to compensate for a NeedsReview event.

### 6.5 Purchase Request and Purchase Order (LPO)

1. Open the Purchase Requests view at `/procurement/requests` if it is available to your role. Enter branch, requested item/quantity, supplier/context, and reason, then submit it to Approval Workflow. The route is registered and included in the procurement permission list, although the current Purchase sidebar group does not show a separate Purchase Requests link.
2. A purchase order starts as Draft. Enter active vendor, branch, order/delivery dates, lines (item, quantity, unit, unit price), VAT rate, and notes.
3. Submit the PO for approval. Approve/reject through Approval Workflow; do not set Approved directly from the form. Only Draft orders can be edited; final records retain their original detail.
4. A PO is a commitment, not a stock receipt or GL liability. Receiving and vendor invoice posting are separate steps.

### 6.6 Goods Receipt Note (GRN), inventory and GRNI

1. Confirm supplier is active/approved, branch and VAT registration settings are correct, then create a GRN with vendor, branch, date, PO reference (if any), selected receipt/debit account, line item, received quantity, unit, positive unit cost, VAT and remarks.
2. Save Draft, verify actual quantities/costs, then move Draft → Verified → Posted. Posted receipts cannot be reset.
3. Posting a new-flow GRN records inventory movement and a finance event. With valid mappings the accounting is Dr selected inventory/expense account, Cr GRNI liability. Inventory is increased by the receipt quantity.
4. Check the GRN’s inventory status and finance status separately. If either is NeedsReview, resolve the explicit reason before proceeding.
5. Legacy GRNs without captured GRNI snapshots are not automatically backfilled.

### 6.7 Vendor invoice, GRN matching and supplier payment

1. Enter a vendor invoice with supplier, branch, date, invoice reference, line/item, quantity, price, VAT and optional linked GRN.
2. For a GRN-matched invoice, use the same supplier and match the full remaining goods value (after operational receipt returns), with the correct VAT. A partial/different value is held for review. The route prevents duplicate inventory receipt for a matched GRN.
3. When the matched invoice posts, it clears GRNI and recognizes Accounts Payable/Input VAT using configured mappings. Direct invoices require explicit purchase-category, Input VAT (where VAT applies), and AP mappings; a direct stock invoice may create inventory movement.
4. Record payment in **Purchase → Payment** using vendor, invoice/PO reference, payment date, amount, method, bank and transaction reference. A Paid label cannot settle debt if payment and confirmed credits do not cover the invoice.
5. Check the supplier activity/payable report, finance posting event, cash/bank journal, Accounts Payable and GL. Avoid counting both a PO and its invoice as separate payable debt.

### 6.8 Purchase Return vs. Goods Receipt Return

- **Goods Receipt Note Return** is the operational return of received goods and is used when stock physically leaves the branch.
- **Purchase Return** is a supplier credit linked to a source invoice and/or LPO; it changes the financial amount owed and may update supplier credit.
- These are different records. Do not create both for one economic event unless both the physical return and invoice credit are actually required. Confirm the source invoice, LPO, branch, item, quantity, unit price, VAT, reason and remaining credit before confirming.

### 6.9 Expense approval and posting

1. Open **Accounts & Finance → Expenses → New Expense**.
2. Enter category, branch, description, supplier, amount; date and payment method; reference is optional. Description, amount and supplier are required by the screen.
3. Save/submit. The API creates a linked Expense approval. Review it in **Approval Workflow**; only Pending, Returned or Rejected items are editable/removable. Approved items are locked.
4. Approval creates a finance posting event using the explicit category mapping and AP mapping. Check Posting Review, event, journal, GL, P&L and AP.
5. **Important implementation limitation:** the approval posting builder currently credits Accounts Payable regardless of the expense’s stored payment method. Do not assume an expense marked “Cash” or “Bank Transfer” also records the cash/bank settlement. Verify the journal and record a separately approved payment workflow if required by policy.

### 6.10 Petty cash voucher

1. Enter voucher date, branch, payee/description, petty-cash account and one or more lines. Each line includes expense account, line date, description, reference/outlet, VAT code/rate and amount.
2. Save Draft, review totals and VAT, then submit for approval. A separate finance approver decides it.
3. Post the approved voucher. The posting debits expense lines, debits Input VAT when applicable and credits the petty-cash account for the total. If VAT input mapping/account is invalid, posting becomes NeedsReview.
4. Verify the linked event/journal and GL. Only unposted Draft vouchers can be deleted; corrected vouchers use a new record rather than mutating an immutable posted voucher.

### 6.11 Opening stock, adjustments, transfers and wastage

- **Opening stock / stock adjustment:** enter branch, date, reason/type and each item’s verified actual quantity and unit cost. Submit through approval, then use **Post to Inventory & Accounts** only after review. A posted opening adjustment uses Inventory and Opening Balance Equity mappings; adjustments may use gain/loss mappings. Confirm inventory, event, journal and the Stock Valuation/Inventory Ledger report.
- **Stock transfer:** record sending branch, receiving branch, items, quantities and costs. Verify sending and receiving legs independently; branch-specific interbranch accounts are required. Check both branch stock ledgers and the two financial legs.
- **Recipe consumption:** only finalized POS sales with complete recipes and sufficient, mapped branch stock create full recipe deductions. Missing/invalid ingredients hold the whole recipe movement.
- **Wastage:** record branch, item, quantity, reason and date. The inspected current code path records inventory movement for new wastage but does not create a finance journal event. Do not assume wastage is reflected in P&L/GL; confirm a separately authorized accounting process until this gap is closed.
- **Minimum quantity:** set the reorder alert separately. A minimum of 4 does not create 4 units of stock.

### 6.12 Payroll approval and payment

1. Confirm the employee is active and verify the fixed salary against Employee Management. Enter the payroll period, allowances, overtime, deductions and social insurance; a duplicate employee/period is rejected.
2. Review shifts, approved leave, attendance, timesheets and fixed salary. The approver must confirm those checks before payroll approval.
3. Approval creates the payroll finance posting (Dr payroll expense, Cr payroll payable) using branch mappings. A failure to post blocks approval.
4. Deductions/social insurance currently block payment until explicit liability mappings exist.
5. After approval and posted finance event, open Record Bank Payment; choose mapped bank account, payment date and reference. Verify bank transaction, payroll status, journal and GL.
6. Synthetic/demo employees require explicit opt-in and must never be paid as real employees.

### 6.13 Daily Cash Closing and Cashier Adjustment

1. Create one cash closing for a valid date, cashier and branch. Compare the POS tender snapshot by configured payment method with declared payment totals. Check for unrecorded orders and tender discrepancies.
2. Expected cash is opening cash plus cash sales; compare to counted closing cash. A difference produces Balanced, Over or Short status.
3. A non-zero difference creates a finance posting event only when cash-on-hand and cash-overage/cash-shortage mappings exist. Verify the event and posted journal; otherwise it remains a review issue.
4. Cashier Adjustment separately records expected cash, actual cash, cashier, shift and remarks. Overage/shortage postings use the same explicit mappings.
5. These modules are not substitutes for a bank statement reconciliation. Do not delete closing history to remove a discrepancy.

### 6.14 Bank reconciliation

1. Confirm bank account and linked chart account mapping. Import/record the statement transaction with date, reference, description and debit/credit.
2. Compare the bank transaction with the corresponding posted bank ledger/payment and source reference/amount/date.
3. The application tries a vendor payment reference match, then a same-amount/date/bank heuristic. **Current limitation:** it still permits the transaction to be marked reconciled if no match is found. Treat “Reconciled” without a verified matching source as an exception, not proof of reconciliation.
4. Keep statement evidence and resolve differences before closing the period.

### 6.15 Fixed asset

1. Open **Fixed Assets → New Asset** and enter name, category, vendor, branch, purchase date, purchase value, and optionally warranty expiry/assigned-to.
2. Submission creates an Asset Purchase approval. The approver should compare the asset record with the supplier invoice, proof of payment and branch.
3. Approval creates an `asset_purchase` finance event using the branch `fixedAssets` and payable mappings. Verify the event and linked posted journal before expecting an amount in the Balance Sheet.
4. Check Chart of Accounts mappings, Posting Review, Journal Entries, General Ledger and Balance Sheet. The asset register by itself is not evidence of a posted balance-sheet asset.
5. The current API also permits asset status/details updates without checking whether an asset purchase journal has posted. Avoid changing an approved/posted asset’s original value/branch in routine testing.
6. No depreciation calculation or depreciation-posting screen/API was found. Maintain depreciation outside this app only under a separately approved accounting policy until a supported workflow exists.

### 6.16 Workflow diagrams

These diagrams describe the implementation found in source; they are not proof that a live record has passed each step.

#### Manual journal

```mermaid
flowchart LR
  A[New journal: date, branch, reference, lines] --> B{Balanced and valid accounts?}
  B -- No --> H[Correct draft; no ledger posting]
  B -- Yes --> C[Save Draft]
  C --> D[Submit for approval]
  D --> E{Separate authorized approver?}
  E -- Return or reject --> H
  E -- Approve --> F[Post approved journal]
  F --> G[GL, Trial Balance, P&L or Balance Sheet]
  G --> R[If correction is needed: create reversal with reason]
```

#### POS sale

```mermaid
flowchart LR
  A[Choose branch, items, order type and tenders] --> B{Server tax and tender validation passes?}
  B -- No --> X[No order/payment saved]
  B -- Yes --> C[Save order and order_payments]
  C --> D{Served/finalized?}
  D -- No --> W[Sales posting waits for service]
  D -- Yes --> E[Create sale and VAT finance event]
  E --> F{Sales mappings complete?}
  F -- No --> R[Finance event NeedsReview]
  F -- Yes --> G[Sales journal posts]
  D -- Yes --> I[Read recipe and branch inventory]
  I --> J{Every recipe complete, mapped, costed and in stock?}
  J -- No --> K[Hold whole ingredient movement; NeedsReview]
  J -- Yes --> L[Post all ingredient movements]
  L --> M{Inventory and COGS mappings valid?}
  M -- No --> R
  M -- Yes --> N[Separate COGS and inventory journal]
```

#### Customer invoice and receipt

```mermaid
flowchart LR
  A[Create customer invoice with branch, dates and lines] --> B{Draft or issue?}
  B -- Draft --> C[Review; no issued receivable]
  B -- Issue --> D[Create invoice finance event]
  D --> E{AR, sales and VAT mappings valid?}
  E -- No --> R[NeedsReview; resolve source or mapping]
  E -- Yes --> F[Post AR, revenue and output VAT journal]
  F --> G[Record receipt against exact invoice source]
  G --> H{Enabled method, positive amount and not over balance?}
  H -- No --> X[Reject receipt]
  H -- Yes --> I[Post cash/bank debit and AR credit]
  I --> J[Update AR outstanding and verify GL]
```

#### Sales return and refund

```mermaid
flowchart LR
  A[Select original sale and returned quantity] --> B[Submit linked return for approval]
  B --> C{Original posted sale verified?}
  C -- No --> R[Finance review; no automatic credit]
  C -- Yes --> D{Full original value and supported source?}
  D -- No --> R
  D -- Yes --> E[Approve and post credit event]
  E --> F{Actual refund due?}
  F -- No --> G[Credit remains on customer account]
  F -- Yes --> H[Record separate refund with eligible tender]
  H --> I{Amount within refundable balance and reference valid?}
  I -- No --> X[Reject refund]
  I -- Yes --> J[Post payout and update refund total]
  E --> K[No cooked-ingredient stock return]
```

#### Purchase order, receipt, invoice and payment

```mermaid
flowchart LR
  A[Purchase request or LPO draft] --> B[Approval Workflow]
  B --> C{Approved?}
  C -- No --> A
  C -- Yes --> D[Receive actual goods in GRN]
  D --> E[Draft then verify]
  E --> F[Post GRN: inventory movement and GRNI journal]
  F --> G{GRN inventory and finance events posted?}
  G -- No --> R[Resolve NeedsReview; do not invoice-match yet]
  G -- Yes --> H[Enter supplier invoice]
  H --> I{Same vendor, full remaining GRN value and valid VAT?}
  I -- No --> R
  I -- Yes --> J[Clear GRNI; recognize Input VAT and AP]
  J --> K[Record supplier payment]
  K --> L{Payment covers due amount with valid account?}
  L -- No --> R
  L -- Yes --> M[Post AP reduction and cash/bank credit]
```

#### Expense and petty cash

```mermaid
flowchart LR
  A[Expense request] --> B[Linked approval request]
  B --> C{Approved?}
  C -- No --> D[Return/reject; edit only while editable]
  C -- Yes --> E[Expense event using category mapping]
  E --> F{Expense and AP mappings valid?}
  F -- No --> R[NeedsReview]
  F -- Yes --> G[Post expense debit and AP credit]
  H[Petty cash draft with line-level VAT/accounts] --> I[Submit for approval]
  I --> J{Approved and totals/mappings valid?}
  J -- No --> R
  J -- Yes --> K[Post expense and Input VAT debits; petty cash credit]
```

#### Inventory adjustment, transfer and wastage

```mermaid
flowchart LR
  A[Enter verified stock adjustment] --> B[Approval Workflow]
  B --> C{Approved and authorized to post?}
  C -- No --> D[Hold in draft/approval]
  C -- Yes --> E[Post stock movement and inventory journal]
  E --> F[Verify branch inventory, valuation and GL]
  G[Create stock transfer] --> H[Post sending and receiving legs]
  H --> I[Verify both branches and interbranch journals]
  J[Record wastage] --> K[Inventory movement]
  K --> L[Finance journal not present in reviewed path]
  L --> M[Track as accounting exception]
```

#### Payroll

```mermaid
flowchart LR
  A[Select active employee and period] --> B[Enter variable pay/deductions]
  B --> C[Review shift, leave, attendance, timesheet and fixed salary]
  C --> D{HR review confirmed?}
  D -- No --> X[Approval blocked]
  D -- Yes --> E[Approve and create payroll event]
  E --> F{Payroll expense/payable mappings valid?}
  F -- No --> R[Approval transaction rolls back]
  F -- Yes --> G[Post payroll expense and payable]
  G --> H{Deductions/social insurance zero or mapped?}
  H -- No --> R
  H -- Yes --> I[Record bank payment]
  I --> J[Post payable debit and bank credit]
```

#### Fixed asset

```mermaid
flowchart LR
  A[Register asset and source purchase details] --> B[Asset Purchase approval]
  B --> C{Approved?}
  C -- No --> D[Return/reject and correct source]
  C -- Yes --> E[Create asset_purchase finance event]
  E --> F{Fixed asset and payable mappings valid?}
  F -- No --> R[NeedsReview; asset register alone is not a balance-sheet posting]
  F -- Yes --> G[Post fixed asset debit and payable credit]
  G --> H[Verify GL and Balance Sheet]
  H --> I[Depreciation workflow not implemented]
```

#### Cash close and bank reconciliation

```mermaid
flowchart LR
  A[Cash close date, cashier, branch and tender totals] --> B[Compare tender snapshot and counted cash]
  B --> C{Cash variance?}
  C -- No --> D[Balanced closing record]
  C -- Yes --> E{Cash/overage/shortage mappings valid?}
  E -- No --> R[NeedsReview]
  E -- Yes --> F[Post variance journal]
  G[Load bank statement transaction] --> H[Compare reference, amount, date and bank]
  H --> I{Verified source match?}
  I -- Yes --> J[Mark reconciled with source evidence]
  I -- No --> K[Keep as exception; app currently permits toggle without a match]
```

## 7. Financial reports: what to compare

| Report | What the implementation reads | Verification |
|---|---|---|
| General Ledger | Posted journals and their lines; all account movements are expanded into lines | Search source voucher/reference, branch and account; reconcile line totals to journal |
| Trial Balance | Account balances and posted journal movements; PTD/YTD are date-based, with fiscal YTD starting April 1 | Check total debits equal credits and compare to GL for the same scope |
| Profit & Loss | Posted journals in selected date range and branch; year-end closing journals are excluded from ordinary activity | Check sales, VAT exclusion from revenue, COGS, expenses and branch |
| Balance Sheet | Account balances as of selected date, adjusted for later posted journal movements; adds calculated unclosed P&L equity line | Verify assets = liabilities + equity, investigate unmapped or unposted assets |
| Accounts Payable | Purchase/vendor documents, payments and credits; separate from the GL control account | Reconcile each supplier/invoice to AP control and inspect NeedsReview |
| Accounts Receivable | Legacy and back-office invoices plus receipt events; sources remain separately tagged | Reconcile invoice outstanding to receipts and AR control; review source errors |
| VAT Reports | Saved VAT amounts from invoices, POS posting snapshots and purchase/petty cash sources | Tie output/input transactions to source documents and VAT control account |
| Revenue Management | Legacy invoices, Back Office invoices and served POS orders, source-tagged | Check for duplicate source totals and unposted POS orders |
| Sales Reports / Product Mix | Operational sales/order data, not the GL itself | Use for volume/revenue analysis; reconcile financial totals to posted journals |
| Cash & Bank Ledger | Posted cash/bank journal activity | Compare to payment, receipt, closing and bank transaction source records |
| Cash Flow Statement | **Not found** | No cash-flow screen or API is implemented in the reviewed routes |

Reports do not all share the same source. A report can show an operational transaction while the related accounting event is NeedsReview. Revenue Management includes operational POS and invoice totals, including POS rows whose finance event is not Posted; it returns an unposted POS summary, but does not remove overlaps across the POS, legacy-invoice, and back-office sources. VAT Reports likewise preserve source families and expose unclassified POS events. Do not treat a non-GL report total as an accounting posting or as a proven deduplicated total.

The Balance Sheet endpoint accepts an `asOf` date but does not accept a branch filter. Profit & Loss accepts date range and branch filters. Trial Balance’s six Opening/Period/Closing columns are all-time account balances/movements; PTD and YTD are separate posted-movement measures for the chosen month, with the fiscal year starting April 1. General Ledger supports account, branch, voucher type, date and search filters; with a selected branch, shared-account opening balances are not allocated to that branch.

## 8. Approval, permissions and maker/checker

The `/api` router applies staff authentication, module-permission checks and branch-scope middleware to staff routes (health and explicitly public auth/QR routes are exceptions). UI route access is also checked, but API checks are the security boundary. Explicit `module_access` grants are evaluated as page paths; users also have branch/outlet scope. Branch filtering is not identical for every endpoint and report, so verify each screen’s branch filter and the API’s source scope rather than assuming that navigation access alone limits data.

| Role / permission | Expected use (configured grants may vary) |
|---|---|
| Super Admin | Full application access |
| Accountant / Finance permission | Finance reports, mappings, journals and finance review when granted; journal decisions require Accounts & Finance access, while posting additionally requires administrator decision capability |
| General Manager | Access depends on the role’s configured module permissions and page grants; do not assume Finance access |
| Branch Manager | Branch operations according to configured grants; do not assume Finance access |
| Cashier | POS/customer-facing activity according to configured grants; do not assume Finance access |
| Approval Workflow approver | Must have the source-specific permission and branch scope; journal and petty-cash decisions require Finance/admin capability |

Journal lines are validated before submission and posting. Approval decisions update the linked source and approval record transactionally for supported source types. Journal posting requires an Approved journal, Finance route access and administrator decision capability. Journal creator self-approval is blocked except where the approver has the explicit journal approval capability. Do not infer a user's effective role from the label alone; inspect configured grants.

The central approval types in code include Purchase Request, Purchase Order, Expense, Leave Request, Stock Adjustment, Vendor Creation, Asset Purchase, Journal Entry and Petty Cash Voucher. Not every module uses that queue: payroll uses its own approval state/HR-review confirmation.

## 9. Source tables and data relationships

The app uses PostgreSQL. Some tables are defined through Drizzle schema modules; others are provisioned by migrations or route-level schema setup. Generic source references (`source_type`, `source_id`) are used for cross-module links, so they are not all database foreign keys.

### Core finance tables

| Table | Purpose |
|---|---|
| `accounts` | Chart of accounts; includes branch/type/group/parent/status and current balance |
| `account_classifications` | Allowed account classifications |
| `journal_entries` | Header, status, JSONB journal lines and approval history |
| `finance_posting_events` | One source/event record, review status/reason and linked journal ID |
| `approvals` | Approval request and source metadata; unique source link where available |
| `company_settings` | Finance mappings, tax/company settings and other configuration |
| `bank_accounts`, `bank_transactions` | Bank register and reconciliation marker/source link |
| `cashier_adjustments`, `cash_closings` | Cash variance and daily close records |
| `petty_cash_vouchers`, `petty_cash_voucher_lines` | Voucher header and VAT/expense lines |
| `fixed_assets` | Asset register and history |

### Operational source tables

| Tables | Source workflow |
|---|---|
| `orders`, `order_payments` | POS orders and tender allocations |
| `inventory_items`, `inventory_transactions`, `recipes` | Branch stock, movements and recipe definitions |
| `purchase_requests`, `purchase_orders`, `purchase_order_lines` | Purchase request/LPO |
| `goods_receiving`, `goods_receiving_returns` | Physical receipt and operational return |
| `purchase_entries`, `vendor_payments`, `purchase_returns` | Supplier invoice, payment and financial credit |
| `back_office_invoices`, `invoice_lines`, `invoice_dispatches`, `invoice_dispatch_lines` | Customer invoice and physical dispatch |
| `invoices`, `customers` | Legacy invoice source and customer record |
| `sales_returns`, `sales_return_lines`, `sales_return_refunds` | Customer return, credit and actual refund |
| `expenses` | Expense source and approval status |
| `payroll_entries`, `employees` | Payroll draft/approval/payment source |
| `payment_methods`, `tax_settings` | Tender configuration and tax calculation inputs |

### Relationship sketch

```mermaid
erDiagram
  ACCOUNTS ||--o{ JOURNAL_LINES : receives
  JOURNAL_ENTRIES ||--o{ FINANCE_POSTING_EVENTS : linked_by_journal_id
  FINANCE_POSTING_EVENTS }o--|| SOURCE_RECORDS : source_type_and_source_id
  SOURCE_RECORDS ||--o| APPROVALS : approval_source_link
  ORDERS ||--o{ ORDER_PAYMENTS : tender
  ORDERS ||--o{ INVENTORY_TRANSACTIONS : recipe_consumption
  ORDERS ||--o{ FINANCE_POSTING_EVENTS : sale_and_cost_events
  PURCHASE_ORDERS ||--o{ PURCHASE_ORDER_LINES : contains
  GOODS_RECEIVING ||--o{ INVENTORY_TRANSACTIONS : receipt
  GOODS_RECEIVING ||--o{ FINANCE_POSTING_EVENTS : GRNI_event
  PURCHASE_ENTRIES }o--o| GOODS_RECEIVING : optional_full_value_match
  PURCHASE_ENTRIES ||--o{ VENDOR_PAYMENTS : payment_source
  BACK_OFFICE_INVOICES ||--o{ INVOICE_LINES : contains
  BACK_OFFICE_INVOICES ||--o{ INVOICE_DISPATCHES : dispatch
  INVOICE_DISPATCHES ||--o{ INVOICE_DISPATCH_LINES : items
  EXPENSES ||--o| APPROVALS : approval
  FIXED_ASSETS ||--o| APPROVALS : asset_purchase
  PETTY_CASH_VOUCHERS ||--o{ PETTY_CASH_VOUCHER_LINES : contains
  PAYROLL_ENTRIES ||--o{ FINANCE_POSTING_EVENTS : payroll_event
```

`JOURNAL_LINES` is conceptual: the actual journal lines are JSONB in `journal_entries.lines`, not a separate normalized table. The generic source links also use IDs/strings and source types; verify both fields when tracing a transaction.

## 10. API route map

Routes below are under `/api`. The shared router applies staff authentication, module-permission checks and branch-scope middleware to staff routes; health and explicitly public auth/QR routes are exceptions. Individual reports and endpoints do not all apply identical branch filters.

| Area | Key route groups |
|---|---|
| Finance setup/review | `GET/PUT /finance/account-mappings`; `GET /finance/posting-events`; eligible posting-event retry and GRN account correction |
| COA and journals | `/accounts`; `/journal-entries`; `/finance/journal-approvals`; `/journal-register`; `/general-ledger`; `/trial-balance`; `/pnl`; `/balance-sheet` |
| Finance collections | `/accounts-payable`; `/accounts-receivable`; `POST /invoice-receipts`; `/bank-accounts`; `/bank-transactions`; `/bank-reconciliation`; `/vat-reports` |
| Cash and assets | `/cash-closings`; `/cashier-adjustments`; `/petty-cash`; `/fixed-assets`; `/expenses`; `/payroll` and payroll payment routes |
| POS/inventory | `/orders`; `/inventory-items`; `/inventory/posting-events`; `/recipes`; `/stock-adjustments`; `/stock-transfers`; `/wastage` |
| Invoicing | `/invoices`; `/invoices/:id/status`; `/invoices/:id/dispatches`; `/sales-returns`; `/sales-returns/:id/refund`; `/quotations` |
| Purchasing | `/purchase-requests`; `/purchase-orders`; `/goods-receiving`; `/purchase-entries`; `/vendor-payments`; `/procurement/purchase-returns` |
| Approval | `/approvals`; `/approvals/:id/status`; `/approvals/:id/resubmit` |

For the exact request/response contract, use the route implementation and shared `@workspace/api-zod` schemas together. Do not call write routes manually against the current shared database.

## 11. Known gaps and exceptions from the read-only review

The source-level findings below were verified against current code on **2026-11-04**. They are not corrections made by this manual. Findings about specific database records are from an earlier read-only review and were not re-queried because database isolation is unverified; their live status may have changed. None of these findings authorizes a transaction edit.

| Evidence status | Item | Observed issue | Safe next step |
|---|---|---|---|
| Source-confirmed | Development DB isolation | Both environment inventories list `NEON_DATABASE_URL` and `DATABASE_URL`; neither lists `PRODUCTION_NEON_DATABASE_URL`. The resolver selects `NEON_DATABASE_URL` in Development and falls back to it in Production. Values and connection identities were not accessed; this does not prove the values are the same or different. | Keep write testing blocked until the owner verifies distinct non-secret host/database identity metadata for Development and Production. |
| Earlier snapshot; not re-queried | POS `ORD-00035` | Earlier review found the sales journal Posted, while `pos_order_cost` was NeedsReview because Hummus & Bread did not have exactly one recipe; no ingredient movement was posted. | Preserve the historical sale; re-check the event read-only before planning a separately approved correction. |
| Earlier snapshot; not re-queried | POS `ORD-00036` | Earlier audit found sales and cost events Posted; recipe cost was BHD 2.018 with seven stock movements. | Use the order reference for read-only verification; do not create a duplicate sale. |
| Earlier snapshot; not re-queried | Opening stock | Earlier review found eight posted branch opening adjustments totaling BHD 23,169.975 between Inventory and Opening Balance Equity. | Reconcile each adjustment to authorized physical-count support and its journal. |
| Earlier snapshot; not re-queried | `FA-0003` | Earlier review found BHD 25,000 posted to Hoora Cash on Hand and Accounts Payable because the `fixedAssets` mapping pointed to Cash on Hand. | Any correction requires a reviewed reversal/reclassification plan; this manual did not change it. |
| Earlier snapshot; not re-queried | `FA-0001` | Earlier review found an Approved asset record without a linked approval request, finance event or journal. | Review source invoice and approval evidence; do not assume Approved means financially posted. |
| Earlier snapshot; not re-queried | Cashier adjustment `CA-2026-001` | Earlier review found a BHD 20 shortage in NeedsReview due to missing cash variance mappings. | Re-check event state before any mapping or posting action. |
| Source-confirmed | Wastage | `POST /wastage` records a wastage row and inventory movement; this route does not create a finance event or journal. | Treat GL/P&L reflection as unsupported by this path; do not create an adjustment without authorized accounting review. |
| Source-confirmed | Expenses | Approval posting creates Dr category expense / Cr Accounts Payable regardless of the stored Cash/Bank Transfer/Cheque method. It does not settle cash/bank. Expense save and approval submission are separate transactions. | Verify the posted journal and any settlement separately; check for a saved expense lacking its linked approval before retrying. |
| Source-confirmed | Petty Cash submission | The current multi-line voucher is committed before the separate approval submission call. If approval submission fails, a saved Draft can remain although the request failed. | Check for an existing draft before retrying a failed submission; do not create duplicates. |
| Source-confirmed | Bank reconciliation | The code tries a vendor-payment reference match, then a bank/amount/date heuristic; it allows `reconciled=Yes` with no match and only links vendor payments. | Require independent statement/source evidence; treat a Yes status without a verified match as an exception. |
| Source-confirmed | Revenue Management | Totals include operational POS and invoice sources and explicitly do not infer/remove cross-source overlap; unposted POS revenue is included but separately summarized. | Reconcile to source registers and posted journals; do not treat the aggregate as deduplicated GL revenue. |
| Source-confirmed | Fixed asset edits | Status/detail endpoints update the asset register and history without checking whether the purchase journal posted or protecting posted purchase values from edits. | Restrict changes operationally; verify the linked event/journal first and preserve the original accounting trail. |
| Source-confirmed | Cash Flow / depreciation / hotel rooms | No Cash Flow Statement or depreciation posting workflow was found. The app has restaurant outlet, POS, table and invoice flows, but no hotel room/folio/night-audit workflow. | Mark unavailable; do not invent test steps or claim these functions work. |

## 12. Synthetic test plan — documentation only

### Gate before running

Do not run these tests until all are true:

- Development and Production host/database identity metadata has been independently verified as distinct without exposing credentials.
- Development startup/bootstrap/seed behavior is reviewed and safe for a disposable test database.
- A fresh backup/checkpoint exists for that Development database.
- The test user has only the branch/module permissions needed.
- All example IDs use a reserved `TEST-`/`SYN-` prefix, all sample people/suppliers/customers are fake, and no production customer/vendor/staff account is used.
- The test plan explicitly states which test records and linked events/journals will be removed or reversed after verification.

**This gate is not currently passed.** Secret names are listed in both environments, but their values and database identities were intentionally not accessed. The cases below are not to be executed against the connected database.

### Synthetic happy-path examples

| Test | Synthetic input | Expected result |
|---|---|---|
| Journal | `SYN-JV-001`, Hoora, Dr Cash 10.000 / Cr Revenue 10.000 | Draft → Pending Approval → Approved → Posted; journal appears in GL/TB/P&L |
| POS | `SYN-POS-001`, total BHD 11.000 including VAT 1.000, cash 11.000, one complete recipe with verified stock | POS order/payment saved once; sales/VAT journal posted; full recipe deduction and separate cost journal posted |
| Customer invoice | `SYN-EINV-001`, net 10.000 + VAT 1.000, customer and branch, due 11.000 | Draft does not post; issue creates AR/revenue/VAT event; 11.000 receipt clears due and posts cash/bank |
| GRN/matched invoice | `SYN-GRN-001`, 2 units × BHD 2.000, then invoice net 4.000 + VAT 0.400 | GRN increases inventory and credits GRNI; invoice clears GRNI, debits input VAT, credits AP; no duplicate stock |
| Expense | `SYN-EXP-001`, BHD 5.000, configured category | Approval linked; approved posting event uses category account and AP; stored payment method does not imply cash settlement |
| Cash closing | `SYN-CC-001`, POS tender snapshot matches declared totals and counted cash | Balanced close, no variance journal; verify snapshots and totals |
| Stock opening | `SYN-SA-001`, one test item and verified cost, isolated branch stock | Approval and post create inventory movement and balanced Inventory/Opening Equity journal |

Use the sample journal lines shown earlier only as expected shapes, not as real entries.

### Negative and control tests

| Case | Expected control |
|---|---|
| Journal lines do not balance or contain both debit and credit on one line | Reject; no posted journal or balance change |
| Journal selects inactive, group, wrong-type or other-branch account | Reject before posting |
| User lacks finance permission or branch scope | API returns unauthorized/forbidden; no source change |
| Journal creator attempts self-approval | Reject |
| Posted journal delete/edit | Reject; require reversal/correction trail |
| Same source/event is submitted twice | Unique source/event key prevents duplicate finance event/journal |
| POS payment allocations differ from total; cash tender is short; voucher has no reference | Reject checkout |
| POS sold item has missing/duplicate recipe, unmapped ingredient, insufficient stock or invalid cost | Hold the whole recipe movement; no partial deduction |
| Invoice due date precedes issue date, has no lines, or receipt exceeds balance | Reject |
| GRN uses inactive vendor, invalid branch, missing VAT setup, zero valuation or invalid receipt account | Reject or hold for review; do not post fabricated value |
| Invoice is matched to a different supplier, duplicate GRN, partial net value, or GRN with unresolved return | Reject match / NeedsReview; no second inventory receipt |
| Approved purchase order is edited; Paid label is used without payment/credits | Reject |
| Partial sales return is submitted for automatic full-credit path | NeedsReview/manual accounting; no guessed credit |
| Refund exceeds remaining approved amount or non-cash reference is blank | Reject |
| Expense category mapping missing | Event remains NeedsReview; no guessed expense account |
| Payroll deduction/social insurance lacks liability mapping | Block payment |
| Cash variance mapping missing | Source close remains visible; event NeedsReview, not a silent ledger write |
| Bank transaction has no verified match | Current implementation still allows the reconciled toggle; test should record this as a known defect, not pass reconciliation |
| Asset is approved but posting mapping is wrong/missing | Do not call it financially complete; keep in review and do not edit posted balances |

### Source-level tests found (not executed)

Relevant tests include API accounting controls, finance API, GRN/VAT, inventory posting, petty cash vouchers, purchase-order VAT, stock adjustment accounting, stock transfer accounting, journal integrity, POS payment validation, sales-report cutoffs, and UI tests for finance displays/reports, POS accounting readiness, POS recipe-stock readiness, approvals, invoices and procurement screens.

No database-backed or UI test suite was run for this manual. The workspace scripts include `pnpm test:finance-ui`, `pnpm test:grni`, and `pnpm test:restaurant-flow`; do not run the PostgreSQL-backed scripts until Development isolation is proven. Some “temporary table” tests still connect to the configured PostgreSQL pool and may create/write database objects.

## 13. Traceability matrix

For each workflow with a finance event, trace the source reference to its approval/final status, configured branch mapping, posting-event status/reason, linked journal, and journal status. Only a **Posted** journal should appear in the General Ledger. Reconcile its period movement in Trial Balance; check Profit & Loss for revenue/expense accounts and Balance Sheet for asset/liability/equity accounts using the report-specific date and branch scope in section 7. The app has no Cash Flow Statement. If a source path creates no finance event (currently wastage), stop at the operational source/inventory reports and record the accounting gap rather than expecting a ledger entry.

| Business source | Status | Approval/finalization | Finance/inventory effect | Verify in |
|---|---|---|---|---|
| POS order | Partial | Served/finalized | Tender debit; sales/service/VAT credits; separate recipe cost and inventory movement. Revenue Management may include unposted/overlapping operational sources. | E-Invoices register, Journal Entries, GL, Inventory, VAT, Sales Reports |
| Customer invoice | Implemented | Issued/Unpaid | AR/revenue/output VAT posting event when mappings and source details validate | E-Invoices, AR, Posting Review, GL, VAT |
| Invoice receipt | Implemented | Receipt recorded | Cash/bank debit, AR credit | AR, cash/bank ledger, event/journal |
| Back Office invoice | Implemented | Issued; dispatch separately | AR/revenue/VAT; inventory leaves only on dispatch | Invoice register, AR, dispatch and Inventory Ledger |
| Sales return | Partial | Approved | Source-linked credit only when source journal is verified/full value; partials need review | Sales Returns, event/journal, AR, GL |
| Refund | Implemented | Paid separately | Dr approved customer-credit account, Cr mapped payout account; limited by verified refundable amount | Refund record, event/journal, cash/bank ledger |
| Purchase request/LPO | Partial | Approval Workflow | No stock/GL effect from PO alone; Purchase Request has no separate sidebar link | Approval Workflow, PO report |
| GRN | Partial | Draft → Verified → Posted for new-flow receipts | Inventory increases; Dr receipt account / Cr GRNI; legacy GRNs are not automatically backfilled | GRN, inventory ledger, Posting Review, GL, AP |
| Vendor invoice | Partial | Posted / matched | Clear GRNI or post direct purchase; Input VAT/AP; no duplicate stock on matched invoice; ambiguous matches remain held | Vendor Invoice Register, AP, VAT, GL, inventory |
| Vendor payment | Implemented | Completed | Dr AP / Cr cash-bank using mapped method and invoice link | Supplier Activity, AP, cash/bank ledger, GL |
| Purchase credit | Partial | Confirmed | Invoice-linked credit affects supplier balance; physical stock return is separate | Purchase Return, AP/supplier report, posting event |
| Expense | Partial | Approved | Expense debit / AP credit; stored method does not settle cash/bank; approval creation is a separate transaction | Approval Workflow, Posting Review, P&L, AP, GL |
| Petty cash voucher | Partial | Approved then Posted | Expense and input VAT debits; petty cash credit; submission is separate from initial voucher save | Petty Cash, event/journal, GL, P&L, VAT |
| Stock adjustment | Implemented | Approved then posted | Stock and inventory valuation; opening equity or gain/loss account | Stock Adjustments, Inventory, Inventory Ledger, GL, Balance Sheet |
| Stock transfer | Implemented | Send/receive legs posted | Branch-specific stock/interbranch movement | Stock Transfers, both branch inventories, GL |
| Wastage | Partial | Saved in inventory workflow | Inventory movement; no finance journal in the reviewed path | Wastage, Inventory Ledger; GL/P&L accounting is not supported by this route |
| Payroll | Partial | HR-reviewed and Approved; bank payment separate | Payroll expense/payable then bank payment; deduction/social-insurance liability mappings are missing | Payroll, finance event/journal, payable, bank, GL, P&L |
| Cash closing | Partial | Closing saved; variance is separate | Only non-zero variance may create finance event/journal if mapped | Daily Cash Closing, Posting Review, GL, cash ledger |
| Cashier adjustment | Partial | Adjustment saved | Variance event/journal if mappings exist | Cashier Adjustments, Posting Review, GL |
| Fixed asset | Partial | Approval Workflow | Asset-purchase finance event/journal if mapped; no depreciation posting | Fixed Assets, Approvals, Posting Review, GL, Balance Sheet |
| Bank statement item | Partial | Match/reconcile | Reconciliation marker; not a new journal; unmatched item can still be marked Yes | Bank Reconciliation and cash/bank ledger |
| Cash Flow Statement | Missing | Not available | No report route/calculation found | Not available |
| Depreciation | Missing | Not available | Asset register fields/status do not calculate or post depreciation | Not available |
| Hotel room/folio revenue | Missing / out of scope | Not available | No hotel room, folio or night-audit accounting source found | Not available |

## 14. Period-close readiness checklist

### Before entering transactions

- [ ] Confirm Development/Production target and branch scope; do not test write while isolation is unverified.
- [ ] Confirm active outlet list and user permissions.
- [ ] Confirm chart accounts are active leaf accounts with the correct account type and branch.
- [ ] Verify branch mapping for cash, payment methods, AR/AP, output/input VAT, revenue, COGS, inventory, GRNI, expenses, payroll and fixed assets.
- [ ] Confirm VAT registration/rate in Tax & VAT Settings.
- [ ] Confirm payment methods and linked account mappings are enabled.
- [ ] Confirm recipes, ingredient-to-stock links, units, actual stock and unit costs before relying on POS cost posting.
- [ ] Confirm opening balances and source dates rather than assuming a blank report means a missing account.

### For each source transaction

- [ ] Record the source document number, branch, date, vendor/customer and amount.
- [ ] Verify approval is linked to the source where required.
- [ ] Verify source status is final and finance event is Posted.
- [ ] Open the linked journal and confirm account, branch, VAT, debit/credit, amount and reference.
- [ ] Verify the same reference in GL, relevant subledger, and operational report.
- [ ] Review NeedsReview reasons and never duplicate the original source to clear them.
- [ ] Keep evidence for payments, returns, dispatches, and bank matches.

### At period end

- [ ] Reconcile Journal Register to GL and Trial Balance.
- [ ] Reconcile AR and AP subledgers to their GL control accounts.
- [ ] Reconcile VAT report source amounts to VAT control accounts and filed return.
- [ ] Reconcile cash closings, payment-method totals, bank transactions and cash/bank ledger.
- [ ] Verify inventory quantities and valuation to posted inventory/COGS journals.
- [ ] Review all posting events in NeedsReview and all unmatched bank transactions.
- [ ] Review fixed-asset register against posted asset journals; do not post depreciation in this app.
- [ ] Confirm P&L period and Balance Sheet as-of date and branch scope.
- [ ] Maintain a separate action list for Cash Flow and wastage accounting gaps.

## 15. Scope and work log

- Completed a read-only source/configuration review and wrote this manual.
- No code, workflow, business rule, approval, journal, inventory quantity, production database row, or test transaction was changed.
- No dummy transaction was created.
- No database-backed tests were run because Development isolation is not proven. Secret-name presence was checked, but connection-string values and database identities were not accessed.
- All synthetic examples are documentation-only.
- Before actual end-to-end testing, complete and verify the database-isolation task; then re-run the test plan against a disposable Development database and record the test build/commit, seeded fixture IDs, outcomes, and cleanup/reversal evidence separately.
