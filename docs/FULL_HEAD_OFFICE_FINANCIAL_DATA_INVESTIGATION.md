# Full Head Office Financial Data Investigation — Read Only

**Audit date:** 2026-10-30
**Database scope:** Neon production branch, queried with `SELECT` statements only
**Periods:** Inclusive 2026-10-01–2026-10-30 and 2026-10-24–2026-10-30
**Safety:** No journal, account, branch, setting, database, or application code was changed.

## Executive summary

- There are **13 journal entries** with header branch `Head Office` dated in October 2026. All 13 are `Posted` and individually balance; no unposted Head Office journal was found for the period.
- Head Office's **BHD 381,471.000 posted revenue** is fully explained by three correction chains:
  - JV-2026-001 / 011 / 012: **BHD 5,000.000 net revenue**.
  - JV-2026-006 / 013 / 014: **BHD 326,471.000 net revenue**.
  - JV-2026-008 / 009 / 010: **BHD 50,000.000 net revenue**.
- The system history for the first two correction chains explicitly says “User-authorized demo correction.” This labels the correction operation; it does **not** prove the underlying sales were fictitious. The BHD 50,000 Talabat chain is described as a user-confirmed ordinary sale, but the application has no supporting Talabat source record for it.
- JV-2026-001 and its two corrections have `Head Office` as the journal branch but `Hoora` on the sales and cash lines. The dashboard filters P&L by the **journal header branch**, not the line branch. This BHD 5,000 is therefore included in Head Office and omitted from the Hoora view, despite the line-level dimension.
- Head Office's only October P&L expense is **BHD 1,500 Commission Charge**. COGS, Other Income, and Other Expenses are zero. JV-2026-005, described as office salary, debits Salary Payable and credits the bank asset; it is a liability settlement, **not a salary expense**. No Head Office payroll row was found.
- The dashboard arithmetic reconciles to posted journals. The all-location summary is not an eight-restaurant-only summary: it includes Head Office. Current October totals are **BHD 404,895.637 revenue / BHD 385,733.390 net profit** for all locations versus **BHD 23,424.637 revenue / BHD 5,772.390 net profit** for the eight canonical restaurant outlets.
- The underlying business purpose, source evidence, and correct branch for the large manual sales remain unverified. Keep the entries unchanged until Finance checks source documents.

## Scope and method

The review included all October journal headers and lines for `Head Office`, approval rows and embedded approval histories, finance-posting event links, relevant invoice/order/cash/bank records, the application's activity log, October payroll aggregates, account types, branch labels, and the Executive Overview's P&L query and sign calculation.

The P&L reconciliation uses the dashboard's rules: `Posted` journals, inclusive `journal_entries.date` range, account types Revenue / Cost of Goods Sold / Expenses / Other Income / Other Expenses, and the year-end-closing exclusions. Revenue and Other Income use credit-normal signs. The dashboard groups by `journal_entries.branch`; line-level branch values do not control the P&L location filter.

Journal timestamps have a limitation: `journal_entries` has `updated_at` but no `created_at` column. The report therefore treats the `Saved`, `Draft Created`, approval, posting, and correction events in `approval_history` as history evidence—not as a guaranteed database insertion timestamp. Timestamps are presented as stored, generally UTC.

## 1. Complete October Head Office journal inventory

Amounts are BHD. “P&L effect” is the net contribution to revenue or net profit under the dashboard's account-type signs. Every voucher balances debit to credit.

| Voucher | Date | Status / approval record | Creator; available time evidence | Debit and credit lines | P&L effect | Assessment |
|---|---|---|---|---|---:|---|
| JV-2026-001 | Oct 3 | Posted; Approved | Ahmed K. Al-Rashidi; first history event says Saved on Oct 3 (date only); approved and posted Oct 11 | DR Sales 5,000; CR Cash in Hand 5,500; DR Output VAT 500 | Revenue **-5,000** | Manual sale with blank reference. Header branch is Head Office, but Sales and Cash lines say Hoora; VAT line says Head Office. Source not verified; location dimensions conflict. |
| JV-2026-002 | Oct 3 | Posted; Approved | Ahmed K. Al-Rashidi; first history event says Saved on Oct 3 (date only); approved Oct 5, posted Oct 11 | DR Owner Current Account 1,000; CR Cash in Hand 1,000 | None | Owner withdrawal/equity movement. Internal approval is recorded, but no owner authorization or withdrawal receipt/source document is linked in the application. |
| JV-2026-003 | Oct 3 | Posted; Approved | Ahmed K. Al-Rashidi; first history event says Saved on Oct 3 (date only); approved Oct 5, posted Oct 11 | DR Al Salam bank asset 2,000; CR Cash in Hand 2,000 | None | Asset transfer described as a Hoora sales deposit. Both line branches say Head Office. No matching bank transaction was present in the application's bank table for Oct 3. |
| JV-2026-011 | Oct 3 | Posted; no separate `approvals` row | System; embedded correction history dated Oct 29; last updated Oct 29 09:35Z | DR Cash in Hand 5,500; CR Sales 5,000; CR Output VAT 500 | Revenue **+5,000** | Exact reversal of JV-001. Embedded history says “User-authorized demo correction.” |
| JV-2026-012 | Oct 3 | Posted; no separate `approvals` row | System; embedded correction history dated Oct 29; last updated Oct 29 09:35Z | DR Cash in Hand 5,500; CR Sales 5,000; CR Output VAT 500 | Revenue **+5,000** | Corrected ordinary-sale entry replacing JV-001; the correction history labels it a demo correction. Same mixed Head Office/Hoora line dimensions as JV-001. |
| JV-2026-005 | Oct 11 | Posted; Approved | Ahmed K. Al-Rashidi; first Saved event Oct 11 08:03Z; approved 08:03Z, posted 09:03Z | DR Salary Payable 5,250; CR Al Salam bank asset 5,250 | None | Clears a salary payable. It does not record payroll expense. No Head Office payroll row or same-day bank transaction was found in the inspected application tables. |
| JV-2026-006 | Oct 11 | Posted; Approved | Ahmed K. Al-Rashidi; first Saved event Oct 11 08:05Z; approved 08:05Z, posted 09:03Z | DR Sales 326,471; CR Al Salam bank asset 326,471 | Revenue **-326,471** | Manual “All sales money” entry with blank reference. Both lines say Head Office; the line note “all branch” has no supporting branch schedule or source link. |
| JV-2026-007 | Oct 11 | Posted; Approved | Ahmed K. Al-Rashidi; first Saved event Oct 11 09:20Z; approved and posted 09:20Z | DR Commission Charge expense 1,500; CR Talabat Receivable 1,500 | Expense / net profit **-1,500** | Manual commission entry with blank reference. No Talabat platform/order or commission document was linked. |
| JV-2026-008 | Oct 11 | Posted; Approved | Ahmed K. Al-Rashidi; first Saved event Oct 11 09:24Z; approved and posted 09:24Z | DR Talabat Sales 50,000; CR Talabat Receivable 50,000 | Revenue **-50,000** | Manual “Sales” entry with blank reference. The source sale and outlet were not found in the application. |
| JV-2026-013 | Oct 11 | Posted; no separate `approvals` row | System; embedded correction history dated Oct 29; last updated Oct 29 09:35Z | DR Al Salam bank asset 326,471; CR Sales 326,471 | Revenue **+326,471** | Exact reversal of JV-006. Embedded history says “User-authorized demo correction.” |
| JV-2026-014 | Oct 11 | Posted; no separate `approvals` row | System; embedded correction history dated Oct 29; last updated Oct 29 09:35Z | DR Al Salam bank asset 326,471; CR Sales 326,471 | Revenue **+326,471** | Corrected ordinary-sale entry replacing JV-006; correction history labels it a demo correction. It remains entirely Head Office with no branch allocation. |
| JV-2026-009 | Oct 28 | Posted; Approved | Replit Agent (user-confirmed correction); reversal draft created Oct 28 10:39Z; approved 11:07Z, posted 11:10Z | DR Talabat Receivable 50,000; CR Talabat Sales 50,000 | Revenue **+50,000** | Exact reversal of JV-008. |
| JV-2026-010 | Oct 28 | Posted; Approved | Replit Agent (user-confirmed correction); correction draft created Oct 28 10:39Z; approved 11:07Z, posted 11:09Z | DR Talabat Receivable 50,000; CR Talabat Sales 50,000 | Revenue **+50,000** | Corrected ordinary-sale entry replacing JV-008. Source and originating outlet remain unverified. |

### Approval and audit-trail findings

- Nine vouchers have a matching Approved record in `approvals`: JV-001, 002, 003, 005, 006, 007, 008, 009, and 010.
- JV-011, 012, 013, and 014 are Posted and have embedded correction-history notes, but no separate `approvals` row.
- No `finance_posting_events` row links to any of the 13 vouchers. They are not linked to automatic POS, invoice, or delivery-platform posting events.
- The journal table has no `created_at` or attachment column. No matching admin activity-log entry or database attachment/document/file table was found. A supporting document may exist outside the application and was not available to this review.

## 2. Revenue composition and correction chains

| Chain | Stored dates | Original sign | Reversal | Corrected entry | Net October revenue | Evidence classification |
|---|---|---:|---:|---:|---:|---|
| JV-001 → JV-011 → JV-012 | Oct 3 / Oct 3 / Oct 3 | -5,000 | +5,000 | +5,000 | **+5,000** | Correction history explicitly says demo correction. Original sale source is not verified. Sales/cash lines identify Hoora while headers identify Head Office. |
| JV-006 → JV-013 → JV-014 | Oct 11 / Oct 11 / Oct 11 | -326,471 | +326,471 | +326,471 | **+326,471** | Correction history explicitly says demo correction. “All sales money” is not supported by a source schedule, bank match, or restaurant allocation. |
| JV-008 → JV-009 → JV-010 | Oct 11 / Oct 28 / Oct 28 | -50,000 | +50,000 | +50,000 | **+50,000** | Described in the correction records as a user-confirmed ordinary sale; no Talabat settlement/order or outlet source was found. |
| **Total** |  |  |  |  | **+381,471** | Equals Head Office posted revenue in October. |

The first two chains' corrections are dated to the original journal dates, Oct 3 and Oct 11, even though their embedded correction notes and `updated_at` indicate they were processed on Oct 29. The Talabat reversal and correction remain dated Oct 28. They therefore add BHD 100,000 to Oct 24–30 while contributing a net BHD 50,000 to the full month.

## 3. Source, duplicate, and classification checks

### Source evidence found

- No direct finance-posting event links exist for any Head Office voucher.
- No matching activity-log entry was found for the voucher numbers or journal IDs.
- The two October 3 and October 11 dates have small served POS/cash-closing activity at the eight restaurants, but no transaction that links to the Head Office journals. Hoora's POS/cash closing totals were BHD 133.163 on Oct 3 and BHD 134.588 on Oct 11; these do not substantiate the BHD 5,500 cash sale or the BHD 326,471 “all sales money” journal.
- The aggregate served POS amount across the eight restaurants was BHD 919.204 on Oct 3 and BHD 916.729 on Oct 11. Those amounts are not a source schedule for JV-2026-006.
- No invoice or back-office invoice with exact totals of BHD 2,000, 5,000, 5,500, 50,000, or 326,471 on the matching Oct 3 / Oct 11 journal dates was found. The application's `bank_transactions` table had no rows for Oct 3 or Oct 11; it therefore did not corroborate the bank legs in JV-2026-003, JV-2026-005, or JV-2026-006.
- No Talabat platform or delivery-order record was found for JV-2026-007 through JV-2026-010 in the prior focused investigation.
- No Head Office row was found in `payroll_entries`. October payroll aggregates exist for the eight canonical restaurant outlets, not for Head Office.

These checks describe records available inside the application. They do not rule out external bank statements, payroll files, cash deposit slips, Talabat statements, or other documents held outside it.

### Classification

| Category | Head Office records | Conclusion |
|---|---|---|
| Reversal/correction | JV-011/012, JV-013/014, JV-009/010 | References and histories establish the three intended chains. The first two correction pairs are explicitly labeled demo corrections; the underlying source sales remain unverified. |
| Manual sale, potentially misattributed | JV-001 chain | Line branch says Hoora for Sales and Cash; header says Head Office. Treat as a location-dimension conflict requiring source evidence, not as a confirmed Hoora sale. |
| Manual all-branch sale, unverified | JV-006 chain | BHD 326,471 has no branch allocation or source schedule. Its amount alone is not evidence that it is dummy data. |
| Manual Talabat sale, unverified | JV-008 chain | The correction history says the user confirmed an ordinary sale, but no independent Talabat settlement or order evidence is in the application. |
| Manual equity movement, unverified source | JV-002 | Owner withdrawal; no P&L effect. |
| Manual cash-to-bank transfer, unverified | JV-003 | Description refers to Hoora; journal and lines are Head Office. No matching bank transaction exists in the application's table for the date. |
| Salary payable settlement, unverified source | JV-005 | Reduces Salary Payable and bank; not salary expense. |
| Manual commission expense, unverified source | JV-007 | BHD 1,500 expense against Talabat Receivable; no supporting settlement/invoice was linked. |
| Duplicate or test transaction | None confirmed beyond the explicit correction chains | No unrelated duplicate was established. Do not classify remaining rows as test data based only on size or generic descriptions. |

Every voucher is individually balanced. The repeated amounts in the correction chains are intentional according to the explicit reversal/correction references; they should not be mistaken for unrelated duplicate vouchers.

## 4. Head Office P&L and all-location reconciliation

### October 1–30, 2026

| Scope | Revenue | COGS | Gross profit | Operating expenses | Other income | Other expenses | Net profit |
|---|---:|---:|---:|---:|---:|---:|---:|
| Budaiya | 2,725.139 | 817.367 | 1,907.772 | 740.000 | 0.000 | 0.000 | 1,167.772 |
| Hoora | 3,409.514 | 1,022.865 | 2,386.649 | 1,865.000 | 0.000 | 0.000 | 521.649 |
| Isa Town | 2,859.164 | 857.734 | 2,001.430 | 1,600.000 | 0.000 | 0.000 | 401.430 |
| Juffair | 3,264.464 | 979.402 | 2,285.062 | 1,700.000 | 0.000 | 0.000 | 585.062 |
| Muharraq | 3,130.439 | 939.057 | 2,191.382 | 1,660.000 | 0.000 | 0.000 | 531.382 |
| Nuwaidrat | 2,587.889 | 776.504 | 1,811.385 | 1,030.000 | 0.000 | 0.000 | 781.385 |
| Riffa | 2,994.164 | 898.191 | 2,095.973 | 1,290.000 | 0.000 | 0.000 | 805.973 |
| Zallaq | 2,453.864 | 736.127 | 1,717.737 | 740.000 | 0.000 | 0.000 | 977.737 |
| **Eight restaurant outlets** | **23,424.637** | **7,027.247** | **16,397.390** | **10,625.000** | **0.000** | **0.000** | **5,772.390** |
| **Head Office** | **381,471.000** | **0.000** | **381,471.000** | **1,500.000** | **0.000** | **0.000** | **379,971.000** |
| Central Kitchen | 0.000 | 0.000 | 0.000 | 10.000 | 0.000 | 0.000 | -10.000 |
| **All locations** | **404,895.637** | **7,027.247** | **397,868.390** | **12,135.000** | **0.000** | **0.000** | **385,733.390** |

### October 24–30, 2026

| Scope | Revenue | COGS | Gross profit | Operating expenses | Other income | Other expenses | Net profit |
|---|---:|---:|---:|---:|---:|---:|---:|
| Budaiya | 487.615 | 146.183 | 341.432 | 740.000 | 0.000 | 0.000 | -398.568 |
| Hoora | 605.890 | 182.433 | 423.457 | 1,840.000 | 0.000 | 0.000 | -1,416.543 |
| Isa Town | 510.565 | 153.162 | 357.403 | 1,600.000 | 0.000 | 0.000 | -1,242.597 |
| Juffair | 582.940 | 174.887 | 408.053 | 1,700.000 | 0.000 | 0.000 | -1,291.947 |
| Muharraq | 559.990 | 167.906 | 392.084 | 1,660.000 | 0.000 | 0.000 | -1,267.916 |
| Nuwaidrat | 461.140 | 138.450 | 322.690 | 1,030.000 | 0.000 | 0.000 | -707.310 |
| Riffa | 535.765 | 160.446 | 375.319 | 1,290.000 | 0.000 | 0.000 | -914.681 |
| Zallaq | 438.190 | 131.464 | 306.726 | 740.000 | 0.000 | 0.000 | -433.274 |
| **Eight restaurant outlets** | **4,182.095** | **1,254.931** | **2,927.164** | **10,600.000** | **0.000** | **0.000** | **-7,672.836** |
| **Head Office** | **100,000.000** | **0.000** | **100,000.000** | **0.000** | **0.000** | **0.000** | **100,000.000** |
| Central Kitchen | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| **All locations** | **104,182.095** | **1,254.931** | **102,927.164** | **10,600.000** | **0.000** | **0.000** | **92,327.164** |

The all-location total equals the eight canonical restaurants plus Head Office and Central Kitchen. The branch master also contains legacy/other restaurant records; the only other October journal found was a test-tagged Adliya stock-transfer receipt, which debits inventory and credits inter-branch payable and has no P&L effect.

### Payroll and net-profit interpretation

The eight restaurant P&Ls include Payroll Expense accounts. The approved October payroll aggregates for those eight outlets total **BHD 10,600.000**, matching their payroll expense lines; Hoora also has BHD 25.000 of Repair & Maintenance, bringing the eight-outlet October operating expenses to BHD 10,625.000. No Head Office payroll entry was found. JV-2026-005 is a salary-payable settlement only, so it does not add Head Office salary expense to net profit.

## 5. Dashboard behavior and location attribution

- `readPostedPnlRows` filters by Posted status, journal date, account type, and **journal header `j.branch`**. It does not allocate P&L by the line-level branch field.
- The eight-outlet selector uses the canonical restaurant list. Head Office is not one of those restaurant selections.
- **All locations** removes the branch restriction and includes Head Office and other branches with P&L records. That is why all-location net profit is positive even though the eight restaurant outlets together are at a loss for Oct 24–30.
- JV-2026-001/011/012 are an important exception to a clean branch interpretation: the header says Head Office while the Sales and Cash lines say Hoora. The current dashboard counts the revenue under Head Office. Without source evidence and a Finance-approved dimension decision, do not move or allocate that BHD 5,000.
- No other income or other expense movement was found for the two audited periods.

## 6. Recommended treatment

1. **Keep all 13 posted vouchers unchanged** until Finance verifies source evidence. Do not delete or reclassify them based only on large round amounts or generic descriptions.
2. For JV-2026-001, obtain the cash/POS support and confirm whether Hoora is the correct outlet; then have Finance decide the header-versus-line branch treatment.
3. For JV-2026-006, obtain the bank statement and the dated “all sales money” schedule. It needs a branch-level breakdown or documented Head Office business purpose before anyone attributes it to restaurants.
4. For JV-2026-008, obtain the Talabat settlement/order reference, sale date, and originating restaurant. Until then, retain the current status as unverified.
5. Request source support for the owner withdrawal, Hoora cash deposit, office salary settlement, and Talabat commission charge. Confirm whether the BHD 5,250 salary payment clears an earlier payable and where the corresponding Head Office salary expense was recorded, if applicable.
6. After Finance determines the correct reporting policy, consider showing Head Office separately from the eight restaurants in the Executive Overview and exposing the header/line branch discrepancy for review. This report did not change dashboard code.

## Evidence limits and change confirmation

- Production database queries were read-only `SELECT` statements.
- Account types and posted P&L calculations were reconciled using the same sign logic and date/branch filters as the Executive Overview.
- Application records did not include a source event, supporting attachment, matching invoice, matching bank-table transaction, or external Talabat settlement for the manual journals described above. External documents were not available.
- **No database data, journals, settings, mappings, branch rows, schema, or application code were changed.**
