---
name: Radix Select UI testing
description: JSDOM gaps that affect interactive tests for the shared Radix Select component.
---

When a UI test opens or selects from the shared Radix Select component, JSDOM may not implement `scrollIntoView` or pointer-capture methods. Install local test polyfills for these methods before opening the menu, and use user-event to choose an option.

**Why:** Without these DOM methods, Radix can throw while mounting its list or processing pointer events, even though the browser UI works.

**How to apply:** For tests that interact with a Radix Select, provide `scrollIntoView`, `hasPointerCapture`, `setPointerCapture`, and `releasePointerCapture` on `HTMLElement.prototype` before opening it.
