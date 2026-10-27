---
name: Development demo dataset policy
description: Approved isolation, labelling, preservation and accounting constraints for RMS demo resets.
---

The user approved replacing the journal investigation with an isolated development demo reset. This is not permission to reset production, fabricate accountant confirmation, or correct live financial records.

**Why:** The user described the current dataset as dummy data and explicitly chose “Proceed with development demo reset.”

**How to apply:** Keep any future reset manual, separately approved, backed up and restore-verified. Preserve schema, authentication, permissions and module settings. Label synthetic records and screens as DEMO; do not use them as real business performance. Generate target-like financial results from source-linked transactions, never by changing KPI formulas. Existing live historical-reporting cutoffs must remain intact outside the explicitly labelled isolated demo.

Large atomic demo resets can exhaust PostgreSQL shared lock memory because posting engines acquire distinct transaction advisory locks for each source document.

**Why:** A full-history rehearsal exhausted shared lock memory even though table data itself fit comfortably; its transaction rolled back and original table hashes were verified unchanged.

**How to apply:** Do not weaken normal application concurrency protection or commit partial reset batches. A maintenance-only client may consolidate real advisory locks only while the same transaction write-locks every public table. Keep source uniqueness checks, accounting validation and one atomic commit.
