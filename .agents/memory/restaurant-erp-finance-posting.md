---
name: Restaurant ERP finance posting policy
description: User-approved boundaries for automatic journal creation, retries, and unresolved finance events.
---

Create automatic journals only for new source records or source status transitions finalized after rollout. Do not sweep existing records or create postings because an already-finalized historical row was edited.

Missing mappings, tax splits, valuation, or payment/receipt details remain in `NeedsReview`; never infer an account or accounting treatment. Retrying may rebuild a proposal from current mappings, but it must not invent missing source facts. Keep voucher/gift-card treatment unresolved until its accounting policy is explicit.

Receipt balances are source-specific: back-office `amount_due` is already the remaining balance and is decremented with each receipt, while legacy invoice balances are derived from the total less explicit receipt events. Never subtract receipt events from a back-office balance a second time.

**Why:** The user authorized automation for new finalized activity only, explicitly rejected historical backfill, and preferred review over guessed accounting.

**How to apply:** Bind event creation to create/finalization transitions, keep review events idempotent, capture only the source fields needed to rebuild valid journal lines, preserve unresolved events for staff review, and use each invoice source's established balance semantics.

For new wastage, capture the current branch stock unit/cost and submit a linked approval without deducting stock. Finance approval must post the stock reduction and inventory-loss expense journal atomically. Use the branch's explicitly configured inventory-adjustment loss account rather than inventing a separate account mapping. Preserve unlinked legacy wastage without backfill.

**Why:** The user requested standard linked Inventory & Warehouse flows on the shared production database. Approval-time validation and atomic posting prevent a recorded write-off from changing only stock or only finance, while reusing the existing loss mapping avoids guessing an account.

Inventory-specific branch setup must validate the explicit branch overrides and the controls that inventory actually consumes, not require every inherited global finance field to belong to that branch.

**Why:** Global mappings include unrelated legacy module controls that may remain centrally assigned. A broad branch check on the fully resolved object can reject an otherwise valid inventory setup and tempt unauthorized remapping of other modules.

**How to apply:** Preserve the full settings object, validate it with the normal root validator, then enforce branch ownership/type on inventory, GRNI and interbranch controls only. Keep intentionally shared GRNI valid.

Show a retry only when the captured source has a complete, positive, verified value and a valid active posting account. Review rows should identify the source record, branch/date, value basis, line details, and account issue without exposing the raw posting payload. An unverified POS ingredient cost must display as unavailable, not as a calculated zero; report retry success only after a journal is actually posted.

**Why:** Production review events included zero-value receipts, legacy GRNs without a GRNI snapshot, a group account classified as Other Income, and POS costs with missing recipes. Generic retry controls obscured the actual blockers and could imply that an unposted zero was a valid cost.

**How to apply:** Enrich finance review responses with sanitized source-record details, gate retries on source valuation and account eligibility, return the builder's precise blocker, and keep legacy records out of automatic backfill.
For petty cash, a new expense voucher must be submitted for approval before Finance posts it. A refill is a separate balanced journal transfer: debit the outlet's mapped petty-cash asset and credit its mapped cash/bank source account. Never classify the refill as an expense or backfill existing vouchers.

**Why:** The user chose Finance posting only after approval. Keeping fund transfers separate from expense vouchers preserves the right P&L treatment and an auditable approval trail.

**How to apply:** Require an approved workflow record before posting a new petty-cash voucher; record completed refills through the existing journal-entry approval/posting flow, with the transfer reference and branch-specific accounts.

## Branch accounting policy

Follow the latest [shared chart account policy](branch-scoped-chart-accounts.md): the current shared chart uses one All Branches record per account. Preserve any remaining legacy branch-specific history rather than silently reclassifying it.

**Why:** The user subsequently replaced the chart with shared accounts and explicitly rejected duplicate account records per outlet. This supersedes the earlier separate-account setup without authorizing historical reclassification.

**How to apply:** Configure explicit branch overrides, preserve other branches' mappings and historical journals, and enforce matching-branch or All Branches account eligibility. Missing real petty-cash funding must remain visible rather than being filled with an invented opening balance or transfer.

For branch-filtered financial-position reports, use posted journal movements tagged to each branch instead of showing a Head Office account's full balance at every outlet. Assign an opening balance only to the account's own branch; if it cannot be attributed, show the amount as unavailable.

**Why:** A shared Head Office receivable balance was appearing as an outlet balance, although the related journal activity belonged only to Head Office.

**How to apply:** Keep the consolidated report based on full account balances. For a location view, aggregate that location's posted movements, retain only its own account opening balance, and flag branch-mismatched mappings or negative petty cash without inventing funding.

## Analytics revenue definitions

Use posted journal revenue for dated revenue totals and trends in Executive Overview, Revenue Analytics, Sales Reports, Restaurant Performance, and Executive Reports. Keep POS order counts and average POS order value as operational gross-POS measures, and label them so users do not confuse them with posted revenue.

**Why:** The user chose posted revenue in Revenue Analytics to match Executive Overview, while preserving gross POS order metrics as a separate operational measure.

**How to apply:** Reuse the established posted-P&L calculation for dated revenue cards, charts, and restaurant-location totals across reports; keep POS-derived order and average-value metrics explicitly labeled.

For expenses, payment method describes how payment is made, not whether it has been paid, and is entered only in the payment step after approval. Approval always posts Dr Expense / Cr the configured Accounts Payable control. Recording payment later posts a linked journal Dr that same AP account / Cr its selected mapped Cash or Bank account. Preserve payment date, reference, destination, and actor; do not infer or backfill legacy payment status.

**Why:** The user explicitly required unpaid expenses to remain in Accounts Payable and paid expenses to clear AP through a separate, auditable payment entry.

**How to apply:** Submit new expenses as Unpaid without a payment method; validate payment destination against active branch-compatible asset accounts only when recording payment; keep payment posting idempotent and linked to the expense; leave historical payment status unverified unless source evidence is provided.

For automatic journals, use standard voucher codes based on the accounting event: accruals and adjustments JV, cash payments PV, bank payments BPV, cash receipts RV, bank/card receipts BRV, and returns CN. For legacy auto-posted records, derive the effective voucher type from the linked source for ledger display and filtering; do not rewrite posted history without explicit approval.

**Why:** The user selected standard voucher codes instead of source-specific labels and required the General Ledger type filter to agree with the displayed type.

**How to apply:** Assign the code when creating new auto journals; retain the source category separately. When showing legacy rows, expose the stored type in the detail view if it differs from the effective source-derived type.

For new cash and petty-cash payments, validate the selected outlet's posted ledger funds within the posting transaction and preserve later posted commitments. Do not let a shared account balance or another outlet fund a cash debit. Require supported source workflows for cash inflows and outflows; do not use a balancing journal as evidence of funding.

**Why:** The user approved forward-looking cash safeguards after review found branch cash deficits caused by unsupported or mismatched activity. Historical journals must remain unchanged.

**How to apply:** Lock accounts before checking cash, calculate available funds from posted branch movements, and keep deposits, receipts, handovers, and payment source records linked and auditable.