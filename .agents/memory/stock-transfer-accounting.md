---
name: Branch stock transfer accounting
description: Accounting and data-safety decisions for inventory transfers between restaurant branches.
---

**Rule:** A Draft transfer changes nothing. Dispatch atomically reduces the sending branch stock and posts Dr inter-branch receivable / Cr sending-branch inventory. Receipt atomically adds destination stock and posts Dr destination inventory / Cr inter-branch payable. Use branch-specific mappings. If the receiving branch's weighted-average value changes at BHD 0.001 precision, post the difference to that branch's inventory adjustment gain or loss account. Keep stock, transfer status, journal, account balances, and posting event in one transaction.

**Why:** A partial or inferred transfer can make physical stock disagree with the ledger; per-branch accounts preserve the origin and destination balances, and explicit rounding postings keep the stock valuation aligned.

**How to apply:** Require an existing matching item at both locations, recompute the source value at dispatch, and recalculate destination weighted-average cost at receipt. Stop for missing stock, valuation, or mappings instead of guessing. Do not retroactively post legacy transfers. The user has prohibited production database or data changes unless they explicitly authorize them; make approved setup changes in development only.
