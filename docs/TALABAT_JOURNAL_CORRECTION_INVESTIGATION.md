# Talabat Journal Correction Chain — Read-Only Investigation

**Audit date:** 2026-10-30
**Database scope:** Production records, read-only
**Safety boundary:** No journal, account, branch, setting, code, or database record was changed.

## Executive conclusion

The three posted journals form a mathematically consistent correction chain **if** a genuine BHD 50,000 Talabat sale occurred:

1. JV-2026-008 recorded the sale with the revenue debit/credit direction reversed.
2. JV-2026-009 reverses that entry.
3. JV-2026-010 records the sale with the normal revenue credit.

The chain nets to **BHD 50,000 revenue for October 1–30**. However, both correction entries are dated October 28, so they contribute **BHD 100,000 revenue to October 24–30**. The dashboard uses each journal’s `date` field for period filtering, so this is the expected result for the dates currently stored.

All three journals are attributed to **Head Office**. No Talabat order/reference, linked finance source event, supporting document, or originating restaurant was found in the inspected production records. Therefore, the records cannot be confirmed as either a real sale or dummy data, and the Head Office attribution cannot be validated. **Do not delete them based on this investigation.**

## 1. Journal-by-journal lines

All amounts are BHD. Each entry is Posted, balanced at BHD 50,000 per side, and has an Approved journal-approval record with an empty comment.

| Voucher | Journal date | Reference | Debit | Credit | Revenue effect |
|---|---|---|---|---|---:|
| JV-2026-008 | Oct 11 | Blank | Talabat Sales 50,000 | Talabat Receivable 50,000 | **-50,000** |
| JV-2026-009 | Oct 28 | `REVERSAL:JV-2026-008` | Talabat Receivable 50,000 | Talabat Sales 50,000 | **+50,000** |
| JV-2026-010 | Oct 28 | `CORRECTION:JV-2026-008` | Talabat Receivable 50,000 | Talabat Sales 50,000 | **+50,000** |

### Dimensions

- Header branch and both line-level branches are `Head Office` on all three vouchers.
- Cost center is empty on every line.
- JV-2026-008 has a blank header reference and generic `Sales` description; both line descriptions are blank.
- JV-2026-009 reverses the same accounts and amounts as JV-2026-008. Its branch and empty cost-center dimensions match; debit and credit sides are swapped.
- JV-2026-010 uses the corrected sale direction, but it still has no outlet, cost center, or external Talabat transaction reference. Its line descriptions only refer back to JV-2026-008.

## 2. Original → reversal → correction

| Period | Included journal effects | Net effect from this chain |
|---|---|---:|
| Oct 1–30 | JV-008: -50,000; JV-009: +50,000; JV-010: +50,000 | **+50,000 revenue** |
| Oct 24–30 | JV-009: +50,000; JV-010: +50,000; JV-008 is dated Oct 11 and outside the range | **+100,000 revenue** |

This explains why the seven-day figure is larger than the chain’s net October contribution. JV-009 is the restoration of the incorrectly debited original sale; JV-010 is the corrected sale entry.

## 3. Source transaction, Talabat reference, and outlet

The production database did not provide enough evidence to verify the underlying sale:

- JV-2026-008 has no `reference_no`; the later entries reference only JV-2026-008.
- No `finance_posting_events` record links to any of the three journals.
- No Talabat platform record or Talabat delivery-order record was found.
- No BHD 50,000 sales invoice or back-office invoice dated Oct 11 was found. There were 60 POS orders on Oct 11, none for BHD 50,000; none is linked to this journal.
- The journal table has no attachment field, and no linked supporting document was found.
- The targeted activity-log search found no matching voucher reference.
- The only outlet/dimension recorded is `Head Office`; the originating restaurant cannot be identified from these entries.

The journal descriptions call this a corrected ordinary sale, but that text and the Approved statuses do not independently prove a Talabat transaction. An external settlement report or source document may exist outside this application and was not available to this audit.

## 4. Why the entries are assigned to Head Office

- JV-2026-008 itself is recorded under Head Office.
- The reversal endpoint creates the reversal using the original journal’s branch, which explains why JV-2026-009 also has the Head Office branch.
- JV-2026-010 is stored as a normal journal entry with Head Office in both its header and line dimensions. No source link or approval comment explains why that branch was chosen.

The stored records therefore explain the reversal’s branch inheritance, but **do not establish that Head Office is the correct location for the sale**.

## 5. Dashboard date and location behavior

### Date behavior

The Executive Overview reads Posted P&L journal lines where the journal’s `date` falls within the selected range. It does not filter by an actual posting timestamp. The journal schema has no `posted_at` field.

Consequently, JV-2026-009 and JV-2026-010 both fall on Oct 28 in the seven-day report. The dashboard’s arithmetic is consistent with its journal-date rule. Whether these corrections should instead be reported using the original Oct 11 date is an accounting-period decision that requires Finance approval.

### Location behavior

- The UI location selector lists the eight restaurants only; it has no separate Head Office option.
- Selecting a restaurant scopes the P&L query to that restaurant branch, so these Head Office journals are excluded from individual restaurant results.
- Selecting **All locations** removes the branch filter, so it includes Head Office and any other branch with posted P&L lines.

The filters behave as coded, but “All locations” is broader than “all eight restaurants.” It includes Head Office, which is why the aggregate can be positive while restaurant results are negative.

## 6. Reconciliation to posted P&L

These are the production P&L results for the inclusive date ranges, calculated using the dashboard’s account-type signs and posted-journal date filter:

| Period / scope | Revenue | COGS | Gross profit | Expenses | Net profit |
|---|---:|---:|---:|---:|---:|
| Oct 1–30 — All locations | 404,895.637 | 7,027.247 | 397,868.390 | 12,135.000 | 385,733.390 |
| Oct 1–30 — Eight restaurants | 23,424.637 | 7,027.247 | 16,397.390 | 10,625.000 | 5,772.390 |
| Oct 24–30 — All locations | 104,182.095 | 1,254.931 | 102,927.164 | 10,600.000 | 92,327.164 |
| Oct 24–30 — Eight restaurants | 4,182.095 | 1,254.931 | 2,927.164 | 10,600.000 | -7,672.836 |

For Oct 1–30, Head Office has BHD 381,471.000 revenue and BHD 1,500.000 expenses. The correction chain contributes a net BHD 50,000 of that revenue; the remaining Head Office revenue is from other journals and was outside this investigation. Central Kitchen contributes BHD 10.000 of October expenses.

For Oct 24–30, the two correction entries account for Head Office’s BHD 100,000.000 revenue in that range. The eight restaurants’ results are separate from it.

## 7. Expected treatment and recommendation

**Conditional accounting conclusion:** If the sale is real, BHD 50,000 is the correct amount, and the source supports the recorded account, the debit/credit correction sequence nets to one BHD 50,000 sale for October. The sequence is balanced and the reversal exactly cancels the original misoriented entry.

**Unresolved:** The source transaction, correct outlet, and intended date treatment are not evidenced in the application. The correction entries are dated Oct 28, not Oct 11. If the sale belongs to a restaurant or the correction should be attributed to Oct 11, Finance must confirm that from the Talabat settlement/source documents and approve the appropriate audit-trail-preserving correction.

**Recommendation:** Keep the posted entries unchanged for now. Do not classify them as test data or delete them without source evidence. Ask Finance to verify the settlement, sale date, and originating outlet. No “after correction” totals are presented because no correction is currently supported or authorized.

## Evidence and limits

- Production checks were `SELECT`-only.
- Reviewed journal lines, approvals, finance-posting links, relevant delivery/invoice records, and the dashboard’s date/location query logic.
- No Talabat settlement statement, external order record, or supporting file outside the application was available.
- No code, schema, settings, account mappings, or production data were changed.

Relevant code paths:

- `artifacts/api-server/src/routes/analytics.ts:161-180, 662-699`
- `artifacts/api-server/src/lib/outlets.ts:1-33`
- `artifacts/api-server/src/routes/finance.ts:418-444, 548-600`
- `artifacts/restaurant-management/src/components/analytics-report-filters.tsx:87-112`
- `artifacts/restaurant-management/src/context/location-context.tsx:3-10`
