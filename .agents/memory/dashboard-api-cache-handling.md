---
name: Dashboard API cache handling
description: Prevent stale HTTP revalidation from being rendered as zero-valued dashboard data.
---

Dashboard API reads must bypass browser HTTP-cache revalidation, and finance totals should come from a server-side aggregate rather than a client-side reduction.

**Why:** A cache-revalidated API response can leave React Query without usable data, and a client-side list reduction can misrepresent finance data. Defaulting either path to an empty array made finance balances appear as BHD 0 even though expense records existed.

**How to apply:** Keep dashboard API requests fresh while React Query owns UI-level caching. Return important financial totals from a dedicated server-side aggregate endpoint, and render a clear unavailable/error state rather than applying an empty-array fallback as if it were a valid response.

After a source workflow posts a finance entry, refresh the affected finance query prefixes with `refetchType: "all"` so inactive cached reports are current before navigation. Broadcast a payload-free update to other signed-in tabs with `BroadcastChannel`; each tab owns a separate React Query cache.

**Why:** Invalidating one tab's cache does not update another tab, and inactive reports otherwise may remain visibly stale until revisited or manually refreshed.

**How to apply:** On successful source posting, refresh the writer's accounts, posting events, journal, ledger, trial balance, balance sheet, and P&L caches; notify other authenticated same-origin tabs to do the same. Do not include financial amounts or source/customer details in the broadcast.