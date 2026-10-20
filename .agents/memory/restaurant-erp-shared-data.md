---
name: Restaurant ERP shared-data architecture
description: How the restaurant-management app wires all pages to a single data file with verified financials.
---

## Rule
All pages import from `src/data/shared-data.ts`. Financial pages compute from shared-data. Operational pages initialize `useState` from shared-data.

## Why
The user's core requirement: data added in one place must reflect everywhere. No inline mock data in page files (except POS/Dashboard which still use mock.ts/finance-data.ts for charts).

## Interface alias pattern
When adding richer fields to existing interfaces (e.g. BackOfficeInvoice needed `invoiceNo`, `customerName`, `total` etc.), we added the new fields as non-optional alongside the old names — never removed old fields. Existing pages keep working; new pages use the rich names.
- PurchaseOrder: `no`/`poNumber`, `date`/`issueDate`, `vendor`/`vendorName`, `lines`/`items`
- VendorPayment: `no`/`paymentNo`, `date`/`paymentDate`, `vendor`/`vendorName`
- BackOfficeInvoice: `no`/`invoiceNo`, `date`/`issueDate`, `customer`/`customerName`, `lines`/`items` + `subtotal`/`vat`/`total`/`amountDue` (required, not optional)
- Employee: `empId`/`employeeId`, `fullName`/`name`, `jobTitle`/`position`, `dateOfJoining`/`joinDate`

## Helper functions
`_mkBOI(...)` builds a full BackOfficeInvoice with all alias fields in one call — avoids IIFE type issues.
`_poLines(lines)` enriches POLine arrays with `id`, `description`, `total`.
`_poTotal(lines)` computes PO total from lines.

## Financial verification (July 2026, BHD)
- Revenue 35,000 | COGS 10,500 | Gross 24,500 | OpEx 21,835 | Net 2,665
- Total Assets = L+E = 243,739.500
- Trial Balance Dr = Cr = 321,074.500
- Cash closing = 12,450 | Bank closing = 68,749.500

## Pages still using old data sources (acceptable)
- `dashboard.tsx` → `mock.ts` (POS stats, chart data)
- `finance/journal-entries.tsx` + `finance/general-ledger.tsx` → `finance-data.ts`
- `finance/chart-of-accounts.tsx` → `accounts.ts`
- `analytics/product-mix.tsx` → `product-mix-data.ts`
