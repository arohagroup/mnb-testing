---
name: Development demo dataset policy
description: Approved isolation, labelling, preservation and accounting constraints for RMS demo resets.
---

The user states that all current application data is dummy data and there is no live business data. The user earlier approved replacing the journal investigation with an isolated development demo reset. Neither statement is blanket permission for future resets, production-target writes, fabricated accountant confirmation, or corrections to historical financial records.

**Why:** The user described the current dataset as dummy data, explicitly chose “Proceed with development demo reset,” and later reiterated “There is no live data. All are dummy.”

**How to apply:** Keep resets manual, separately approved, backed up and restore-verified. Preserve schema, authentication, permissions and module settings. Keep synthetic provenance internally and confined to local development; for the client demo, do not add visible DEMO badges or banners unless the user asks. Do not use synthetic values as real business performance or change KPI formulas to target balances. Preserve the production reporting cutoff.

**Why:** The user clarified that the client knows the data is synthetic and asked not to display DEMO badges.

## Empty-chart rebuilding boundary

Do not undo the user's approved clean-chart reset through automatic seeds, backup restoration, or rebuilding finance mappings from old payloads. Inventory item quantities were intentionally retained as current snapshots while their related opening and finance history was removed.

**Why:** On 2026-11-07, the user requested an empty Chart of Accounts, said replacement accounts would be added later, and explicitly approved deleting the linked accounting sources while retaining selected unrelated operational records and stock quantities.

**How to apply:** Wait for explicit replacement-chart and mapping instructions. Establish any new inventory opening balances through a separately approved workflow, not by recreating deleted history. Preservation statements in the older one-time cleanup sections below are historical and do not override the later authorized reset.

## Temporary demo journal correction

The user explicitly authorized one temporary, synthetic correction in both the current development and production databases so the client demo shows positive revenue. This is not blanket permission to alter production financial records. Preserve the original journals; reconcile or replace the demo corrections against real source transactions before live operations, when the normal finance flow must be followed.

**Why:** The user said these values are only for the client demo and that actual operations should follow real entries and the standard workflow once the project starts.

**How to apply:** Keep this exception scoped to the authorized demo correction. Do not change application functionality or infer permission for further production edits; before go-live, identify and reconcile all temporary synthetic postings and their account-balance effects.

## October 2026 demo margin correction

The user authorized a one-time recost of the explicitly synthetic October 2026 POS costs, paired with the existing August 27 Opening Stock and Opening Balance Equity entries to keep on-hand inventory valuation unchanged. On 2026-10-30, the user explicitly extended the same correction to the eight H26 demo restaurant branches in production and chose to leave all Head Office journals unchanged. The 19 synthetic October payroll drafts were approved and posted as expense/payable accruals in both environments; no payments were recorded. Preserve original values in posting metadata and keep the unresolved Hoora POS valuation review untouched. This permission does not extend to other production records, periods, or real business activity.

**Why:** The user wanted the existing demo data—not KPI code or formulas—to yield realistic gross and net profit for a client presentation, and limited the production update to the eight demo branches after finding substantial Head Office revenue that was not clearly demo-labeled.

**How to apply:** Keep the Head Office journals untouched unless separately reviewed and authorized. Before live operations, reconcile these temporary synthetic cost, opening-stock/equity, and payroll postings against real source records and restore or replace them through the normal accounting workflow.

## One-time opening-stock removal

On 2026-11-03, the user explicitly authorized removing the eight posted August 27 Opening Stock adjustments for the eight restaurant branches and their linked inventory movements, approvals, finance events, and journals. Their stock and account-balance effects were reversed while inventory item master records and unrelated receiving, production, and sales history were preserved. Do not recreate those opening quantities or postings without new authorization.

**Why:** The user requested this specific client-demo cleanup after being told it would reverse stock quantities and financial balances.

**How to apply:** Keep this exception limited to those opening-stock records. Review any synthetic October cost corrections that had been paired with the opening-stock/equity entries before changing them; they are separate records and were not part of this deletion.

## One-time fixed-quantity production stock drafts

On 2026-11-04, the user explicitly changed the production stock basis to 15 units per inventory item and a minimum level of 4 for every item at the eight branches. The user then approved and posted all eight Opening Stock adjustments through the normal workflow. The resulting BHD 23,169.975 debit to branch inventory assets and matching credit to branch Opening Balance Equity are posted; the 15-unit amounts remain estimates, not verified physical counts.

**Why:** The user clarified the exact quantity and minimum after seeing the inventory still at zero, and approved the resulting branch balances after being shown the estimated posting value.

**How to apply:** Treat this as a one-time initialization, not permission to create or post additional stock or to represent these estimates as verified counts. Preserve the posted adjustments and their journals; any further opening-stock changes need separate authorization.

## One-time wastage-entry removal

On 2026-11-03, the user authorized removing one Riffa over-production wastage entry for 12 kg of BISHAWER RICE. It had no matching inventory item, stock movement, approval, finance event, or journal, so only the wastage row was removed; no stock or account balance changed. Preserve other wastage records and do not recreate this entry without new authorization.

**Why:** The user requested removal of this specific client-demo entry and its linked data.

**How to apply:** For any future wastage cleanup, inspect exact source links and item mapping first; do not infer that deleting a wastage row is safe for stock or finance just because this record had no postings.

## One-time posted-ledger and source cleanup

On 2026-11-03, the user approved deleting 39 Posted journals (83 lines), their 25 linked finance events and 10 journal approvals, plus the linked PO-2026-001 and its approval/line, PUR-0001, GRN-2026-001, PC-2026-002, and two receipt stock movements. The shared Neon balances were reversed across 36 accounts. Nineteen payroll source rows, PUR-0002, and GRN-2026-004 were already absent; their posted finance events and journals were removed, but no payroll, employee, or other master rows were deleted. Central Kitchen Spices became 5 kg (Low); Isa Town Spices became 0 kg (Critical). The two Approved journals and their approvals were initially preserved, then separately deleted at the user's request; they had no linked finance events or source records and were not posted, so no balances changed. Five NeedsReview events, chart accounts, branches, and other records remain.

**Why:** The user wanted a clean ledger for a client demo and explicitly approved the shared-database deletion after reviewing its account, stock, and purchase-order effects.

**How to apply:** Do not restore or recreate the deleted posted/approved entries or missing source rows from event payloads. Keep the five NeedsReview events unless the user separately authorizes a new scope.

## One-time Product Mix dataset cleanup

On 2026-11-03, the user approved deleting all 6,200 rows from the standalone Product Mix dataset and the product-mix metrics derived from it in other analytics reports. It had no foreign-key, view, trigger, or finance-event links to operational data. POS orders and lines, menu items, inventory, finance records, and all application code/flows were preserved. The dataset was not reseeded.

**Why:** The user wanted Product Mix and its dependent report figures cleared while keeping all functionality and operational data intact.

**How to apply:** Keep this dataset empty unless the user explicitly approves repopulation. To clear an analytics view, remove only its verified source data; do not delete POS, menu, stock, or finance records merely because a report reads them.

## One-time approval workflow cleanup

On 2026-11-03, the user approved clearing all eight remaining approval records and their two linked pending finance sources, including the petty-cash voucher line. The six active approved suppliers were explicitly preserved in Supplier Master. Neither pending source had a finance posting or journal, so balances did not change. Approval seeding remains disabled.

**Why:** The user wanted the approval workflow cleared while keeping supplier master records.

**How to apply:** Do not restore the removed pending expense or petty-cash voucher, and do not delete approved supplier records solely because their approval history was cleared.

Large atomic demo resets can exhaust PostgreSQL shared lock memory because posting engines acquire distinct transaction advisory locks for each source document.

**Why:** A full-history rehearsal exhausted shared lock memory even though table data itself fit comfortably; its transaction rolled back and original table hashes were verified unchanged.

**How to apply:** Do not weaken normal application concurrency protection or commit partial reset batches. A maintenance-only client may consolidate real advisory locks only while the same transaction write-locks every public table. Keep source uniqueness checks, accounting validation and one atomic commit.
