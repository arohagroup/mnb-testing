# Chart of Accounts and Finance Posting Audit

**Audit date:** 31 October 2026  
**Scope:** Read-only review of the production-designated Neon database, current application code, finance mappings, and relevant tests.  
**Data protection:** This report omits account codes, account names, account IDs, individual balances, and journal details. Example amounts are illustrative only.

## 1. Executive summary

The Chart of Accounts (COA) is the account master: it defines *where* recognized financial activity is classified. It does not create sales, purchases, payroll, or other activity by itself. A module’s finance mapping connects a source event to one or more COA accounts. When the event is complete, its mapping is valid, and its debits and credits balance, the system creates and posts a journal. The General Ledger and financial statements then read that posted journal activity.

The account page currently combines three things:

1. The account list and account hierarchy.
2. Finance-account mappings used by automated postings.
3. Posting-review events that could not yet be posted.

No records were deleted or changed for this audit. The earlier production cleanup is still **not done**. Current mapping references extend beyond the eight official outlet names, so removing accounts just by branch label could break future posting and make historical ledger lines harder to interpret.

## 2. What users see and where

- The page is **Accounts & Finance → Chart of Accounts**, route `/finance/chart-of-accounts`.
- The page shows summary cards, an account search box, type and status filters, the account table, a mapping editor, and a posting-review list.
- The table displays code, name, type, classification, parent, branch, current balance, status, and actions.
- Clicking an account name opens the goods-receipt-note (GRN) detail dialog; it does not itself post a journal.
- There is no server-side COA pagination in the current `/accounts` endpoint. It returns the full account list; the page filters and sorts it in the browser.

The live authenticated rendering was not re-opened because the application workflows were stopped. These UI findings are from the current route and component code, not a new browser screenshot.

## 3. Account types and classifications

The application supports eight account types:

| Account type | Available classifications |
|---|---|
| Assets | Fixed Assets, Current Assets, Other Assets |
| Liabilities | Current Liabilities, Long Term Liabilities, Non Current Liabilities, Investments |
| Equity | Equity / Capital |
| Revenue | Income, Other Income |
| Cost of Goods Sold | Cost of Sales |
| Expenses | Cost of Sales, Expenses |
| Other Income | Other Income |
| Other Expenses | Expenses |

Classification is a subtype for reporting and review. It is not a separate posting account. Account type drives normal-balance calculations: assets, cost of goods sold, expenses, and other expenses normally increase with debits; liabilities, equity, revenue, and other income normally increase with credits.

The live database has 15 permitted type/classification pairs. The current API returns the classification choices from a code constant; the database table separately enforces the allowed pairs.

## 4. Account fields and hierarchy

The account model includes:

- ID and account code
- Name, type, and optional classification
- Optional parent account and group/posting flag
- Branch label and Active/Inactive status
- Creator and creation date
- Current balance and last-updated timestamp

The app treats accounts with children as group accounts as well as accounts explicitly marked as groups. Group accounts are for organizing the chart and cannot receive journal lines; posting is to active leaf accounts.

There is no separate opening-balance column in the account model. The account balance is maintained as the current normal-side balance by posting. Opening figures for ledger views are derived from that current balance and posted movements.

## 5. Create, edit, and deactivate lifecycle

### Create

The UI requires a code, name, and classification. The server additionally validates type, branch, status, parent, and group/posting role. New accounts are created with a zero balance; creating an account does not generate a journal.

### Edit

The API loads the chart under a transaction and locks account rows while validating and saving. It prevents circular parent chains, incompatible parents, and changes that would make child accounts inconsistent.

If an account has journal history or a nonzero balance, changing its type, branch, parent, or posting/group role is blocked for manual review. The current code still allows other master-data edits, such as name or code, which can affect how old journal lines are labelled in later views.

### Deactivate

The UI’s delete action is a **deactivation**, not a hard delete. The account row and history remain; inactive accounts are rejected for new journal posting. The page prevents deactivating an account that has children.

The current deactivation path does not first check whether the account is referenced by finance mappings. Deactivating a mapped account can therefore make the saved mappings fail validation and block future automated postings until the mapping is repaired.

## 6. How finance mappings work

Finance mappings are stored in `company_settings` as the `finance_account_mappings` JSON setting. They store account IDs, not copied account names or codes. Base mappings apply generally; a branch override can replace selected fields for a particular branch. Nested bank, payment-method, expense-category, and purchase-category maps merge with the base map.

The account picker is limited to active leaf accounts of the expected accounting type. For a branch override, it offers that branch’s accounts and explicitly shared `All Branches` accounts. The server validates mappings when they are read and saved; an invalid saved mapping causes a review response instead of being silently accepted.

### Mapping areas in the application

- Sales revenue, service-charge revenue, and VAT control
- Cash, petty cash, payment methods, and bank accounts
- Accounts receivable and accounts payable
- Expense-category and purchase-category accounts
- Payroll expense and payroll payable
- Fixed assets and GRNI clearing
- Inventory asset, cost of sales, stock adjustment gain/loss
- Opening-balance equity and interbranch receivable/payable
- Cash overage and cash shortage

### Production-designated mapping snapshot

The saved configuration has 18 branch-override labels and 223 account-reference assignments pointing to 200 distinct account rows. Of those distinct rows, 134 are on the eight official branch labels or three possible legacy aliases; 66 are on other labels. The labels may represent old outlets or non-restaurant locations and need a business decision before any cleanup.

Some roles are branch-overridden rather than defined in the base map. For example, payroll expense/payable are present in eight overrides, while inventory asset and stock-adjustment roles appear in 18. The current saved configuration has no `fixedAssets`, `cashOverage`, or `cashShortage` mapping in the base map or branch overrides. New events that require those roles cannot complete the corresponding automated posting until Finance configures them.

## 7. Journal creation, approval, and posting

There are two paths:

### Manual journal

The manual process is Draft → Pending Approval → Approved → Posted. Approval and posting are separate steps. Posting revalidates every line, updates the account balances, and changes the journal status inside the posting transaction. Repeating a post for an already-posted journal does not apply the account movement twice.

### Automated source event

For supported source events, the application captures a source snapshot and resolves the current branch mapping. If the required information and mappings are valid, it creates a balanced journal, posts it, updates account balances, and marks the finance-posting event Posted in one transaction. An event with missing facts, missing mappings, an invalid account, or a branch mismatch is retained as `NeedsReview`; the app does not guess an account or accounting treatment.

The posting-event table is unique by source type, source ID, and event type, which supports idempotency. A retry is allowed only for event types whose saved source snapshot can be safely rebuilt.

## 8. Double-entry rules

The journal validator requires:

- At least two lines.
- A real account on each line.
- An active posting/leaf account, not a group or inactive account.
- Exactly one positive debit or credit on each line.
- Non-negative amounts with no more than three decimal places.
- Nonzero debit and credit totals that balance to the BHD fils precision.
- Accounts assigned to the journal’s branch, or explicitly shared as `All Branches`.

Posting uses normal-side balance semantics: debit-normal accounts add debit minus credit; credit-normal accounts add credit minus debit. This is why a valid revenue balance is normally credit-sided even though the COA page may present the account’s current balance as a signed figure.

## 9. Module-to-COA posting map

| Source module/event | Typical COA effect when complete and posted |
|---|---|
| POS order served | Debit the mapped tender account(s); credit sales revenue; separately credit service-charge revenue and output VAT when applicable. |
| POS ingredient consumption | Debit cost of sales; credit inventory asset, when the cost valuation is verified and the two mappings are available. |
| Sales invoice issued | Debit accounts receivable; credit sales revenue and output VAT as applicable. |
| Invoice receipt | Debit the mapped cash/bank/tender account; credit accounts receivable. |
| Supplier invoice | Debit the selected purchase/expense account and input VAT when applicable; credit accounts payable. A matched GRNI invoice clears the GRNI balance rather than recording stock a second time. |
| Goods receipt in the GRNI flow | Debit the selected receipt/inventory asset account; credit GRNI. The receipt must be posted and have the required valuation and mapping. |
| Approved expense | Debit the mapped expense category; credit accounts payable. Petty-cash payment uses the recorded expense lines and credits petty cash instead. |
| Approved payroll | For the supported simple payroll path, debit payroll expense and credit payroll payable. A completed payment debits payroll payable and credits the mapped bank account. Incomplete or more complex payroll values may require review. |
| Approved fixed-asset purchase | Debit fixed assets; credit accounts payable. The production mapping currently has no fixed-assets account selected. |
| Cash closing variance | A shortage or overage uses cash-on-hand and the matching shortage/overage account. Those mapping roles are currently absent in the saved production configuration. |
| Stock transfer | Debit/credit branch-specific inventory and due-to/due-from accounts according to the sending and receiving legs. |
| Manual opening or adjustment entry | Uses the selected accounts and the same journal approval/posting rules; it does not infer an opening account from a name or balance. |

These are accounting examples of implemented mappings, not a claim that every source record currently has a journal. Source records in Draft, incomplete records, legacy records outside the supported automation, or `NeedsReview` events do not automatically become posted ledger activity.

## 10. Practical client-demo examples

**Illustrative POS sale:** If a BHD 10.000 sale has BHD 1.000 output VAT and is paid in cash, the entry is:

- Debit mapped cash: BHD 11.000
- Credit sales revenue: BHD 10.000
- Credit VAT control: BHD 1.000

If the ingredients cost BHD 3.000 and verified inventory-cost posting is enabled:

- Debit cost of sales: BHD 3.000
- Credit inventory asset: BHD 3.000

The first entry records the sale and its VAT; the second records the consumed stock cost. The figures above are hypothetical and are not taken from the production database.

**Illustrative payroll:** When an eligible payroll is approved, the salary expense is recognized against payroll payable. When paid, payroll payable is reduced against the mapped bank account. Therefore salary affects net profit when the payroll expense journal is actually posted—not simply because an employee or payroll draft exists.

## 11. Database and API structure

### Main tables

- `accounts`: COA master records and current balances.
- `account_classifications`: allowed account-type/classification pairs.
- `journal_entries`: journal headers and JSONB line arrays.
- `finance_posting_events`: source-to-journal status, reason, snapshot, and idempotency key.
- `company_settings`: finance-account mapping JSON.
- Related source tables retain the underlying order, invoice, receipt, expense, payroll, or inventory records.

The journal-line account reference is embedded in JSONB, not a database foreign key. The account mapping IDs are also stored in JSON and validated by application code. The classification pair has a database foreign key. The account parent and branch are validated by application logic rather than a database foreign key.

### Main API routes

- `GET /accounts`, `POST /accounts`, `PUT /accounts/:id`
- `PATCH /accounts/:id/status`, `DELETE /accounts/:id` (the latter deactivates)
- `GET /finance/account-classifications`
- `GET /finance/account-mappings`, `PUT /finance/account-mappings`
- `GET /finance/posting-events`, `POST /finance/posting-events/:id/retry`
- Journal, General Ledger, Trial Balance, Profit & Loss, and Balance Sheet routes under the finance router

## 12. Access control and branch scope

Finance API routes are mounted behind staff authentication, module-permission checks, and branch-scope middleware. The `/accounts` endpoints are classified as Finance. Super Admin access is global; other staff need the applicable Finance permission or module path access.

Branch scope is checked against the staff member’s assigned outlets. The response middleware filters records with branch/location fields; mutation requests with an out-of-scope branch are rejected. Journal posting separately checks account and journal branch compatibility.

Journal decisions and posting have finer controls than general page access: Finance access can authorize journal approval decisions, while the posting action is restricted to the designated administrator permission. This keeps access to the module distinct from the ability to finalize a journal.

## 13. Search, filtering, and account detail

The COA page offers:

- Text search by account code or name.
- Type filter and Active/Inactive filter.
- Summary cards for total, active, assets, liabilities, revenue, and expenses.
- Client-side code sorting and hierarchy indentation.
- A GRN dialog that looks up receipts assigned to the account or included in a posted GRN journal.

The page does not currently offer COA pagination or a branch filter. The API returns all accounts ordered by code, then applies branch filtering for limited staff through the shared middleware.

## 14. Financial-report effects

- **Chart of Accounts:** shows the current master details and current account balance; it is not a transaction report.
- **General Ledger:** expands only Posted journals into account lines. It resolves each line’s account code/name from the current account master and shows debit, credit, and running balance.
- **Trial Balance:** summarizes account balances and posted movements using the normal-side rules. A balanced trial balance alone does not prove that every source transaction has a finance posting.
- **Profit & Loss:** groups posted account movements by revenue, cost of goods sold, expense, and other-income/expense types. Payroll expense appears here only when its journal is posted.
- **Balance Sheet:** presents assets, liabilities, and equity as of the chosen date, and includes the unclosed Profit & Loss balance in equity.
- **Executive and revenue reporting:** dated accounting revenue uses posted journal movements; operational order counts can come from POS source records and are a separate measure.

Changing the master account’s current name or code can change how historical JSON journal lines are labelled in later reports, because the journal lines hold the account ID rather than a frozen copy of the name/code.

## 15. VAT and tax scope

The implementation uses Bahrain VAT terminology and mappings: output VAT control is a liability; input VAT control is an asset. POS sales credit output VAT; qualifying supplier purchases debit input VAT. Source records must provide the values needed for posting.

The code does not identify itself as a GST engine, and this audit does not certify tax rates, filing treatment, or statutory compliance. Tax setup and account treatment should be confirmed with the organization’s Bahrain tax/accounting adviser.

## 16. Production-designated data snapshot

Aggregate read-only queries on 31 October 2026 found:

- 218 account rows: 217 Active and 1 Inactive.
- By type: Assets 82; Liabilities 34; Equity 12; Revenue 25; Cost of Goods Sold 12; Expenses 16; Other Income 19; Other Expenses 18.
- 15 accounts have a blank classification and will display “Needs classification review.”
- No account has a parent in this snapshot; all 218 are currently top-level posting accounts. No current group hierarchy is represented in these records.
- 119 accounts use the exact eight official outlet labels; 15 more use three possible legacy aliases; 84 use other labels.
- Account codes are currently non-duplicated, but the live database does not have the unique code index declared by the application schema.

These are production-designated aggregate counts only. No account-specific balances or account identifiers are included.

## 17. Risks relevant to the requested cleanup

The earlier request to retain only COA accounts for the eight named restaurants could affect saved finance mappings:

1. 66 distinct accounts outside the eight official labels and three possible aliases are still referenced by the saved mappings.
2. Removing or deactivating one of those accounts without replacing every affected mapping can make mapping validation fail or send new events to `NeedsReview`.
3. Journal lines hold account IDs in JSONB; a hard delete would not be blocked by a journal-line foreign key. The application’s normal delete route deactivates instead, but direct database deletion would be riskier.
4. The live database schema differs from the Drizzle declaration: the live `accounts` table lacks `created_at`, its `updated_at` is without time zone, and `branch`, `status`, `created_by`, and `balance` are nullable in the database even though the app schema declares them non-null. No current account rows have nulls in those fields.
5. Account code uniqueness exists in the declared app schema and is checked in the API, but no unique code index exists in the live database. There are no duplicate codes now; concurrent requests could still bypass an application-only duplicate check.
6. Fifteen accounts have no classification. A broad cleanup or bulk update must not infer their accounting classification from their name or balance.
7. The saved production mappings do not currently include fixed-asset, cash-overage, or cash-shortage mappings, so those posting paths need Finance review/configuration regardless of cleanup.

## 18. Recommendations before any cleanup

1. Keep the database unchanged until the branch mapping references are reviewed.
2. Prepare an account dependency list that includes mapped roles, account branch, journal use, current status, and whether the account is an alias. Do not include balances in a client-facing report.
3. Confirm which of the three legacy branch labels should be normalized to one of the eight official branches. Preserve actual branch and journal history; do not relabel based on a guess.
4. For any mapping account that will not remain, identify and validate its replacement first, then save and test the mapping before deactivation.
5. Have Finance classify the 15 unclassified accounts rather than inferring categories.
6. Reconcile the live schema with the application schema through a separately reviewed migration. Check for duplicate codes again, then add database-level uniqueness only after that validation.
7. Add a server-side dependency guard or explicit warning before deactivating a mapped account.
8. Preserve a verified production backup before any approved data change. This audit did not restore or modify a backup.

## 19. Tests and verification

The following checks were run:

- API finance test suite: **51 passed, 0 failed** across mocked/read-only finance, account validation, mapping validation, posting, GRNI/VAT, inventory, and transfer cases.
- Chart of Accounts UI tests: **2 passed, 0 failed** for GRN links and branch-mapping editing.
- Production database: aggregate and schema-metadata `SELECT` queries only. No `INSERT`, `UPDATE`, `DELETE`, migration, or cleanup was run.

The API finance runner substitutes a test database adapter; it did not post to the production database. The tests establish code behavior under their fixtures, not that every production source record has a complete journal.

## 20. Evidence and limitations

Primary implementation sources reviewed:

- `artifacts/restaurant-management/src/pages/finance/chart-of-accounts.tsx`
- `artifacts/restaurant-management/src/lib/api.ts`
- `artifacts/restaurant-management/src/App.tsx`
- `artifacts/restaurant-management/src/components/layout.tsx`
- `artifacts/api-server/src/routes/finance.ts`
- `artifacts/api-server/src/lib/accounting-rules.ts`
- `artifacts/api-server/src/lib/account-maintenance.ts`
- `artifacts/api-server/src/lib/finance-account-mappings.ts`
- `artifacts/api-server/src/lib/finance-posting.ts`
- `artifacts/api-server/src/lib/approval-links.ts`
- `artifacts/api-server/src/middlewares/authorization.ts`
- `artifacts/api-server/src/routes/operations.ts`, `payroll.ts`, and `procurement-entries.ts`
- `lib/db/src/schema/finance.ts` and the finance-accounting migrations
- `artifacts/api-server/tests/finance/accounting-controls.test.ts`
- `artifacts/api-server/tests/finance/finance-api.test.ts`
- `artifacts/restaurant-management/src/pages/finance/chart-of-accounts.test.tsx`

This report explains the current implementation and one read-only production snapshot. It is not an accounting opinion, tax opinion, or approval to alter production data. No application functionality or flow was changed.
