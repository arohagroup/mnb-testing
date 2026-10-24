---
name: In-app E-Invoice scope
description: The agreed scope boundary for the Restaurant Operations E-Invoices module.
---

The user chose an in-app E-Invoices register, not submission to a government portal. It should include manually issued E-Invoices, Back-Office (corporate/catering) invoices, and completed POS bills in one register.

For manual E-Invoices, physical-goods lines may link to an exact stock item at the invoice branch; service/non-stock lines remain unlinked. Issuing or receiving payment never changes stock. Actual dispatch reduces only the linked branch stock and posts the matching Cost of Sales debit and Inventory credit atomically. POS remains on its existing recipe-based consumption flow, and POS invoices stay read-only in this register.

**Why:** The user asked for Restaurant Operations billing and POS billing to appear together, while keeping the scope inside the app. The user also approved Excel/CSV invoice uploads as draft-only imports.

**How to apply:** Keep source labels and existing source-specific issue/payment posting workflows. Spreadsheet imports create drafts only; VAT is recalculated by the server, and finance posting waits for issue. Do not add external or government filing behavior, or describe the module as officially submitted, unless the user explicitly changes the scope. Display POS bills from their stored sale, tax, and tender snapshot without creating another finance posting; omit incomplete legacy records rather than reconstructing their VAT or payments. Quotations and sales returns remain their own workflows, not original invoices.

**Why:** The user explicitly approved linking stock items on physical E-Invoice goods and using a separate dispatch step, while this preview temporarily shares production Neon.

**How to apply:** Dispatch only the actual quantity shipped, using the invoice branch's item and current verified unit cost. Require that branch's Inventory and Cost of Sales mappings, prevent negative stock and duplicate retries, and do not backfill or mutate existing invoices or POS history.
