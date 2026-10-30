# User Credentials & Module Access Audit

## Section 1 — Cover Page

| Report details | Value |
|---|---|
| Project | Hotel management website |
| Generated | 30 October 2026 |
| Environment inspected | Neon production branch, database `neondb` |
| Classification | Internal — Restricted |
| Audit mode | Read-only |

> **Privacy note:** This report uses pseudonymous account references (`A01`–`A15`). It does not include names, user IDs, usernames, email addresses, phone numbers, password hashes, or authentication secrets. No password was retrieved or tested.

## Table of contents

1. Cover page
2. Executive summary
3. Complete user register
4. Roles and responsibilities
5. Module and submodule inventory
6. User-to-module access matrix
7. Sensitive module permissions
8. Authentication status
9. Security findings
10. Recommendations
11. Limitations and verification status
12. Final summary

## Section 2 — Executive Summary

| Measure | Finding |
|---|---:|
| Staff accounts in the inspected application table | 15 |
| Active / inactive / other-status accounts | 15 / 0 / 0 |
| Accounts without a role | 0 |
| Role records | 11 |
| System / custom roles | 8 / 3 |
| Permission categories | 13 |
| Declared frontend route patterns | 99, including login, public, and redirect routes |
| Accounts with all-outlet scope | 8 |
| Accounts with limited outlet scope | 7 |
| Accounts with a stored username and password hash | 15 |
| Accounts with a recorded last-login timestamp | 15 |
| Confirmed access-control findings | 5 |

The inspected staff sign-in is local username/password authentication with a signed, HTTP-only session cookie. Having a stored password hash and last-login timestamp does **not** prove that a password is known, valid, or usable; no credentials were tested.

Every account currently has an explicit per-user page-access list. Effective permissions therefore do not simply equal the role’s stored module booleans. Twelve of the 15 accounts differ from their role template in at least one module group. This may reflect intentional individual grants, but the database does not record whether each grant is inherited, customized, or approved.

The most important risk is that backend authorization converts a grant to one child page into access to the whole API module. Outlet filtering is also applied to responses rather than being guaranteed at every database query, so unlabelled records and aggregate values may not receive outlet-level filtering.

### Environment and data handling

The database target was confirmed with a read-only query as `neondb` on the Neon branch named `production`. All audit SQL statements were `SELECT` queries. No users, roles, permissions, or database records were changed by the audit.

Separately, before this audit began, the preview API was switched to production mode at the user’s request and restarted. Its startup calls existing schema-ensure functions; this report does not claim that those startup guards made no schema changes. The audit queries themselves made no schema or data changes.

## Section 3 — Complete User Register

The pseudonymous register below is sorted by an internal sequence generated for this report; these labels are not database user IDs.

| Account | Assigned role | Status | Outlet scope | Login/profile evidence |
|---|---|---|---|---|
| A01 | Super Admin | Active | All 8 | Username, password hash, and last-login timestamp recorded |
| A02 | General Manager | Active | All 8 | Username, password hash, and last-login timestamp recorded |
| A03 | Branch Manager | Active | Limited to 3 | Username, password hash, and last-login timestamp recorded |
| A04 | Branch Manager | Active | Limited to 3 | Username, password hash, and last-login timestamp recorded |
| A05 | Branch Manager | Active | Limited to 2 | Username, password hash, and last-login timestamp recorded |
| A06 | Accountant | Active | All 8 | Username, password hash, and last-login timestamp recorded |
| A07 | HR Manager | Active | All 8 | Username, password hash, and last-login timestamp recorded |
| A08 | Cashier | Active | Limited to 3 | Username, password hash, and last-login timestamp recorded |
| A09 | Cashier | Active | Limited to 3 | Username, password hash, and last-login timestamp recorded |
| A10 | Kitchen Staff | Active | Limited to 2 | Username, password hash, and last-login timestamp recorded |
| A11 | Delivery Staff | Active | All 8 | Username, password hash, and last-login timestamp recorded |
| A12 | Cashier | Active | Limited to 1 | Username, password hash, and last-login timestamp recorded |
| A13 | Procurement Manager | Active | All 8 | Username and password hash recorded; email, phone, and department not recorded |
| A14 | POS Executive | Active | All 8 | Username and password hash recorded; email, phone, and department not recorded |
| A15 | Executive Overview | Active | All 8 | Username and password hash recorded; email, phone, and department not recorded |

**Register notes**

- All 15 rows have a role, an active status, a username, a non-empty password hash, and a last-login timestamp.
- Three accounts have no email, phone, or department value. Email and phone are not required for the local username-based login path.
- The schema does not record email verification, phone verification, MFA enrollment per account, password-reset status, or a separate lockout/suspension state.
- The account schema has one role field and no additional-role relationship. No account-without-role or multi-role record was found.
- There is no reliable test/demo-account flag. The audit therefore does not classify any account as a test or demo account.
- No service-account type was present in the staff account table. External integration service principals were not inventoried.

## Section 4 — Roles and Responsibilities

The role descriptions below are the stored descriptions where present. “Template modules” are stored role-level booleans, not a claim that every assigned user currently has exactly those effective permissions.

| Role | Actual users | Stored count | Template modules enabled | Description/status |
|---|---:|---:|---|---|
| Accountant | 1 | 1 | Finance, Reports, Analytics, Inventory, Procurement | System role |
| Branch Manager | 3 | 3 | POS, Menu, Inventory, Procurement, HR, CRM, Delivery, Reports | System role |
| Cashier | 3 | 3 | POS, CRM | System role |
| Delivery Staff | 1 | 1 | Delivery | System role |
| Executive Overview | 1 | 0 | None; `executiveDashboard` is false | Custom role; description blank |
| General Manager | 1 | 1 | POS, Menu, Inventory, Finance, Procurement, Analytics, HR, Delivery, CRM, Administration, Reports | System role |
| HR Manager | 1 | 1 | HR, CRM | System role |
| Kitchen Staff | 1 | 1 | Inventory | System role |
| POS Executive | 1 | 0 | POS | Custom role; description blank |
| Procurement Manager | 1 | 0 | Procurement | Custom role; description blank |
| Super Admin | 1 | 1 | All stored module flags; application-level bypass | System role |

All 11 roles have at least one assigned account. The stored `user_count` is stale for three custom roles: Executive Overview, POS Executive, and Procurement Manager each report zero while one account is actually assigned.

All current accounts have a non-null `module_access` list. The runtime uses that list instead of role booleans for non-Super-Admin users. Role edits update the role record but do not recalculate existing per-user module lists. The database does not retain permission provenance (inherited versus administrator override).

## Section 5 — Module and Submodule Inventory

The application declares 99 frontend route patterns. The following is the discoverable page inventory grouped by product area; paths are included to make route coverage auditable.

| Area | Pages and route paths |
|---|---|
| Executive and role dashboards | Executive Dashboard `/dashboard`; Operations Dashboard `/dashboard/operations`; Role Dashboards `/dashboard/roles` |
| Restaurant Operations | POS Terminal `/pos-terminal`; Menu Management `/pos`; Table Management `/tables`; E-Invoices `/invoicing/invoices`; Quotations `/invoicing/quotations`; Sales Returns `/invoicing/sales-returns`; Back Office Invoice `/invoicing/back-office-invoice`; QR Ordering `/qr-ordering`; Kitchen Display System `/kds` |
| Inventory & Warehouse | Recipe Management `/inventory/recipes`; Inventory Management `/inventory`; Warehouse Management `/warehouse`; Stock Transfers `/inventory/stock-transfers`; Stock Adjustments `/inventory/stock-adjustments`; Wastage `/inventory/wastage` |
| Production | Production Entries `/production/entries` |
| Purchase / Procurement | Suppliers `/procurement/vendors`; Purchase Requests `/procurement/requests`; Purchase Orders `/procurement/orders`; Vendor Invoice Register `/procurement/purchase-entry`; Goods Receiving `/procurement/receiving`; Goods Receiving Returns `/procurement/receiving-return`; Vendor Payments `/procurement/vendor-payments`; Purchase Returns `/procurement/purchase-returns`; Supplier Activity `/procurement/supplier-activity`; Payable, Receipt, Order, and Supplier reports under `/procurement/reports/*` |
| Accounts & Finance | Chart of Accounts `/finance/chart-of-accounts`; General Ledger `/finance/general-ledger`; Journal Entries `/finance/journal-entries`; Journal Register `/finance/journal-register`; Trial Balance `/finance/trial-balance`; Profit & Loss `/finance/pnl`; Balance Sheet `/finance/balance-sheet`; Accounts Payable `/finance/payable`; Accounts Receivable `/finance/receivable`; Cash & Bank Ledger `/finance/cash-bank-ledger`; Expenses `/finance/expenses`; Cashier Adjustments `/finance/cashier-adjustment`; Revenue Management `/finance/revenue`; Bank Reconciliation `/finance/bank`; VAT Reports `/finance/vat`; Daily Cash Closing `/finance/cash-closing`; Petty Cash `/finance/petty-cash`; Fixed Assets `/finance/fixed-assets` |
| Sales & Analytics | Sales Reports `/analytics/sales`; Revenue Analytics `/analytics/revenue`; Restaurant Performance `/analytics/performance`; Product Mix `/analytics/product-mix`; Inventory Analytics `/analytics/inventory`; Executive Reports `/analytics/executive` |
| Human Resources | Employees `/hr/employees`; Attendance `/hr/attendance`; Timesheets `/hr/timesheets`; Shifts `/hr/shifts`; Leave `/hr/leaves`; Payroll `/hr/payroll`; Performance `/hr/performance` |
| Delivery Integrations | Integration Settings `/delivery/settings`; Talabat `/delivery/talabat`; Jahez `/delivery/jahez`; Orders `/delivery/orders`; Menu Sync `/delivery/menu-sync`; Analytics `/delivery/analytics` |
| CRM & Loyalty | Customers `/crm/customers`; Loyalty `/crm/loyalty`; Membership `/crm/membership`; Feedback `/crm/feedback` |
| Administration | Approvals `/admin/approvals`; User Management `/admin/users`; Roles & Permissions `/admin/roles`; Activity Logs `/admin/logs`; System Settings `/admin/settings` |
| Reports | Revenue `/reports/revenue`; Orders `/reports/orders`; Tables `/reports/tables`; Inventory `/reports/inventory`; Inventory Ledger `/reports/inventory-ledger`; Stock Valuation `/reports/stock-valuation`; Sales `/reports/sales`; Procurement `/reports/procurement`; HR `/reports/hr`; Financial `/reports/financial` |
| Settings | Company & Branches `/settings/company-branches`; Restaurant Configuration `/settings/restaurant`; Payment Methods `/settings/payments`; Tax & VAT `/settings/tax`; Notifications `/settings/notifications` |
| Public and authentication routes | Login entry `/`; `/login`; `/sign-in/*`; `/sign-up/*`; public customer ordering `/customer-order`; health check `/healthz` |

The application defines 13 permission categories: POS, Menu, Inventory, Procurement, Finance, Analytics, HR, Delivery, CRM, Administration, Reports, Settings, and Executive Dashboard. The frontend also contains special dashboard-route handling that is not represented identically in the backend module permission keys.

## Section 6 — User-to-Module Access Matrix

**Meaning:** `Allowed` means the current backend module-group authorization resolves to that area from the account’s explicit page grants (or Super Admin bypass). `Denied` means no matching module grant was found. This is not a statement that the user can perform every action in that area.

| Account | Role | Status | Outlet scope | POS | Menu | Inventory | Procurement | Finance | Analytics |
|---|---|---|---|---|---|---|---|---|---|
| A01 | Super Admin | Active | All 8 | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed |
| A02 | General Manager | Active | All 8 | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed |
| A03 | Branch Manager | Active | 3 | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed |
| A04 | Branch Manager | Active | 3 | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed |
| A05 | Branch Manager | Active | 2 | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed |
| A06 | Accountant | Active | All 8 | Allowed | Denied | Allowed | Allowed | Allowed | Allowed |
| A07 | HR Manager | Active | All 8 | Denied | Denied | Denied | Denied | Denied | Denied |
| A08 | Cashier | Active | 3 | Allowed | Denied | Denied | Denied | Allowed | Denied |
| A09 | Cashier | Active | 3 | Allowed | Denied | Denied | Denied | Allowed | Denied |
| A10 | Kitchen Staff | Active | 2 | Allowed | Denied | Allowed | Denied | Denied | Denied |
| A11 | Delivery Staff | Active | All 8 | Denied | Denied | Denied | Denied | Denied | Denied |
| A12 | Cashier | Active | 1 | Allowed | Denied | Denied | Denied | Allowed | Denied |
| A13 | Procurement Manager | Active | All 8 | Denied | Denied | Allowed | Allowed | Allowed | Allowed |
| A14 | POS Executive | Active | All 8 | Allowed | Denied | Denied | Denied | Denied | Denied |
| A15 | Executive Overview | Active | All 8 | Denied | Denied | Denied | Denied | Denied | Allowed |

| Account | HR | Delivery | CRM | Administration | Reports | Settings | Executive Dashboard |
|---|---|---|---|---|---|---|---|
| A01 | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed |
| A02 | Allowed | Allowed | Allowed | Allowed | Allowed | Denied | Denied |
| A03 | Allowed | Allowed | Allowed | Allowed | Allowed | Denied | Denied |
| A04 | Allowed | Allowed | Allowed | Allowed | Allowed | Denied | Denied |
| A05 | Allowed | Allowed | Allowed | Allowed | Allowed | Denied | Denied |
| A06 | Denied | Denied | Denied | Allowed | Allowed | Denied | Denied |
| A07 | Allowed | Denied | Denied | Denied | Allowed | Denied | Denied |
| A08 | Denied | Denied | Denied | Denied | Denied | Denied | Denied |
| A09 | Denied | Denied | Denied | Denied | Denied | Denied | Denied |
| A10 | Denied | Denied | Denied | Denied | Denied | Denied | Denied |
| A11 | Denied | Allowed | Allowed | Denied | Denied | Denied | Denied |
| A12 | Denied | Denied | Denied | Denied | Denied | Denied | Denied |
| A13 | Denied | Denied | Denied | Denied | Allowed | Denied | Denied |
| A14 | Denied | Denied | Denied | Denied | Denied | Denied | Denied |
| A15 | Denied | Denied | Denied | Denied | Denied | Allowed | Allowed |

### Action-level permissions

The global role model stores module booleans and per-user page paths; it does not define per-user `View`, `Create`, `Edit`, `Delete`, `Approve`, or `Export` permission flags. For those action columns the correct status is **Not Defined**, not automatically Allowed or Denied. Specific business workflows may apply separate approval or posting checks.

## Section 7 — Sensitive Module Permissions

| Area | Current model | Audit assessment |
|---|---|---|
| Executive Dashboard | Frontend page grant is `/dashboard`; its reporting APIs are under analytics authorization. | A user granted only the dashboard page may render the page but fail to load its analytics-backed data. |
| Accounts & Finance | Finance is a module-level API permission; user records hold page-level paths. | A finance child-page grant can satisfy the broader backend Finance permission. This does not preserve the same fine-grained boundary as the sidebar. |
| User and role administration | Administration is a module-level permission; Super Admin bypasses module permissions. | A child page under Administration can satisfy the backend-wide Administration check. Apply explicit action/page checks on the server. |
| Financial reports and exports | Report and Finance module checks are distinct; action-level export permission is not modeled centrally. | Report visibility does not establish a separate export authorization policy. Verify each export route independently before relying on role-level restrictions. |
| Payment/refund operations | POS/invoicing APIs are guarded by their module group and domain-specific validation. | No password or refund test was performed. Action-level authorization is not represented as a global RBAC matrix. |
| Outlet/property access | User records contain a branch and optional outlet list; the backend has shared branch-scope middleware. | Scope is not guaranteed at the SQL query boundary for every route; unlabelled response rows and aggregates may bypass response filtering. |

## Section 8 — Authentication Status

| Control | Observed status |
|---|---|
| Staff authentication provider | Local username/password in the application’s staff login route |
| Password-based login | Implemented; existing credentials were not tested |
| Password storage | Non-empty password hash recorded for all 15 accounts; hashes were not retrieved or exported |
| Account status check | Login and authenticated requests reject records whose status is not `Active` |
| Session | Signed server session; cookie is HTTP-only, SameSite=Lax, Secure in production; eight-hour expiry |
| Email verification | Not recorded in the staff-user schema |
| Phone verification | Not recorded in the staff-user schema |
| Per-user MFA enrollment | Not recorded |
| Global 2FA setting | Stored setting is `false`; the inspected login route does not perform an MFA challenge |
| Login lockout settings | `maxLoginAttempts=5` and `lockoutDuration=15` are stored settings; the inspected login flow has no corresponding failed-attempt counter or lockout enforcement |
| Password policy settings | Minimum length is stored as 8; the user create/update route validates password length (8–128 characters). Mixed-case/special-character settings are not enforced in that route |
| Password reset status | Not recorded; reset flow was not triggered |
| Last login | Timestamp field populated for all 15; timestamps were not included in this report |
| External identity provider | The staff authentication path inspected is local. A separate identity-provider directory was not queried, so any external accounts are outside this inventory |

## Section 9 — Security Findings

| Finding | Issue and evidence | Severity | Recommended action |
|---|---|---|---|
| F-01 | **Page grants widen to module-wide API access.** Frontend page checks compare explicit paths, while backend authorization treats any descendant path under a module prefix as satisfying that whole module’s API permission. A narrowly granted child page therefore does not provide a narrow backend boundary. | High | Enforce the exact required page or action permission on each API route; add regression tests for a user with only one child-page grant. |
| F-02 | **Outlet scoping is not uniformly enforced at query time.** Shared middleware validates requested outlet values, then recursively filters responses only when returned objects contain a `branch` or `location` field. Scalar totals, aggregate values, and branchless records are not removed by that response filter. | High | Apply authorized outlet lists in each database query and aggregate; test both detail rows and totals for one-outlet users. |
| F-03 | **Role templates and effective per-user access diverge.** All 15 users have explicit `module_access` arrays, which take precedence over role booleans. Twelve accounts differ from their role template in at least one module group. Role permission updates modify the role record but do not synchronize existing user page lists; provenance for these differences is not stored. | Medium | Review intended exceptions; record grant source; define whether role edits propagate; provide an auditable reconciliation and revocation path. |
| F-04 | **Configured authentication controls are not enforced by the inspected login flow.** The stored settings advertise attempt limits, lockout duration, and a 2FA toggle. The login handler checks username/password and account status but does not apply a failed-attempt counter, lockout, or MFA challenge. | Medium | Implement and test rate limiting/lockout and MFA or remove misleading controls until enforced. |
| F-05 | **Dashboard page access and dashboard data authorization differ.** The frontend allows the Executive Dashboard route using a separate page grant, while the dashboard data APIs use Analytics module authorization. The frontend also exempts the role and operations dashboard routes from its normal explicit-page check. | Medium | Align page and API policies and confirm intended audience for each dashboard. |
| F-06 | **Three role user counts are stale.** The Executive Overview, POS Executive, and Procurement Manager role records each store zero users while one user is assigned. | Low | Derive counts from `admin_users` or update them transactionally when assignments change. |
| F-07 | **Profile and authentication metadata are incomplete.** Three accounts have no email, phone, or department; no verification, MFA enrollment, or test/demo classification fields exist. | Low | Decide which fields are required for operations and lifecycle review; do not infer account type from blank values. |

No vulnerability was exploited. Findings are based on static implementation evidence and read-only database summaries. “High” identifies an access-control design risk, not evidence that an unauthorized person used it.

## Section 10 — Recommendations

1. **Critical authorization issues**
   - Change backend permission checks from broad module-prefix matching to exact route/action permission checks.
   - Apply outlet constraints in SQL before row selection, pagination, and aggregation.
   - Add regression coverage for finance, admin, report, and analytics APIs under single-page and single-outlet accounts.
2. **Excessive administrative access**
   - Review the effective access matrix against the intended job duties, especially the broad module access derived from child-page grants.
   - Keep Super Admin as a small, reviewed break-glass population.
3. **Missing or conflicting permissions**
   - Decide whether user page grants are overrides or inherited role grants.
   - Store grant provenance and synchronize or explicitly preserve overrides when a role changes.
   - Reconcile the three stale `user_count` values.
4. **Authentication and account lifecycle**
   - Enforce login throttling/lockout and MFA if the settings are presented as active controls.
   - Add auditable password-reset and account-recovery processes without exposing existing credentials.
   - Define lifecycle states and review stale accounts; no inactive accounts were present to test.
5. **Module-level access**
   - Keep UI navigation checks and backend authorization rules aligned.
   - Model `View`, `Create`, `Edit`, `Delete`, `Approve`, and `Export` separately where those distinctions are required.
6. **Property and department isolation**
   - Verify outlet assignment at every data access and mutation boundary.
   - Include branch tests for scalar summaries, paginated datasets, and records with legacy or missing branch labels.
7. **Monitoring and periodic reviews**
   - Retain a reliable audit trail for role changes, individual overrides, outlet changes, account status, and access decisions.
   - Schedule access reviews and alert on changes to high-privilege grants.

## Section 11 — Limitations and Verification Status

| Check | Result |
|---|---|
| Production database environment | Confirmed as Neon `neondb`, branch `production`, by read-only database query |
| User and role counts | Queried read-only from `admin_users` and `admin_roles` |
| Per-account access matrix | Derived from explicit module paths and the inspected authorization implementation; account labels are pseudonymous |
| Password correctness | Not verified; no password was read, tested, or reset |
| MFA enrollment | Not recorded per account; global setting is false |
| External identity-provider users | Not enumerated; only the application’s local staff account system was inspected |
| Test/demo account classification | Not verifiable; there is no corresponding user-table flag |
| Live endpoint authorization test | Not performed; no sessions were forged and no permission was bypassed |
| Actions such as export, refund, approval | No end-to-end action tests were run; action-specific rules require route-by-route review |
| Database changes by audit queries | None; every audit SQL statement was `SELECT` |
| Application startup schema guards | The preview restart occurred before this audit and invokes existing schema-ensure functions; their possible effects were not independently measured in this report |

The frontend source declares 99 distinct route patterns, including public/authentication and redirect routes. Backend routes are mounted behind staff authentication, module authorization, and branch-scope middleware, except for health, login, and public customer-ordering routes registered before those guards.

## Section 12 — Final Summary

The application has 15 discoverable local staff accounts across 11 roles, with all accounts marked active and all having a stored password hash. That does not independently establish that all accounts can authenticate. The role and user records contain no per-account verification or MFA enrollment status.

The current design combines role-level module booleans with per-user page lists. The page lists are populated for every current account and often differ from the role template. In addition, backend prefix matching can widen a child-page grant to a full API module, and branch-level response filtering is not sufficient for aggregate or branchless data. These should be reviewed before treating per-page access controls as a strong security boundary.

**Audit conclusion:** the account inventory is complete for the local `admin_users` table in the inspected production database, but it is not a complete inventory of external identity-provider accounts or integration service principals. The access-control implementation has confirmed high-priority gaps. No fixes or access changes were made as part of this audit.
