---
name: Development demo dataset policy
description: Approved isolation, labelling, preservation and accounting constraints for RMS demo resets.
---

The user states that all current application data is dummy data and there is no live business data. The user earlier approved replacing the journal investigation with an isolated development demo reset. Neither statement is blanket permission for future resets, production-target writes, fabricated accountant confirmation, or corrections to historical financial records.

**Why:** The user described the current dataset as dummy data, explicitly chose “Proceed with development demo reset,” and later reiterated “There is no live data. All are dummy.”

**How to apply:** Keep resets manual, separately approved, backed up and restore-verified. Preserve schema, authentication, permissions and module settings. Keep synthetic provenance internally and confined to local development; for the client demo, do not add visible DEMO badges or banners unless the user asks. Do not use synthetic values as real business performance or change KPI formulas to target balances. Preserve the production reporting cutoff.

**Why:** The user clarified that the client knows the data is synthetic and asked not to display DEMO badges.

## Temporary demo journal correction

The user explicitly authorized one temporary, synthetic correction in both the current development and production databases so the client demo shows positive revenue. This is not blanket permission to alter production financial records. Preserve the original journals; reconcile or replace the demo corrections against real source transactions before live operations, when the normal finance flow must be followed.

**Why:** The user said these values are only for the client demo and that actual operations should follow real entries and the standard workflow once the project starts.

**How to apply:** Keep this exception scoped to the authorized demo correction. Do not change application functionality or infer permission for further production edits; before go-live, identify and reconcile all temporary synthetic postings and their account-balance effects.

Large atomic demo resets can exhaust PostgreSQL shared lock memory because posting engines acquire distinct transaction advisory locks for each source document.

**Why:** A full-history rehearsal exhausted shared lock memory even though table data itself fit comfortably; its transaction rolled back and original table hashes were verified unchanged.

**How to apply:** Do not weaken normal application concurrency protection or commit partial reset batches. A maintenance-only client may consolidate real advisory locks only while the same transaction write-locks every public table. Keep source uniqueness checks, accounting validation and one atomic commit.
