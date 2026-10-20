---
name: Restaurant ERP local sign-in
description: The selected authentication approach and its UX/security constraints.
---

Use local username-and-password authentication with signed, HTTP-only server sessions rather than Clerk.

**Why:** The user explicitly chose role-specific credentials and requires sign-in to remain inside the branded split-screen login page instead of navigating to a third-party interface.

User Management should configure staff sign-in through username and password fields, without exposing an email field in the staff-account interface. Password values must never be read back; a blank password while editing preserves the existing credential.

**Why:** The user wants restaurant staff accounts managed as role-based login credentials rather than email-based profiles.

**How to apply:** Keep passwords salted and hashed server-side, keep authorization tied to the existing staff roles and branches, and do not reintroduce a Clerk provider, proxy, or sign-in redirect unless the user explicitly changes this decision. Preserve any legacy email data internally without making it required or visible in User Management. Initial credentials need an administrator-managed reset flow before a production rollout.