import type { ExcelImportCandidate, ExcelImportColumn, ExcelImportRow } from "@/components/excel-bulk-import";
import { excelDate, excelNumber, excelText } from "@/lib/excel-import-utils";
import type { ExcelImportDefinition } from "@/lib/excel-import-master-data";

const normalized = (value: unknown) => excelText(value).toLocaleLowerCase();

function groupBy(rows: ExcelImportRow[], field: string) {
  const groups = new Map<string, { label: string; rows: ExcelImportRow[] }>();
  for (const row of rows) {
    const label = excelText(row.values[field]);
    const key = label ? normalized(label) : `__missing-${row.rowNumber}`;
    const group = groups.get(key) ?? { label, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()];
}

function hasConsistentValues(rows: ExcelImportRow[], field: string, label: string, errors: string[]) {
  const values = new Set(rows.map(row => normalized(row.values[field])));
  if (values.size > 1) errors.push(`${label} must be the same on every row in this group.`);
  return excelText(rows[0]?.values[field]);
}

function branchIsValid(branch: string, branches: string[]) {
  return !branches.length || branches.some(option => normalized(option) === normalized(branch));
}

function groupColumns(...columns: ExcelImportColumn[]): ExcelImportColumn[] {
  return [{ key: "group", header: "Import Group", required: true, hint: "Use the same group label for all lines of one record." }, ...columns];
}

export function invoiceImportDefinition(customers: any[], branches: string[]): ExcelImportDefinition {
  const columns = groupColumns(
    { key: "customer", header: "Customer", required: true, hint: "Must exactly match one existing customer name." },
    { key: "invoiceDate", header: "Invoice Date", required: true, hint: "YYYY-MM-DD." },
    { key: "dueDate", header: "Due Date", required: true, hint: "YYYY-MM-DD; must be on or after Invoice Date." },
    { key: "branch", header: "Branch", required: true, hint: branches.length ? `Choose an existing branch: ${branches.join(", ")}.` : "Enter the branch name." },
    { key: "notes", header: "Notes", hint: "Optional; keep the same value for every line in this invoice." },
    { key: "description", header: "Line Description", required: true },
    { key: "qty", header: "Quantity", required: true, hint: "Must be greater than zero." },
    { key: "unit", header: "Unit", hint: "Optional; defaults to svc." },
    { key: "unitPrice", header: "Unit Price (BHD)", required: true, hint: "Must be zero or greater." },
  );
  return {
    columns,
    exampleRows: [
      { group: "INV-BATCH-001", customer: customers[0]?.name ?? "Existing Customer Name", invoiceDate: "2026-01-15", dueDate: "2026-02-14", branch: branches[0] ?? "", notes: "Sample import", description: "Catering service", qty: 1, unit: "service", unitPrice: 75 },
      { group: "INV-BATCH-001", customer: customers[0]?.name ?? "Existing Customer Name", invoiceDate: "2026-01-15", dueDate: "2026-02-14", branch: branches[0] ?? "", notes: "Sample import", description: "Delivery", qty: 1, unit: "service", unitPrice: 5 },
    ],
    buildCandidates: rows => groupBy(rows, "group").map(group => {
      const errors: string[] = [];
      const groupName = group.label;
      const rowNumbers = group.rows.map(row => row.rowNumber);
      if (!groupName) errors.push(`Excel row ${rowNumbers[0]}: Import Group is required.`);
      const customerName = hasConsistentValues(group.rows, "customer", "Customer", errors);
      const invoiceDateInput = hasConsistentValues(group.rows, "invoiceDate", "Invoice Date", errors);
      const dueDateInput = hasConsistentValues(group.rows, "dueDate", "Due Date", errors);
      const branch = hasConsistentValues(group.rows, "branch", "Branch", errors);
      const notes = hasConsistentValues(group.rows, "notes", "Notes", errors);
      const customerMatches = customers.filter(customer => normalized(customer.name) === normalized(customerName));
      if (!customerName) errors.push("Customer is required.");
      else if (customerMatches.length === 0) errors.push("Customer must match an existing customer.");
      else if (customerMatches.length > 1) errors.push("Customer name is ambiguous; use a unique customer name.");
      const invoiceDate = excelDate(invoiceDateInput);
      const dueDate = excelDate(dueDateInput);
      if (!invoiceDate) errors.push("Invoice Date must be a valid date in YYYY-MM-DD format.");
      if (!dueDate) errors.push("Due Date must be a valid date in YYYY-MM-DD format.");
      if (invoiceDate && dueDate && dueDate < invoiceDate) errors.push("Due Date cannot be before Invoice Date.");
      if (!branch) errors.push("Branch is required.");
      else if (!branchIsValid(branch, branches)) errors.push("Branch must match an existing branch.");

      const lines: { description: string; qty: number; unit: string; unitPrice: number }[] = [];
      for (const row of group.rows) {
        const description = excelText(row.values.description);
        const qty = excelNumber(row.values.qty);
        const unitPrice = excelNumber(row.values.unitPrice);
        const unit = excelText(row.values.unit) || "svc";
        if (!description) errors.push(`Excel row ${row.rowNumber}: Line Description is required.`);
        if (qty === null || qty <= 0) errors.push(`Excel row ${row.rowNumber}: Quantity must be greater than zero.`);
        if (unitPrice === null || unitPrice < 0) errors.push(`Excel row ${row.rowNumber}: Unit Price must be zero or greater.`);
        if (description && qty !== null && qty > 0 && unitPrice !== null && unitPrice >= 0) {
          lines.push({ description, qty, unit, unitPrice });
        }
      }
      const customer = customerMatches[0];
      const data = {
        date: invoiceDate ?? "",
        dueDate: dueDate ?? "",
        customerId: customer?.id,
        customerName: customer?.name ?? customerName,
        branch,
        status: "Draft",
        notes,
        lines,
      };
      const candidate: ExcelImportCandidate<any> = {
        label: `Invoice group ${groupName || `(rows ${rowNumbers.join(", ")})`}`,
        sourceRows: rowNumbers,
        preview: { Customer: (customer?.name ?? customerName) || "—", "Invoice Date": invoiceDate ?? "—", Lines: lines.length },
        errors,
        data: errors.length ? undefined : data,
      };
      return candidate;
    }),
  };
}

const PURCHASE_CATEGORIES = ["Produce", "Meat & Poultry", "Beverages", "Dry Goods", "Packaging", "Other"];

export function purchaseEntryImportDefinition(vendors: any[], existingPurchases: any[]): ExcelImportDefinition {
  const columns: ExcelImportColumn[] = [
    { key: "vendor", header: "Vendor", required: true, hint: "Must match an existing vendor name." },
    { key: "date", header: "Purchase Date", hint: "YYYY-MM-DD; blank uses the server's current date." },
    { key: "invoiceNo", header: "Supplier Invoice No", hint: "Optional; used to detect duplicate lines for a vendor." },
    { key: "item", header: "Item", required: true },
    { key: "category", header: "Category", required: true, hint: `Choose: ${PURCHASE_CATEGORIES.join(", ")}.` },
    { key: "quantity", header: "Quantity", required: true, hint: "Must be greater than zero." },
    { key: "unitPrice", header: "Unit Price (BHD)", required: true, hint: "Must be zero or greater." },
    { key: "vat", header: "VAT Rate (%)", hint: "Optional; blank uses the configured VAT rate for the category." },
  ];
  return {
    columns,
    exampleRows: [{ vendor: vendors[0]?.name ?? "Existing Vendor Name", date: "2026-01-15", invoiceNo: "SUP-1001", item: "Fresh tomatoes", category: "Produce", quantity: 20, unitPrice: 0.45, vat: "" }],
    buildCandidates: rows => {
      const seen = new Set<string>();
      return rows.map(row => {
        const values = row.values;
        const vendorName = excelText(values.vendor);
        const item = excelText(values.item);
        const category = excelText(values.category);
        const dateInput = excelText(values.date);
        const invoiceNo = excelText(values.invoiceNo);
        const quantity = excelNumber(values.quantity);
        const unitPrice = excelNumber(values.unitPrice);
        const vat = values.vat === "" ? null : excelNumber(values.vat);
        const errors: string[] = [];
        const matches = vendors.filter(vendor => normalized(vendor.name) === normalized(vendorName));
        if (!vendorName) errors.push("Vendor is required.");
        else if (!matches.length) errors.push("Vendor must match an existing vendor.");
        else if (matches.length > 1) errors.push("Vendor name is ambiguous; use a unique vendor name.");
        if (!item) errors.push("Item is required.");
        if (!PURCHASE_CATEGORIES.includes(category)) errors.push(`Category must be one of: ${PURCHASE_CATEGORIES.join(", ")}.`);
        const date = dateInput ? excelDate(dateInput) : undefined;
        if (dateInput && !date) errors.push("Purchase Date must be a valid YYYY-MM-DD date.");
        if (quantity === null || quantity <= 0) errors.push("Quantity must be greater than zero.");
        if (unitPrice === null || unitPrice < 0) errors.push("Unit Price must be zero or greater.");
        if (values.vat !== "" && (vat === null || vat < 0 || vat > 1000)) errors.push("VAT Rate must be between 0 and 1000.");
        const vendor = matches[0];
        const key = `${normalized(vendorName)}|${normalized(invoiceNo)}|${normalized(item)}`;
        if (invoiceNo && seen.has(key)) errors.push("This vendor invoice and item appear more than once in the file.");
        if (invoiceNo && existingPurchases.some(purchase =>
          normalized(purchase.vendor) === normalized(vendorName) &&
          normalized(purchase.invoiceNo) === normalized(invoiceNo) &&
          normalized(purchase.item) === normalized(item),
        )) errors.push("This vendor invoice and item already exist.");
        if (invoiceNo) seen.add(key);
        const data = {
          vendor: vendor?.name ?? vendorName,
          date,
          invoiceNo,
          item,
          category,
          quantity: quantity ?? 0,
          unitPrice: unitPrice ?? 0,
          ...(vat === null ? {} : { vat }),
        };
        return {
          label: `Row ${row.rowNumber}: ${item || "Unnamed purchase"}`,
          sourceRows: [row.rowNumber],
          preview: { Vendor: (vendor?.name ?? vendorName) || "—", Item: item || "—", Quantity: quantity ?? "—" },
          errors,
          data: errors.length ? undefined : data,
        };
      });
    },
  };
}

export function purchaseOrderImportDefinition(vendors: any[], branches: string[]): ExcelImportDefinition {
  const columns = groupColumns(
    { key: "vendor", header: "Vendor", required: true, hint: "Must match one existing vendor name." },
    { key: "date", header: "Order Date", required: true, hint: "YYYY-MM-DD." },
    { key: "deliveryDate", header: "Delivery Date", hint: "Optional; YYYY-MM-DD." },
    { key: "vatRate", header: "VAT Rate (%)", hint: "Optional estimate, e.g. 10 or 0; use the same rate on every line in this PO. Blank uses configured VAT." },
    { key: "branch", header: "Branch", required: true, hint: branches.length ? `Choose an existing branch: ${branches.join(", ")}.` : "Enter the branch name." },
    { key: "notes", header: "Notes", hint: "Optional; keep the same value for every line in the PO." },
    { key: "item", header: "Line Item", required: true },
    { key: "qty", header: "Quantity", required: true, hint: "Must be greater than zero." },
    { key: "unit", header: "Unit", required: true },
    { key: "unitPrice", header: "Unit Price (BHD)", required: true, hint: "Must be zero or greater." },
  );
  return {
    columns,
    exampleRows: [
      { group: "PO-BATCH-001", vendor: vendors[0]?.name ?? "Existing Vendor Name", date: "2026-01-15", deliveryDate: "2026-01-20", branch: branches[0] ?? "", notes: "Sample order", item: "Tomatoes", qty: 20, unit: "kg", unitPrice: 0.45 },
      { group: "PO-BATCH-001", vendor: vendors[0]?.name ?? "Existing Vendor Name", date: "2026-01-15", deliveryDate: "2026-01-20", branch: branches[0] ?? "", notes: "Sample order", item: "Cucumbers", qty: 10, unit: "kg", unitPrice: 0.4 },
    ],
    buildCandidates: rows => groupBy(rows, "group").map(group => {
      const errors: string[] = [];
      const rowNumbers = group.rows.map(row => row.rowNumber);
      if (!group.label) errors.push(`Excel row ${rowNumbers[0]}: Import Group is required.`);
      const vendorName = hasConsistentValues(group.rows, "vendor", "Vendor", errors);
      const orderDateInput = hasConsistentValues(group.rows, "date", "Order Date", errors);
      const deliveryDateInput = hasConsistentValues(group.rows, "deliveryDate", "Delivery Date", errors);
      const vatInput = hasConsistentValues(group.rows, "vatRate", "VAT Rate (%)", errors);
      const vatRate = vatInput === "" ? undefined : excelNumber(vatInput);
      if (vatRate === null || (vatRate !== undefined && (vatRate < 0 || vatRate > 1000 ||
          Math.abs(vatRate * 1000 - Math.round(vatRate * 1000)) > 0.000001))) {
        errors.push("VAT Rate (%) must be a valid rate from 0 to 1000 with up to 3 decimal places.");
      }
      const branch = hasConsistentValues(group.rows, "branch", "Branch", errors);
      const notes = hasConsistentValues(group.rows, "notes", "Notes", errors);
      const vendorMatches = vendors.filter(vendor => normalized(vendor.name) === normalized(vendorName));
      if (!vendorName) errors.push("Vendor is required.");
      else if (!vendorMatches.length) errors.push("Vendor must match an existing vendor.");
      else if (vendorMatches.length > 1) errors.push("Vendor name is ambiguous; use a unique vendor name.");
      const date = excelDate(orderDateInput);
      const deliveryDate = deliveryDateInput ? excelDate(deliveryDateInput) : undefined;
      if (!date) errors.push("Order Date must be a valid YYYY-MM-DD date.");
      if (deliveryDateInput && !deliveryDate) errors.push("Delivery Date must be a valid YYYY-MM-DD date.");
      if (deliveryDate && date && deliveryDate < date) errors.push("Delivery Date cannot be before Order Date.");
      if (!branch) errors.push("Branch is required.");
      else if (!branchIsValid(branch, branches)) errors.push("Branch must match an existing branch.");
      const lines: { item: string; qty: number; unit: string; unitPrice: number }[] = [];
      for (const row of group.rows) {
        const item = excelText(row.values.item);
        const qty = excelNumber(row.values.qty);
        const unit = excelText(row.values.unit);
        const unitPrice = excelNumber(row.values.unitPrice);
        if (!item) errors.push(`Excel row ${row.rowNumber}: Line Item is required.`);
        if (qty === null || qty <= 0) errors.push(`Excel row ${row.rowNumber}: Quantity must be greater than zero.`);
        if (!unit) errors.push(`Excel row ${row.rowNumber}: Unit is required.`);
        if (unitPrice === null || unitPrice < 0) errors.push(`Excel row ${row.rowNumber}: Unit Price must be zero or greater.`);
        if (item && qty !== null && qty > 0 && unit && unitPrice !== null && unitPrice >= 0) {
          lines.push({ item, qty, unit, unitPrice });
        }
      }
      const vendor = vendorMatches[0];
      const data = {
        date: date ?? "",
        vendorId: vendor?.id,
        vendorName: vendor?.name ?? vendorName,
        branch,
        status: "Draft",
        deliveryDate: deliveryDate ?? "",
        ...(vatRate === undefined || vatRate === null ? {} : { vatRate }),
        notes,
        lines,
      };
      return {
        label: `Purchase order group ${group.label || `(rows ${rowNumbers.join(", ")})`}`,
        sourceRows: rowNumbers,
        preview: { Vendor: (vendor?.name ?? vendorName) || "—", Branch: branch || "—", Lines: lines.length },
        errors,
        data: errors.length ? undefined : data,
      };
    }),
  };
}

const VOUCHER_TYPES = ["JV", "PV", "RV", "BPV", "BRV", "CN", "DN"];

export function journalImportDefinition(accounts: any[], branches: string[]): ExcelImportDefinition {
  const columns = groupColumns(
    { key: "date", header: "Entry Date", required: true, hint: "YYYY-MM-DD." },
    { key: "branch", header: "Branch", required: true, hint: branches.length ? `Choose an existing branch: ${branches.join(", ")}.` : "Enter the branch name." },
    { key: "description", header: "Entry Description", required: true, hint: "Keep the same on every row in this journal entry." },
    { key: "voucherType", header: "Voucher Type", hint: `Choose: ${VOUCHER_TYPES.join(", ")}. Defaults to JV.` },
    { key: "referenceNo", header: "Reference No", hint: "Optional; keep the same on every row in this journal entry." },
    { key: "accountCode", header: "Account Code", required: true, hint: "Must match an active posting-level account for the entry's branch." },
    { key: "debit", header: "Debit (BHD)", hint: "Enter a positive debit or a positive credit, not both." },
    { key: "credit", header: "Credit (BHD)", hint: "Enter a positive credit or a positive debit, not both." },
    { key: "lineDescription", header: "Line Description", hint: "Optional." },
  );
  return {
    columns,
    exampleRows: [
      { group: "JV-BATCH-001", date: "2026-01-15", branch: branches[0] ?? "", description: "Sample balanced journal", voucherType: "JV", referenceNo: "IMP-001", accountCode: "110101", debit: 100, credit: "", lineDescription: "Cash" },
      { group: "JV-BATCH-001", date: "2026-01-15", branch: branches[0] ?? "", description: "Sample balanced journal", voucherType: "JV", referenceNo: "IMP-001", accountCode: "310101", debit: "", credit: 100, lineDescription: "Capital" },
    ],
    buildCandidates: rows => groupBy(rows, "group").map(group => {
      const errors: string[] = [];
      const rowNumbers = group.rows.map(row => row.rowNumber);
      if (!group.label) errors.push(`Excel row ${rowNumbers[0]}: Import Group is required.`);
      const dateInput = hasConsistentValues(group.rows, "date", "Entry Date", errors);
      const branch = hasConsistentValues(group.rows, "branch", "Branch", errors);
      const description = hasConsistentValues(group.rows, "description", "Entry Description", errors);
      const voucherType = hasConsistentValues(group.rows, "voucherType", "Voucher Type", errors) || "JV";
      const referenceNo = hasConsistentValues(group.rows, "referenceNo", "Reference No", errors);
      const date = excelDate(dateInput);
      if (!date) errors.push("Entry Date must be a valid YYYY-MM-DD date.");
      if (!branch) errors.push("Branch is required.");
      else if (!branchIsValid(branch, branches)) errors.push("Branch must match an existing branch.");
      if (!description) errors.push("Entry Description is required.");
      if (!VOUCHER_TYPES.includes(voucherType)) errors.push(`Voucher Type must be one of: ${VOUCHER_TYPES.join(", ")}.`);

      const lines: { accountId: string; debit: number; credit: number; description: string; branch: string }[] = [];
      let debitTotal = 0;
      let creditTotal = 0;
      const parentIds = new Set(accounts.map(account => String(account.parentId ?? account.parent_id ?? "")).filter(Boolean));
      for (const row of group.rows) {
        const code = excelText(row.values.accountCode);
        const debit = row.values.debit === "" ? 0 : excelNumber(row.values.debit);
        const credit = row.values.credit === "" ? 0 : excelNumber(row.values.credit);
        const lineDescription = excelText(row.values.lineDescription) || description;
        const codeMatches = accounts.filter(account =>
          normalized(account.new_code ?? account.newCode) === normalized(code) ||
          normalized(account.code ?? account.accountCode ?? account.account_code) === normalized(code),
        );
        const branchMatches = codeMatches.filter(account =>
          normalized(account.branch) === normalized(branch),
        );
        const sharedMatches = codeMatches.filter(account =>
          normalized(account.branch) === "all branches",
        );
        const accountMatches = branchMatches.length ? branchMatches : sharedMatches;
        const account = accountMatches.length === 1 ? accountMatches[0] : undefined;
        if (!code) errors.push(`Excel row ${row.rowNumber}: Account Code is required.`);
        else if (!codeMatches.length) errors.push(`Excel row ${row.rowNumber}: Account Code does not exist.`);
        else if (!accountMatches.length) errors.push(`Excel row ${row.rowNumber}: Account Code is not available to branch ${branch}.`);
        else if (accountMatches.length > 1) errors.push(`Excel row ${row.rowNumber}: Account Code is ambiguous for branch ${branch}.`);
        else {
          const active = normalized(account.status) === "active";
          const isParent = parentIds.has(String(account.id)) || account.isGroup === true;
          if (!active) errors.push(`Excel row ${row.rowNumber}: Account ${code} is not active.`);
          if (isParent) errors.push(`Excel row ${row.rowNumber}: Account ${code} is a parent account, not a posting account.`);
        }
        if (debit === null || credit === null || debit < 0 || credit < 0) {
          errors.push(`Excel row ${row.rowNumber}: Debit and Credit must be valid numbers of zero or greater.`);
        } else {
          if (debit > 0 && credit > 0) errors.push(`Excel row ${row.rowNumber}: Enter either a debit or a credit, not both.`);
          if (debit === 0 && credit === 0) errors.push(`Excel row ${row.rowNumber}: Enter a positive debit or credit.`);
          if (Math.abs(debit * 1000 - Math.round(debit * 1000)) > 0.0001 || Math.abs(credit * 1000 - Math.round(credit * 1000)) > 0.0001) {
            errors.push(`Excel row ${row.rowNumber}: Amounts may have at most three decimal places.`);
          }
          debitTotal += debit;
          creditTotal += credit;
          if (account && debit >= 0 && credit >= 0 && (debit > 0 || credit > 0)) {
            lines.push({ accountId: String(account.id), debit, credit, description: lineDescription, branch });
          }
        }
      }
      if (lines.length < 2) errors.push("A journal entry needs at least two valid account lines.");
      if (Math.round(debitTotal * 1000) !== Math.round(creditTotal * 1000)) errors.push("Debit and credit totals must balance.");
      if (debitTotal <= 0 || creditTotal <= 0) errors.push("The journal entry must have a non-zero debit and credit total.");
      const data = { date: date ?? "", branch, description, voucherType, referenceNo, lines };
      return {
        label: `Journal group ${group.label || `(rows ${rowNumbers.join(", ")})`}`,
        sourceRows: rowNumbers,
        preview: { Description: description || "—", "Debit / Credit": `${debitTotal.toFixed(3)} / ${creditTotal.toFixed(3)}`, Lines: lines.length },
        errors,
        data: errors.length ? undefined : data,
      };
    }),
  };
}