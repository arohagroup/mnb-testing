---
name: Searchable dropdown UI testing
description: JSDOM gaps that affect interactive tests for searchable and Radix dropdowns.
---

When a UI test opens or selects from the shared searchable dropdown, JSDOM may not implement `ResizeObserver`, `scrollIntoView`, or pointer-capture methods. Install local test polyfills before opening the menu, and use user-event to choose an option.

**Why:** Without these DOM methods, cmdk or Radix can throw while mounting its list or processing pointer events, even though the browser UI works.

**How to apply:** For tests that interact with searchable dropdowns, provide a minimal `ResizeObserver`, `scrollIntoView`, and pointer-capture methods on the relevant DOM prototypes before opening the menu.
