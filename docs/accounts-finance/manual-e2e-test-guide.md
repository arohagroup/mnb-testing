# Accounts & Finance — Manual E2E Test Guide

## Safety first: prepare without changing records

1. Open the **Development preview** and verify you are signed into the intended test account. A `.replit.dev` URL identifies the preview host, **not** the database target.
2. Ask the workspace owner/administrator to verify the active API process's non-secret environment metadata before entering data. The code selects `PRODUCTION_NEON_DATABASE_URL` when `NODE_ENV=production`; otherwise it selects `NEON_DATABASE_URL` or `DATABASE_URL`. Do not copy, display, or share a connection string. This review did not verify which database the running preview currently targets.
3. If the database cannot be confirmed as isolated from production, stop before creating, approving, posting, paying, reversing or reconciling anything. Continue only with read-only page checks.
4. Once isolation is confirmed, choose one test branch available to your signed-in user. Do not use Head Office or a real branch account for a test unless the owner explicitly approves it.
5. Read existing account mappings in **Accounts & Finance → Chart of Accounts** without changing them. Note missing/inactive mappings and the branch selector currently in use. Do not change business mappings to force a test to pass.
6. Record baseline date, branch, Trial Balance, P&L, Balance Sheet, inventory quantities/values, AP, AR and cash/bank balances. Export/screenshot where the page allows it.
7. Use unique identifiers such as `TEST-AF-YYYYMMDD-01` in notes/reference fields. Use a dedicated test vendor/item/customer where the UI allows it. Never put real personal/payment data in test records.
8. Record the generated source number, status, posting-event status and journal number. Find the journal in **Journal Register**, then the account lines in **General Ledger**.
9. Do not delete a posted journal or alter a posted source to clean up. Use only supported cancellation before posting or a properly approved reversal/correction. Reversals remain in history and affect reports.

**Environment gate:** because the active database target has not been verified here, all write tests below start as **Blocked** until steps 1–3 are satisfied. No test transactions were created during this investigation.

## Basic accounting checks

- Assets and expenses normally increase with a debit.
- Liabilities, equity and revenue normally increase with a credit.
- An entry must have equal debit and credit totals.
- `Net Sales = posted revenue after the implemented returns/discounts/adjustments`.
- `Gross Profit = Net Sales − posted COGS`.
- `Net Profit = recognized income − recognized expenses`, including posted COGS, payroll and operating/other expenses included by the P&L.
- Do not count output VAT as revenue or recoverable input VAT as expense when the selected mapping treats them as VAT control accounts.
- **Illustrative test amounts only:** use `N` for the actual net receipt/invoice amount and `V` for VAT calculated from the saved configuration. Do not assume a VAT rate. BHD calculations should reconcile to three decimals.

## Individual module checks

### 1. Chart of Accounts and mappings

**Read-only check:** open **Accounts & Finance → Chart of Accounts**; use **Search accounts…** and the summary cards. Select an account name to inspect related GRNs if the link is present. Record its code, type, classification, branch, status and whether it is a Group or Posting account. Confirm the page shows no opening-balance entry field.

**Write test, only after the environment gate:** click **Add Account**. Enter a unique test code and name; select Type, a matching Classification, Posting / Leaf account, Active status, optional valid Parent Account, and test Branch. Click **Create Account**. Refresh and confirm the account persists with zero balance and no journal. Do not use a production account.

Negative checks in isolated development: duplicate code, missing name/code/classification, incompatible parent, invalid branch, inactive/group account in a mapping. Verify the UI/API rejects or leaves the transaction in review rather than posting.

In the mapping panel, select the correct base or test-branch context. Use the existing account dropdowns for the posting roles described in the Functional Understanding document, then **Save mappings** only with explicit test accounts. Refresh and confirm persistence. If any stored mapping or account is invalid, stop; do not replace a live mapping.

### 2. Manual journal and approval

Go to **Accounts & Finance → Journal Entries → New Entry**. Enter Date, Branch, Voucher Type, Reference No and Description. In **Journal Lines**, add at least two lines and select active, postable, branch-compatible accounts; enter line description/branch and Debit/Credit. Use **Save Draft** to check draft storage, or **Submit for Approval** to test the workflow.

In **Administration → Approval Workflow** or the journal approval actions, use a different authorized user to **Approve**, **Return** or **Reject**. Approval is not posting. Return to the journal and use the available post/status action only after approval. Confirm the journal is Posted in **Journal Register**, then compare its exact lines and running balances in **General Ledger**, month movement in **Trial Balance**, and the appropriate **Profit & Loss** or **Balance Sheet** section.

Negative checks: unbalanced totals, zero/negative/excess-precision amount, group/inactive/wrong-branch account, unauthorized approver, repeated approval/posting, edit/delete after Posted. A correction should be a separately approved reversal with a required reason, not an edit.

### 3. Journal Register, General Ledger and reports

- **Journal Register:** search a known source/reference and filter by status/type. Confirm source status is not mistaken for journal status.
- **General Ledger:** enter From date and To date; filter by voucher type, account and branch; search the reference/description. Clear filters and verify the selected line’s running balance.
- **Trial Balance:** select the test month, search for impacted accounts, expand groups and compare opening + period movement to closing. Use **Open general ledger** for an account when available. Confirm total debits equal credits, then check the accounts are appropriate.
- **Profit & Loss:** select the same date range and branch. Confirm only Posted activity is included. Compare Revenue, COGS, operating and other expense accounts individually with General Ledger.
- **Balance Sheet:** select the same as-of date. Compare asset, liability and equity balances to the Trial Balance at the same cutoff. It is consolidated; do not treat it as branch-only.

Report-only tests do not require test writes. A Balanced indicator is not sufficient: verify source, branch, account, amount and cutoff too.

### 4. Purchase → GRN → invoice → payment

Use **Purchase → Purchase Order - LPO → New PO**. Choose Vendor, Expected Delivery, Notes, VAT Rate (estimate), then Order Lines (Item, Qty, Unit, Unit Price); click **Create PO**. Submit/approve using the actual status/Approval Workflow controls shown. Confirm no inventory or journal was created by the PO.

Open **Purchase → Local Purchase - Goods Receiving → New GRN**. Select PO Reference, confirm Vendor, select Branch, select the receipt **Account**, enter Receiving Date, the VAT estimate, Remarks and received Item/quantity/unit/unit cost; add or remove lines as needed. Save as Draft, then verify and post using the visible status actions. Check inventory transaction and stock quantity, finance posting event, Journal Register, General Ledger and Trial Balance.

Expected posted GRN for net received value `N`: **Dr selected receipt account N / Cr GRNI N**. The VAT estimate is not a VAT posting. If item resolution or valuation is ambiguous, stop and inspect NeedsReview.

In **Purchase → Vendor Invoice Register**, create a supplier invoice and link the posted GRN where the form supports it. Use the actual supplier invoice's net amount and VAT calculated from the saved configuration. Finalize it to Received. For a valid full GRN match, expect **Dr GRNI N; Dr Input VAT V; Cr AP N+V**. Verify inventory did not increase again. For a direct purchase invoice, verify the debit matches its configured purchase/category treatment instead.

Open **Purchase → Payment → Record Payment**. Select Vendor, Amount, Payment Method, Payment Date, Status, Reference and finalized Supplier Invoice. For non-cash completion, choose Paying Bank Account and reference. Complete the payment. Expect **Dr the original invoice's AP account P / Cr mapped cash or bank P**. Verify remaining invoice balance, AP reconciliation, cash/bank ledger and GL.

### 5. POS sale, payments and COGS

Before writing, confirm a menu item has exactly one recipe, each ingredient resolves to a branch inventory item, unit conversion is supported and inventory unit cost is present. Open **Restaurant Operations → POS Terminal**; search/select a menu item and quantity, enter customer/order information as appropriate, select tender(s), enter reference for methods that require it, and complete/serve the order using the UI's visible action.

The order's saved snapshot controls accounting. Expected sales entry: debit tender account(s) for the recorded total; credit net sales and separately mapped service-charge revenue if present; credit output VAT for saved VAT. Verify the tender split equals the saved order total.

Then verify the separate recipe-consumption event: **Dr COGS C / Cr inventory C**, where `C` is the verified recipe quantity × stored ingredient unit costs, rounded to BHD three decimals. Check POS order, itemized inventory transactions, finance event, Journal Register, GL, Trial Balance and P&L.

Negative cases in isolated development: incomplete recipe, duplicate recipe match, missing/ambiguous inventory item, missing cost, insufficient stock, mismatched tender total, disabled method, missing voucher/reference, duplicate serve/retry. Expected behavior is rejection or review; do not assume revenue and COGS always post together.

### 6. Sales invoices and receipts

Open **Restaurant Operations → Invoicing → E-Invoices** or **Back Office Invoice**. Use the visible invoice creation form, save the invoice, and perform any required issue/approval action. Record invoice number, branch, date, net, VAT and total.

Expected issued invoice: **Dr AR total / Cr revenue net / Cr output VAT**. In **Accounts & Finance → Accounts Receivable**, locate it and note the outstanding balance. Use **Receipt**, enter Date, Amount, Payment method and optional Reference, then **Record Receipt**. Test partial then remaining payment only if source balance supports it. Each receipt should debit its mapped payment account and credit AR; an amount above the remaining source balance should fail. Check source balance, finance event, GL, Trial Balance, Balance Sheet and VAT report.

Legacy invoices and back-office invoices are separate sources; reconcile each independently. Do not assume a source receipt is posted until the finance event is Posted.

### 7. Sales returns and refunds

Open **Restaurant Operations → Invoicing → Sales Returns** and click the visible new-return action. Enter Invoice / POS receipt reference, Customer, Branch, Return Reason, Date, Notes and Return Items (item, quantity, unit price). Save as Pending; use the approval status control only in isolated data and with an authorized user.

The automatic finance credit requires a matching posted original and full-value return. A partial or differently valued return should land in review. For POS, the return credits customer balance first; use **Record Refund** separately to select payment method and enter date, amount and reference. Confirm payment account clears the credit. Current return logic does not restock ingredients. Check the original journal, return event, refund journal, AR/cash, GL and P&L.

### 8. Expenses and petty cash

**Expenses:** in **Accounts & Finance → Expenses**, click the visible Add Expense action and enter Category, Branch, Description, Supplier, Amount (BHD), Date, Payment Method and Reference No; save and approve in the Approval Workflow. Current expected journal is **Dr mapped expense / Cr AP**, regardless of the saved Payment Method. There is no expense settlement route in the reviewed page/API. Therefore a Cash/Bank-labelled expense cannot pass a cash/bank accounting expectation in the current implementation; record this as a fail/known gap, not as a successful payment.

**Petty cash:** use the current multi-line voucher form, not the older single-line form. Enter Voucher Date, Petty Cash Account, Reference, Branch / Outlet, Currency BHD and Voucher Description. Add line date, expense account, description, reference, outlet/cost centre, VAT code and amount. Click **Save Draft** or **Submit for Approval**. After approval, Finance uses the post action. Expected: debit each saved expense line; debit Input VAT when present; credit the petty-cash asset for gross total. Confirm approval record, posting event, journal and balance. The refill form is separate: branch, transfer date, petty cash account, source cash/bank account, amount, completed transfer reference and description.

### 9. Stock adjustments, transfers and wastage

- **Stock Adjustments:** Inventory & Warehouse → Stock Adjustments → **New Adjustment**. Select Branch, Adjustment Type, Date, Reason and line items. Save/submit and use approval/post status controls as shown. Confirm item quantity/value, event, journal, GL and report. Opening Stock uses opening-balance equity; increase/decrease use configured adjustment accounts.
- **Stock Transfers:** Inventory & Warehouse → Stock Transfers → create with From Location, To Location, Date, Notes and item lines. Confirm Draft changes nothing. Dispatch to **In Transit** and verify sending-branch stock plus Dr interbranch receivable / Cr sending inventory. Receive and verify destination stock plus Dr destination inventory / Cr interbranch payable. Compare both branch ledgers and the consolidated total.
- **Wastage:** Inventory & Warehouse → Wastage; enter Branch, Item, Qty, Unit, Unit Cost, Reason, Approved By and Date. The current route records inventory movement but no finance journal. This test cannot pass accounting reconciliation until the gap is addressed; do not expect P&L to include the wastage expense.

### 10. Payroll and fixed assets

**Payroll:** Human Resources → Payroll. Select payroll period; use Generate monthly payroll drafts for an authorized branch/employee selection; verify basic salary, allowances, overtime, deductions and social insurance. Resolve HR review checks before approval. For zero deductions/social insurance and valid mappings, approve and verify **Dr payroll expense / Cr payroll payable**. Record payment with mapped bank account, date and reference; verify **Dr payroll payable / Cr bank**. Cases with deductions/social insurance are blocked until explicit liability treatment/mappings are approved.

**Fixed Assets:** Accounts & Finance → Fixed Assets → **Add Asset**. Enter Asset Name, Category, Branch, Vendor, Purchase Value (BHD), Purchase Date, optional Warranty Expiry and Assigned To; click **Submit Asset Purchase**. Approve and check **Dr fixed asset / Cr AP**. Status actions include maintenance and disposed with Reason / Note, but the current code does not create depreciation/disposal journals. Do not consider a status change a completed disposal accounting test.

### 11. Cash, bank, revenue and VAT

- **Cashier Adjustments:** open **New Adjustment**; enter Branch, Cashier, Date, Shift, Expected Cash, Actual Cash, Approved By and Remarks. Verify difference sign and mapped over/short journal; compare cash and P&L.
- **Daily Cash Closing:** open **New Closing**; enter Date, Shift, Branch, Cashier, Opening Cash, per-method POS/declared totals, Closing Cash and Notes; **Save Closing**. Verify status/difference and any variance posting. Do not expect a second sales journal.
- **Cash & Bank Ledger:** filter/search posted cash and bank accounts; compare each row with journal source. It is not a raw statement register.
- **Bank Reconciliation:** compare imported statement/internal rows, use reconciliation status action, verify whether the status changes and that no journal is created by matching.
- **Revenue Management:** find the test POS source and its finance posting status. Compare its operational/source totals with P&L, not as a demand that all totals must equal.
- **VAT Reports:** select/inspect source rows and compare their period/branch amounts with VAT control account activity in GL. Explain differences by source status, date, review state or legacy source. VAT report alone does not prove ledger posting.

## Cross-module expected calculations

| Scenario | Illustrative journal expectation | Other checks |
|---|---|---|
| GRN `N`, invoice VAT `V` | GRN: Dr receipt account `N`, Cr GRNI `N`. Invoice: Dr GRNI `N`, Dr Input VAT `V`, Cr AP `N+V`. Payment `P`: Dr AP `P`, Cr cash/bank `P`. | One inventory increase at GRN only. Remaining AP is invoice total minus completed payment/confirmed credit. |
| POS net sales `S`, VAT `T`, recipe cost `C` | Sales: Dr tender(s) `S+T`, Cr revenue/service-charge split totaling `S`, Cr output VAT `T`. Cost: Dr COGS `C`, Cr inventory `C`. | Gross profit changes by `S−C`; VAT is not sales revenue; inventory falls by `C`. |
| Customer invoice total `I`, receipt `R` | Issue: Dr AR `I`, Cr net revenue and output VAT totaling `I`. Receipt: Dr payment `R`, Cr AR `R`. | AR outstanding `I−R`; receipt does not change revenue a second time. |
| Payroll gross `G` (only zero deductions/social case) | Approval: Dr payroll expense `G`, Cr payroll payable `G`. Payment `G`: Dr payable, Cr bank. | P&L decreases by `G` once; paying clears liability and bank, not payroll expense again. |
| Stock transfer value `X` | Dispatch: Dr due-from `X`, Cr source inventory `X`. Receipt: Dr destination inventory `X`, Cr due-to `X`, adjusted for approved rounding difference. | Consolidated inventory remains, branch balances move; no consolidated profit from a balanced transfer. |

After each scenario, compare **Source record → Posting review → Journal Register → General Ledger → AP/AR or inventory → Trial Balance → P&L/Balance Sheet**. Record source reference, status, branch, date, event status, journal number, account lines and actual/expected amounts.

## Pass / fail rules

**Pass** only if the source record has the expected status, exactly one expected event/journal exists (or the documented workflow has none), debit equals credit, correct branch/accounts/cutoff are used, inventory/cash/AP/AR/VAT effects match the source, and relevant reports agree.

**Fail** for wrong account/branch/amount, duplicate posting, source-ledger mismatch, missing expected stock movement, unexpected movement, or a report including unposted/incorrectly dated activity. **Blocked** when safe isolation, permissions, mappings, approved HR decision or missing implementation prevents the test. **Needs Investigation** when evidence conflicts or the source is legacy/unmapped.

