---
name: Shallow Git history
description: Diagnosing push failures from a shallow workspace checkout.
---

A workspace can pass `git fsck --full` while `git rev-parse --is-shallow-repository` reports `true`; the shallow boundary omits parent commits. A branch bundle may fail when traversing a missing parent, and a push can fail during remote unpacking.

**Why:** The complete source history may exist in another clone even when the workspace checkout is shallow. A full clone from the original repository preserved the workspace's current commit and could be pushed to the new remote.

**How to apply:** Before changing remotes or retrying pushes, check whether the checkout is shallow. If it is, use a known full-history source and verify its `HEAD` matches the workspace before pushing. Avoid force-pushes and destructive history repair.
