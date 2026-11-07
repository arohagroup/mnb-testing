---
name: Stale finance mapping review
description: Keep invalid saved finance mappings visible for repair without allowing invalid mappings to be saved or posted.
---

Finance mapping reads should return saved mapping values even when they reference a deleted, inactive, parent, wrong-type, or wrong-branch account. Display unavailable selections explicitly so they are not mistaken for blank or erased mappings. Keep strict account validation on mapping saves and finance postings; never replace an account automatically.

**Why:** Rejecting the entire read hid every branch mapping when only some shared references were stale, while guessing replacements could change accounting treatment.

**How to apply:** Preserve the stored mapping object for review, identify invalid references, show them in the relevant branch scope, and require valid branch-compatible posting accounts before saving or posting.
