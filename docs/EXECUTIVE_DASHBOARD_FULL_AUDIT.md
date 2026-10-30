# Executive Dashboard — Full Audit

**Audit date:** 2026-10-30  
**Scope:** Executive Overview logic, data lineage, filters, outlet scoping, access controls, runtime behavior, and a read-only production sample.  
**Change boundary:** Audit only. No application code, database rows, schema, settings, permissions, or business rules were changed.

## A. Executive summary

### Overall assessment

**The dashboard calculations are mathematically consistent with their configured account types, but the current all-location financial result is not a reliable restaurant-only result.** The main reason is two posted Head Office journal vouchers that contribute **BHD 100,000.000** of revenue in the sampled seven-day period without corresponding restaurant orders. The dashboard includes those entries in the all-location KPIs while the restaurant ranking intentionally shows only the eight restaurant outlets.

The dashboard is running and the sampled API requests succeeded. The calculation unit tests passed. The data attribution and permission-boundary findings below should be addressed before treating the dashboard as an authoritative restaurant performance report.

### Coverage and severity

- Reviewed **10 data-bearing dashboard sections**, the shared filters, and the loading/error states.
- Verified the **three “today” cards**, **five period KPI cards**, date comparisons, P&L math, outlet aggregation, live table counts, inventory valuation logic, attention counts, and workforce summaries.
- Traced **10 source areas**: posted journals, accounts, POS orders, finance-posting events, restaurant tables, inventory items, approvals, company finance mappings, employees/leave, and branch names.
- Findings: **1 high** (Head Office attribution), **6 medium** (permission wiring, financial-detail exposure, workforce privacy, cutoff consistency, alias scoping, and repeated query/cache work), and **2 low** (custom comparison wording and the independent floor selector). No critical finding was confirmed.
- Actual finance-account mapping values and payroll records were **not** independently verified. No account IDs, staff names, salaries, credentials, or secrets were read into this report.

### Production sample — inclusive 2026-10-24 through 2026-10-30

The current preview was configured to use the Neon **production** branch. A read-only aggregate of production records found:

| Measure | Eight restaurant outlets | Head Office | All locations |
|---|---:|---:|---:|
| Posted revenue | BHD 4,182.095 | BHD 100,000.000 | BHD 104,182.095 |
| Cost of goods sold | BHD 1,254.931 | BHD 0.000 | BHD 1,254.931 |
| Gross profit | BHD 2,927.164 | BHD 100,000.000 | BHD 102,927.164 |
| Operating expenses | BHD 10,600.000 | BHD 0.000 | BHD 10,600.000 |
| Net profit | **BHD -7,672.836** | BHD 100,000.000 | BHD 92,327.164 |
| Served POS orders | 300 | 0 | 300 |

The two Head Office entries are posted journal vouchers. They contribute no POS orders. As a result, the all-location gross and net margins are approximately **98.80%** and **88.62%**, while the eight outlets alone show approximately **69.99% gross margin** and **-183.47% net margin** for this period. This is not proof that the Head Office entries are incorrect; their source and business purpose were not reviewed. It is proof that the all-location totals are heavily affected by non-outlet revenue and should not be interpreted as restaurant-only results until Finance confirms the entries and reporting treatment.

The 300 served orders had 300 linked `pos_order:served` finance events with posted journals and no `NeedsReview` status in this sample. POS order amount totaled BHD 4,590.695, which is BHD 408.600 above the eight outlets’ posted revenue. Those are different measures: `orders.amount` is operational order value, while the P&L revenue line is net posted accounting revenue. The posting code separately accounts for VAT and service charges. The aggregate audit did not inspect immutable order snapshots to attribute the full BHD 408.600 difference, so that difference remains **unreconciled at detail level**, not evidence of a missing posting.

### Main risks

1. Head Office journal revenue materially distorts all-location restaurant KPIs.
2. A user granted only the Executive Dashboard page can pass the page-level check but still be denied the dashboard API unless they also have Analytics access.
3. The Analytics API response includes Finance review and journal-exception details, and employee nationality counts, under the Analytics permission boundary.
4. The report cutoff is applied to order counts but not to posted P&L rows for user-selected dates before the cutoff.
5. Executive outlet filtering uses exact canonical names even though the project defines legacy outlet aliases elsewhere.

## B. Dashboard component inventory

| Section | What it displays | Primary source and calculation | Time behavior |
|---|---|---|---|
| Location/date filters | All locations or one outlet; Today, Last 7 days, This week, This month, This year, Financial year, Custom | Shared location context and `dashboard-date-ranges.ts`; current and comparison ranges sent to the API | Financial figures use the selected range; “today” cards are separate |
| Quick summary | Today’s revenue, today’s served orders, Needs Attention | Posted P&L revenue for the Bahrain business date; `orders` with `status='Served'`; current open alert counts | Today and alerts are current snapshots, not selected-period values |
| Period KPI row | Revenue, Orders, Active Tables, Gross Profit, Net Profit | Posted P&L and served orders for selected dates; occupied plus reserved restaurant tables | Mixes selected-period measures with a live table snapshot |
| Period comparison | Revenue, orders, gross profit, net profit compared with a prior equivalent range | Same P&L and order sources as the main KPIs; prior-range comparison | Selected range versus prior equivalent; comparison math is tested |
| Revenue trend | Posted revenue by selected date buckets | Posted journal lines grouped by date and account type | Selected period; zero-fills missing buckets |
| Profit and loss chart | Revenue, COGS, operating expenses, and net profit | Same posted P&L rows and sign rules as the KPI calculation | Selected period |
| Location performance | Eight restaurant branches; revenue, gross profit, net profit, orders and comparisons | P&L grouped by journal branch; orders grouped by order location | Selected period; noncanonical/support locations can remain in the global total but are not ranked |
| Financial position | Cash/bank, receivables, payables, inventory value, valuation-review count | Mapped account balances and posted movements; `inventory_items.current_stock * unit_cost` | Current financial/inventory snapshot, not period-filtered |
| Needs Attention | Pending approvals, optional posting reviews, journal exceptions, inventory alerts | `approvals`, `finance_posting_events`, posted journal lines, inventory status/valuation | Current open items; not filtered by selected dates |
| Workforce Overview | Staff totals/status, location/work-area counts, synthetic-record count, nationality totals | `employees`, approved `hr_leaves`, synthetic-record markers | Current staff snapshot as of the Bahrain business date |
| Floor Status | Occupied, reserved, available restaurant tables and table details | `restaurant_tables` through a separate floor-tables API request | Live snapshot; has its own location state |
| Loading/error/empty states | Loading skeleton, unavailable message, invalid-range warning, no-data state | React Query/API state and date validation | Prevents invalid dates from silently rendering as valid zeroes |

No hotel reservations, guest stays, room occupancy, ADR, or RevPAR measures were found in this Executive Overview. “Active Tables” means occupied plus reserved **restaurant tables**, not hotel rooms.

## C. KPI formula audit

| KPI | Implemented calculation | Assessment |
|---|---|---|
| Today’s Revenue | Sum of posted journal movements for `Revenue` accounts on the Bahrain business date; credit-normal revenue is displayed as credits less debits | Consistent accounting basis. It is not cash collected or total POS order value. |
| Today’s Orders | Count of `orders` whose status is `Served`, date is today, and date is on/after the report cutoff | Operational count. It does not require an order amount or payment to be positive. |
| Period Revenue | Sum of posted journal lines in accounts classified `Revenue`, excluding year-end closing/reversal references | Correct for the selected P&L account classification; includes posted Head Office revenue in All Locations. |
| COGS and Gross Profit | COGS is debit less credit for `Cost of Goods Sold`; gross profit = revenue − COGS | Standard formula. The formula does not decide whether individual costs were classified to the correct account type. |
| Operating expenses and Net Profit | Net profit = revenue − COGS − `Expenses` + `Other Income` − `Other Expenses` | Standard P&L arithmetic. It includes payroll only when payroll is posted to an included P&L account. |
| Orders | Count of served POS rows in the selected range and on/after the cutoff | The Sales Reports route uses order amounts and does not apply the same `Served` status predicate. They agree in the sampled period because every order there was `Served`; the query logic can diverge when other statuses exist. |
| Active Tables | Occupied tables + reserved tables | Correct as a live restaurant-table count; not a period measure. |
| Inventory Value | Sum of valid, nonnegative current stock × unit cost; invalid/negative stock or cost is excluded and counted for valuation review | Operational inventory estimate, not a historical valuation or proof of agreement with the Inventory GL. |
| Needs Attention | Pending approvals + journal exceptions + inventory alerts; posting reviews are added only when the browser toggle is enabled | Current issue counts. The toggle controls presentation, not what the API returns. |
| Workforce | Employees classified by status, approved leave today, department text, branch, and synthetic-record marker | Aggregate snapshot; not payroll expense and not a payroll-to-ledger reconciliation. |

The code does not force revenue, gross profit, or net profit to be positive. Negative values remain negative. Payroll affects net profit only through posted journal lines whose account types are included in the P&L. A payroll journal mapped to an `Expenses` account reduces net profit but does not change gross profit; a `NeedsReview` or unposted payroll draft does not affect the dashboard.

## D. Data mapping audit

| Dashboard data | Source mapping | Finding |
|---|---|---|
| Posted revenue/profit | `journal_entries.lines` → `accounts.type`; account IDs in each line are joined to `accounts.id` | Correctly ledger-based. Account type and branch attribution determine the result. Invalid numeric text in a relevant posted P&L line can make the P&L query fail; the separate journal-integrity check is more defensive than the P&L query. |
| POS order counts | `orders.date`, `orders.location`, `orders.status`; status must be `Served` | Served-only operational count. The report cutoff is applied. |
| POS accounting linkage | `finance_posting_events` keyed by `source_type='pos_order'`, `source_id=orders.id`, `event_type='served'`; event `journal_id` links to a journal | Production sample: 300 of 300 served orders had a posted event. This verifies event coverage for the sample, not the exact amount/tax decomposition. |
| Restaurant outlet list | Active `branches`, restaurant-table locations, plus configured restaurant outlet constants | UI ranking is intentionally limited to eight canonical restaurants. All-location financial totals can include other journal branches. |
| Outlet filter | API uses requested outlet names directly in `j.branch=ANY(scope)` and `orders.location=ANY(scope)` | Legacy aliases defined by `recordBranchesForOutlets` are not expanded in this Executive Overview path. No alias journal labels appeared in the sampled seven-day production data, so a current missing-amount impact was not found. |
| Tables | `restaurant_tables.location/status` | Live snapshot; top-level date range is irrelevant. Floor Status makes a separate API request and maintains its own location selection. |
| Inventory | `inventory_items.location/status/current_stock/unit_cost` | Current-stock estimate. No inventory-transaction or ledger reconciliation is performed by this KPI. |
| Approval and posting alerts | `approvals.status='Pending'`; `finance_posting_events.status='NeedsReview'` | Open-state counts with up to eight details returned for each type. |
| Journal exceptions | Posted journal lines checked for invalid amounts, missing accounts, fewer than two lines, or unbalanced totals | Useful integrity signal; it is not a complete audit of account classification or source-document validity. |
| Financial position | `company_settings.finance_account_mappings`, account balances, and posted movements | Mapping logic avoids allocating a nonzero Head Office opening balance to a restaurant. Actual stored mapping values were not inspected, so mapping completeness is not certified. |
| Workforce | `employees`, `hr_leaves`, and the synthetic HR marker | The dashboard does not query payroll amounts; approved payroll affects P&L only after posting. Department classification uses text matching and defaults unknown departments to Store. |

## E. Financial reconciliation

### Read-only production sample

The sample covers **2026-10-24 to 2026-10-30 inclusive**, using Bahrain business date 2026-10-30. It was produced by read-only aggregate queries against the Neon production branch. The P&L sample used the same posted status, account-type sign convention, and year-end closing exclusions as the dashboard.

| Reconciliation step | Result |
|---|---:|
| Eight canonical restaurant outlets: posted revenue | BHD 4,182.095 |
| Eight outlets: COGS | BHD 1,254.931 |
| Eight outlets: gross profit | BHD 2,927.164 |
| Eight outlets: operating expenses | BHD 10,600.000 |
| Eight outlets: net profit | BHD -7,672.836 |
| Head Office posted revenue | BHD 100,000.000 |
| Head Office source records | 2 posted journal vouchers (`JV`); 0 served POS orders |
| All-location revenue shown by the dashboard formula | BHD 104,182.095 |
| All-location gross profit | BHD 102,927.164 |
| All-location net profit | BHD 92,327.164 |
| Served POS order count | 300 |
| Served POS `orders.amount` total | BHD 4,590.695 |
| POS orders with linked posted finance event | 300 / 300 |
| Malformed amount fields in sampled posted P&L lines | 0 |

### Interpretation and limitations

- The two Head Office journal vouchers explain the gap between the restaurant-only posted revenue and the all-location revenue. They are **not assigned to any of the eight restaurant locations**, but are included in the all-location summary by design.
- The outlet-only gross margin is close to 70% for this period. Outlet-only net profit is negative because posted operating expenses total BHD 10,600. The audit did not determine whether those expenses are payroll, rent, demo adjustments, or another category. It would be unsafe to relabel them without source evidence.
- The BHD 408.600 difference between POS order amounts and posted outlet revenue has not been decomposed from per-order tax/service-charge snapshots. The posting code distinguishes net sales, VAT liability, and service-charge revenue, so equality of `orders.amount` and P&L revenue is not expected in all cases.
- The audit did not inspect the two vouchers’ descriptions, account IDs, approvals, or source documents. Finance must confirm their purpose, date, account type, and branch before any correction or allocation.

## F. Date and filter audit

- Presets use the `Asia/Bahrain` business date. Last 7 days is today plus the prior six days; This week starts Monday; This month begins on the first; This year begins January 1; Financial year begins April 1.
- Comparison ranges are generated as prior equivalent periods. The dashboard sends the selected location, period, and comparison dates to the API.
- Production reporting has a hard lower bound of **2026-10-01** for order counts. In the Executive Overview route, the `orders` query applies this cutoff, while `readPostedPnlRows` does not. Therefore, custom periods before 2026-10-01 can show posted P&L while order counts are suppressed by the cutoff. The note explains the order cutoff but does not state that P&L may use a wider date range.
- In the current production sample, no legacy outlet aliases appeared in journal branch labels. The code still has a future consistency risk because this route scopes exact outlet names, while the shared outlet helper lists recognized aliases.
- Custom comparison display text is calculated with `comparisonLabel(preset, false)`. For a custom date range, this can display the generic prior-period label rather than explicitly identifying a custom comparison. This is a labeling issue, not a calculation error.
- Floor Status and workforce/table/inventory/alerts are current snapshots. They are not historically reconstructed when a user changes the selected period.

## G. Security and permission-boundary register

This section is a defensive review of existing authorization and returned data; no access attempts or role changes were performed.

| Severity | Finding | Evidence and impact | Recommended direction |
|---|---|---|---|
| **Medium — role wiring** | Executive page access and API access use different permission keys. | The UI checks `/dashboard` / `executiveDashboard`; the API route is `/analytics/executive-overview`, which is assigned the `analytics` permission. A least-privilege user granted only Executive Dashboard can see the page route but fail to load its data. | Align the API authorization rule with a dedicated Executive Dashboard permission or explicitly document and grant the required Analytics permission. Add a role test for dashboard-only access. |
| **Medium — least privilege** | Analytics-authorized users receive Finance review and journal-exception details in the Executive Overview response. | The endpoint is protected by the Analytics path permission, but its response includes finance posting-review reasons/source references and journal-exception descriptions. Hiding Posting Reviews in local storage only hides the UI; it does not remove those fields from the API response. | Separate summary counts from Finance-only details or enforce a Finance permission before returning those records. |
| **Medium — employee privacy** | The Analytics response includes a workforce nationality breakdown. | `employees.nationality` is aggregated and shown in Workforce Overview without a minimum group-size threshold. Small branch counts may make individuals inferable. | Restrict this breakdown to HR-authorized users or suppress small groups; review business need and privacy policy. |
| **Low — outlet scoping consistency** | Exact-name scope can omit legacy alias rows for a selected outlet. | Executive Overview uses canonical outlet strings directly; shared alias mappings are not applied in its P&L/order queries. This is a data omission risk rather than cross-branch disclosure. | Normalize branch names consistently before filtering and test each recognized alias against outlet-level totals. |

### Positive controls observed

- Staff authentication and active-account checks run before staff API routes.
- Analytics routes require a module permission and the Executive Overview validates date ranges and granularity.
- The Executive Overview enforces permitted outlet selections and scopes its main data queries.
- No unauthenticated access path was identified in the inspected route wiring. This was a static/read-only review, not a penetration test.
- Neon metadata listed one primary/default production branch and reported its `protected` flag as false. Backup, restore, deletion-protection, and recovery procedures were not tested; the flag’s operational consequences were not inferred here.

## H. Performance findings

### Observed runtime sample

Existing API logs for the running preview showed no 5xx responses in the sampled dashboard traffic:

| Endpoint | Requests | Statuses | Median response time | Maximum |
|---|---:|---|---:|---:|
| Executive Overview | 23 | 2 × 200; 21 × 304 | 1,051 ms | 1,397 ms |
| Floor tables | 23 | 23 × 200 | 498 ms | 550 ms |

Browser console logs contained Vite connection messages and no reported browser errors. This is ordinary observed traffic, not a load test.

### Bottlenecks and risks

1. Each Executive Overview request runs four separate posted-P&L reads (selected period, comparison, today, yesterday). Each query expands JSON journal lines and joins accounts. The route then launches ten more data queries concurrently. This repeats work even when today/yesterday fall inside the selected period.
2. The generated dashboard query uses `customFetch`, which does not set `cache: "no-store"` by default. The API logs show frequent 304 responses, but those responses still take about one second; server-side query work is not being avoided. The separate lightweight API helper has a no-store option but the Executive Overview uses the generated hook.
3. Date ranges up to ten years are accepted. Large ranges can expand many journal-line arrays and produce long trends; no production load test or query-plan analysis was run.
4. Floor Status is a separate request with its own 60-second refresh and location selector, so it adds latency and may not reflect the main dashboard’s selected outlet.

No database indexes, query plans, caching policy, or request concurrency changes were tested or changed.

## I. Tests and evidence

### Executed

- `node artifacts/api-server/tests/run-executive-dashboard.mjs`: **9 passed, 0 failed**. These cover P&L signs/formulas, negative revenue preservation, zero-filled trend data, date range validity, comparison ranges, branch totals, and empty/prior-only locations.
- Two production database queries using `SELECT` only, against the Neon production branch, returned aggregate data for the period and validated the totals in Section E.
- Reviewed existing API logs: no Executive Overview or floor-table 5xx responses in the sample; observed response times are listed in Section H.
- Reviewed browser console logs: no reported UI errors in the available log sample.
- Confirmed the current preview configuration is production-backed. No database URL, credential, or secret value was displayed or copied.

### Not executed

- No writes, transaction tests, seeders, migrations, schema changes, or production data corrections.
- No full authenticated UI walkthrough or role-by-role API test.
- No production load test, `EXPLAIN ANALYZE`, or repeated endpoint benchmark.
- No detailed account-mapping, payroll-record, inventory-value recomputation, or per-order VAT/service-charge audit.
- No development-versus-production database comparison; the live preview currently uses production.

## J. Prioritized remediation roadmap

These are recommendations only. No follow-up task was created and no change was applied.

| Priority | Work | Dependency / risk | Acceptance criteria |
|---|---|---|---|
| **P0** | Finance review of the two Head Office JV revenue entries totaling BHD 100,000 in the sampled period. Decide whether they are legitimate corporate revenue, misdated, misclassified, or incorrectly attributed. | Requires voucher/source-document review and Finance approval. Do not allocate or edit them based only on dashboard expectations. | Each voucher has an approved business purpose, correct date, account classification, and branch treatment. All-location totals reconcile to the intended reporting policy; outlet-only totals remain separate. |
| **P1** | Align Executive Dashboard page permission with the Executive Overview API permission. | Requires an explicit role policy decision; changing the wrong permission can expose data or block users. | A user with only the intended Executive Dashboard grant can load permitted dashboard data and cannot retrieve unrelated Analytics/Finance details. |
| **P1** | Split the executive summary endpoint’s data by authorization sensitivity. | Decide whether finance review details and workforce nationality belong in an executive role. | Analytics-only users receive only approved aggregates; Finance/HR details are protected by their intended module grants. |
| **P1** | Make the cutoff semantics consistent and visible across P&L, orders, comparisons, and custom ranges. | Finance must confirm whether posted P&L before 2026-10-01 should be included. | For any selected range, the displayed data notes clearly state each metric’s cutoff; regression tests cover ranges spanning and preceding the cutoff. |
| **P2** | Normalize legacy branch aliases for outlet-scoped queries. | Requires confirmation that each alias maps to the named outlet; do not infer ambiguous mappings. | Each approved alias is counted exactly once in the correct outlet and no other outlet; outlet totals reconcile to All Locations after separately showing support branches. |
| **P2** | Reconcile posted payroll completeness and expense classification for all eight outlets. | Requires approved payroll records and Finance-account mapping review; do not infer payroll from the expense total. | Approved payroll is posted once to the configured expense/payable accounts; net profit reflects it, gross profit changes only if a cost is explicitly classified as COGS. |
| **P2** | Reduce repeated P&L work and review cache behavior. | Measure query plans and endpoint timing in a safe environment before changing caches or aggregation strategy. | Dashboard data remains fresh; repeat requests avoid unnecessary work; tests prove all KPI totals still reconcile across dates/outlets. |
| **P3** | Clarify snapshot labels and custom comparison copy. | Low risk; presentation-only after data semantics are settled. | Live tables/workforce/inventory/alerts are clearly marked as snapshots; custom comparison labels match the chosen range. |

## K. Final verdict

**Verdict: Functionally available, calculation logic verified, but financially incomplete for restaurant-only interpretation until the Head Office revenue is confirmed.**

The Executive Overview correctly derives P&L totals from posted journal entries and account types; it does not fabricate positive values. The sampled production calculation is arithmetically consistent. However, two Head Office journal vouchers add BHD 100,000 to all-location revenue and profit without restaurant orders, while the eight restaurants themselves show a BHD 7,672.836 net loss in the same seven-day period. This makes the all-location result unsuitable as a restaurant-only performance measure without a Finance-approved reporting treatment.

Access-control wiring, cutoff consistency, alias handling, payroll completeness, and repeated query work also need review. This report records findings only. No code, configuration, role, or production data was changed.

### Source references

- Dashboard data orchestration and widgets: `artifacts/restaurant-management/src/pages/dashboard.tsx`
- KPI and summary cards: `artifacts/restaurant-management/src/components/dashboard/kpi-row.tsx`, `quick-summary.tsx`
- Date filters and ranges: `artifacts/restaurant-management/src/components/dashboard/filters.tsx`, `artifacts/restaurant-management/src/lib/dashboard-date-ranges.ts`
- Executive API and source queries: `artifacts/api-server/src/routes/analytics.ts`
- P&L calculations: `artifacts/api-server/src/lib/executive-overview-metrics.ts`
- Reporting cutoff: `artifacts/api-server/src/lib/reporting-start-date.ts`
- Access checks: `artifacts/api-server/src/middlewares/authorization.ts`, `artifacts/api-server/src/routes/index.ts`
- POS accounting rules: `artifacts/api-server/src/lib/finance-posting.ts`, `artifacts/api-server/src/lib/pos-consumption.ts`
- Outlet aliases: `artifacts/api-server/src/lib/outlets.ts`
- Calculation tests: `artifacts/api-server/tests/executive-overview-metrics.test.ts`
