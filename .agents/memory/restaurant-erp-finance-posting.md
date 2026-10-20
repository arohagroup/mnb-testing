---
name: Restaurant ERP finance posting policy
description: User-approved boundaries for automatic journal creation, retries, and unresolved finance events.
---

Create automatic journals only for new source records or source status transitions finalized after rollout. Do not sweep existing records or create postings because an already-finalized historical row was edited.

Missing mappings, tax splits, valuation, or payment/receipt details remain in `NeedsReview`; never infer an account or accounting treatment. Retrying may rebuild a proposal from current mappings, but it must not invent missing source facts. Keep voucher/gift-card treatment unresolved until its accounting policy is explicit.

Receipt balances are source-specific: back-office `amount_due` is already the remaining balance and is decremented with each receipt, while legacy invoice balances are derived from the total less explicit receipt events. Never subtract receipt events from a back-office balance a second time.

**Why:** The user authorized automation for new finalized activity only, explicitly rejected historical backfill, and preferred review over guessed accounting.

**How to apply:** Bind event creation to create/finalization transitions, keep review events idempotent, capture only the source fields needed to rebuild valid journal lines, preserve unresolved events for staff review, and use each invoice source's established balance semantics.