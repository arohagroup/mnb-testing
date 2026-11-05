---
name: Dummy location labels
description: Location labels the user identified as dummy for this restaurant ERP.
---

The user identified “Head Office,” “Central Kitchen,” and “Adliya Block 338” as dummy locations and requested their removal from the product.

**Why:** The user explicitly said these labels are dummy and not needed anywhere.

**How to apply:** Keep them out of active location choices and new records once cleanup is authorized. Audit linked historical records before deleting or remapping them, and do not alter unrelated text merely because it contains the same words.

## One-time linked-data cleanup

On 2026-11-05, the user explicitly authorized removing all records linked to these exact location labels after reviewing the affected history. The connected production-mode database cleanup removed 21 chart accounts, 6 linked journal entries (4 Posted and 2 Approved), and 6 approval rows. Two deleted posted journal entries had Hoora-tagged lines but used the deleted Head Office accounts. No other branch/location-tagged records matched; defaults that could assign the retired label were removed.

**Why:** The user confirmed these locations were dummy and approved deleting their linked accounting history, including posted records.

**How to apply:** Do not restore or recreate those accounts, journals, approvals, or location defaults. Preserve unrelated outlet records and text, including customer names that merely contain “Head Office.”
