# Accounts & Finance — Known Gaps and Blocked Tests

## Confirmed implementation risks

| Priority | Finding and code behavior | Safe manual reproduction / evidence | Testing impact | Decision needed |
|---|---|---|---|---|
| High | **Wastage has no Finance journal.** `POST /wastage` saves a wastage row and posts an inventory movement; it does not create a finance posting event/journal to debit wastage/expense and credit inventory. The insert and inventory call are not one transaction. | In isolated Development only: create one labeled wastage entry, verify quantity decreases in Inventory, then search Posting review and Journal Register. Current code predicts no matching journal. If inventory movement fails, inspect whether the source row remains. | Blocks a complete stock-to-GL/P&L reconciliation for wastage. | Select the correct wastage/COGS expense classification and whether wastage approval is required before posting. |
| High | **Expense payment method does not drive accounting.** Expense approval posts Dr mapped category / Cr AP regardless of the saved Payment Method; expense routes have no separate settlement endpoint. | In isolated Development: create an expense marked Cash or Bank, approve it, inspect the journal and cash/bank/AP. The current journal should still credit AP and should not reduce cash/bank. | Blocks cash-paid expense reconciliation; can overstate AP and cash/bank. | Decide whether expenses represent unpaid bills (AP then separate payment) or already-paid cash/bank expenses (direct payment-account credit), and define the settlement UI/process. |
| High | **Posted source records are still editable.** Expense `PUT`/`DELETE` does not check approval/posting status. Fixed-asset `PUT` can change amount/branch after purchase approval; no matching correction journal is generated. | In isolated Development only: after posting a test source, inspect whether edit/delete is offered and whether changing the source changes the existing journal (it does not in the reviewed route logic). Do not perform this on live records. | Blocks reliable source-to-journal trace if used after posting. | Decide correction policy: lock posted source fields and use reversal/adjustment, or a formally controlled amendment workflow. |
| High deployment risk | **Production approval schema is not established by a checked-in migration.** `ensureApprovalLinkSchema` skips DDL in `NODE_ENV=production`; repository search found its CREATE/ALTER statements only in the runtime helper. This does not prove the live database lacks the table. | Before a production approval test, have an authorized owner verify the deployed schema using approved non-secret metadata / migration records. Do not run DDL as part of this test plan. | Approval workflows remain unverified for production until schema is confirmed. | Confirm source of truth for production migrations and add/verify an additive migration through the normal release process if needed. |
| Medium | **Legacy financial summary is not a ledger P&L.** `/reports/financial` calculates sales from `orders` and gross profit as order revenue minus purchase-entry totals; it is not driven by Posted journal account types. | Compare that report with **Accounts & Finance → Profit & Loss** for the same date range after test data exists. Different source definitions can produce different totals. | Do not use the legacy summary as proof of accounting profit. | Keep it clearly labeled as operational, or replace it with a ledger-backed report after business approval. |
| Medium | **Payroll deductions/social insurance block finance posting.** A non-zero deductions or social-insurance value does not get mapped into liability lines; the approval event is left for review / approval cannot complete through the supported path. | In isolated Development, use a test payroll row with one such field non-zero; inspect the posting reason and verify it is not paid. | Basic zero-deduction payroll can be tested; deduction cases are blocked. | Finance/HR must define gross expense, employee deductions, employer contributions, and liability accounts before implementation/testing. |
| Medium | **POS COGS depends on complete recipe and cost evidence.** Missing/non-unique recipes, unresolved ingredients, insufficient stock or missing unit cost stop cost posting or send it to review. Sales and cost are separate events. | Use a test item with a valid recipe, then a separate incomplete recipe case; compare the sales event and the cost event. | Revenue may be Posted while COGS is absent; gross profit is then incomplete until review is resolved. | Confirm recipe ownership, unit conversion, cost valuation and who clears review events. |
| Medium | **Fixed-asset depreciation/disposal accounting was not found.** Purchase approval can post fixed asset/AP. Status can move to maintenance/disposed, but no depreciation or disposal journal route was found. | Register/approve an isolated test asset; inspect available asset actions and GL. Do not treat a status update as an accounting disposal. | Purchase workflow can be tested; lifecycle accounting is blocked/incomplete. | Define depreciation method/life, dates, accumulated depreciation, gain/loss on disposal and authorization. |
| Medium | **Source reports do not all use the ledger.** VAT and Revenue Management are source-driven; the formal P&L is journal-driven. AP/AR are document balances with ledger reconciliation. | Compare sources only for the same branch, cutoff, status and source population. Trace individual references through Posting review and GL. | Differences may be legitimate or may reveal an unresolved posting; a single total comparison is insufficient. | Keep definitions visible and reconcile at transaction level. |
| Low / verify | **Bank reconciliation is status-only.** The matching toggle does not create a finance journal. | Match a test statement row only in isolated Development; check that no new journal appears. | Reconciliation status cannot correct a missing bank posting. | If a statement item is a fee/interest/adjustment, decide how to create its separate journal. |

## Other workflow limitations affecting tests

- New GRN VAT is an estimate; the supplier invoice records actual VAT. Do not test Input VAT using the GRN estimate.
- Automatic GRNI applies to the new GRN flow. Legacy receipts are explicitly not backfilled. A linked invoice must be a full-value match to remaining receipt value and must be matched only once.
- Sales return automation supports a verified full-value return against a posted source. Partial or differently valued return needs accountant review; ingredients are not restocked. POS refund is separate and capped at the verified refundable amount.
- Accounts Payable and Accounts Receivable compare source-document amounts with ledger balances. Legacy unallocated payments, missing/reversed postings, manual journals and opening balances can create differences.
- `accounts.balance` is a current stored balance and account creation initializes it to zero. There is no generic opening-balance field in the Chart of Accounts form. Opening stock has a separate stock-adjustment path.
- Trial Balance is month-based and consolidated in its page; Balance Sheet is an as-of-date consolidated page. Profit & Loss has a branch filter. Do not compare different branches or cutoffs as if they were the same report.
- No dedicated Cash Flow statement route/page was found.

## Automated test coverage matrix

Tests in the repository use unit helpers, fake query handlers/fixtures, or React component test tooling. The Finance API harness and UI tests do **not** connect to a real Development/Production database and do **not** prove a full browser session or production workflow.

| Workflow | Automated coverage found | Real DB coverage | Browser E2E coverage | Manual test required |
|---|---|---|---|---|
| Account hierarchy, types, mapping validation | Unit/API fake-adapter tests; Chart of Accounts component tests | No | No | Yes |
| Manual journal validation, approval/posting idempotency, reversal | Finance API/helper tests with fake client | No | No | Yes |
| Journal Register, GL, TB, P&L, Balance Sheet UI interactions | Vitest component tests; fake API fixture | No | No | Yes |
| Report API calculations and cutoff | Fake query adapter/API tests | No | No | Yes |
| GRN and PO VAT behavior | Fake-handler/API tests | No | No | Yes |
| GRNI accounting and invoice match | Helper/API tests; synthetic fixtures | No | No | Yes |
| Supplier payable/receivable and receipts | API/helper tests with fake records | No | No | Yes |
| POS tender validation/tax/posting | POS helper/API tests with fake storage | No | No | Yes |
| POS recipe consumption and missing-cost review | Helper tests with fake client | No | No | Yes |
| Inventory stock movements | Inventory helper tests with fake query handler | No | No | Yes |
| Stock transfer accounting | Pure/helper tests with sample accounts | No | No | Yes |
| Cash closing and cash/bank display | Finance API and component tests with mocks | No | No | Yes |
| Petty-cash VAT/math | Unit tests; no live database | No | No | Yes |
| Expenses, fixed assets, payroll full user journey | No complete browser E2E identified | No | No | Yes; some cases blocked by gaps |
| Wastage-to-ledger accounting | No finance-posting test found; route currently has no journal | No | No | Yes, but expected to fail accounting reconciliation |
| Vendor payment and bank reconciliation | Helper/route coverage is partial; not browser/real DB | No | No | Yes |
| Production approval schema | No deployed DB verification | No | No | Blocked pending authorized schema verification |

### UI suite result from this documentation pass

`pnpm run test:finance-ui` ran Vitest component tests: **89 passed, 3 failed, 92 total** across 19 files. The failures were:

1. Two Trial Balance export assertions expected an October 2026 filename while the test ran in November 2026; the component uses the current month.
2. One GRN branch-selector test expected the legacy branch `Adliya Block 338`, which is not present in the current test-rendered branch options.

These are component-test failures, not live database failures and not browser E2E results. They are documented, not fixed, as this task prohibits implementation changes.

The previously run Finance API/unit harness reported 52 passing checks, but those use fake database adapters/fixtures. They are not proof that every workflow works in a browser or against a real database.

## Blocked tests and prerequisites

| Test area | Why blocked / limited | What is needed before proceeding |
|---|---|---|
| Any create/approve/post/pay/reverse test | Running preview's DB target was not verified from safe metadata | Authorized confirmation that API is using an isolated Development database; no secrets copied or displayed |
| Mapping edits | Could change real branch posting behavior if target is production/shared | Isolated test accounts and test-branch mapping approval |
| Production approvals | Production approval schema/migrations not verified | Owner confirms deployed schema/migration status using approved read-only metadata |
| Expense settlement | Current form method and journal behavior disagree | Accounting decision on AP-first versus direct cash/bank accounting |
| Wastage accounting | No finance posting exists | Approved account treatment and implementation before end-to-end accounting pass |
| Payroll with deductions/social insurance | No explicit liability treatment/mapping | Finance/HR policy and mapped liabilities |
| Depreciation/disposal | No accounting workflow found | Fixed-asset policy and implementation |
| Full browser E2E | No browser automation suite identified; test account/session not exercised | Safe isolated environment and authorized test account; execute UI guide manually |

## How to investigate mismatches safely

1. Record one source reference, source status, branch and accounting date.
2. In Chart of Accounts → Posting review, check for its source event and reason. `NeedsReview` is not a posted journal.
3. In Journal Register, search the same reference and confirm journal status, branch and total.
4. In General Ledger, filter by the journal date/branch/account and compare each debit/credit line.
5. Compare source balances in AP/AR and item quantities in inventory transactions separately from the GL.
6. Use the same cutoff and branch in reports where the page supports those filters. The Balance Sheet and Trial Balance are consolidated in the current UI.
7. Do not retry until the source details/mapping are understood. Do not edit/delete a posted source or journal as a correction.

