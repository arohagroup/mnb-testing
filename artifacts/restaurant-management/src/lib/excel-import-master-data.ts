import type { ExcelImportCandidate, ExcelImportColumn, ExcelImportRow } from "@/components/excel-bulk-import";
import { excelDate, excelNumber, excelText, rowCandidates } from "@/lib/excel-import-utils";

export type ExcelImportDefinition<T = any> = {
  columns: ExcelImportColumn[];
  exampleRows: Record<string, string | number>[];
  buildCandidates: (rows: ExcelImportRow[]) => ExcelImportCandidate<T>[];
};

const normalized = (value: unknown) => excelText(value).toLocaleLowerCase();

export function menuImportDefinition(categories: any[], existingItems: any[]): ExcelImportDefinition {
  const categoryNames = categories.map(category => String(category.name ?? "").trim()).filter(Boolean);
  const columns: ExcelImportColumn[] = [
    { key: "name", header: "Item Name", required: true, hint: "The menu item name." },
    { key: "category", header: "Category", required: true, hint: `Use one of: ${categoryNames.join(", ") || "existing menu categories"}.` },
    { key: "price", header: "Price (BHD)", required: true, hint: "Must be zero or greater." },
    { key: "vatTreatment", header: "Tax Rate", required: true, hint: "Enter Standard Rated or Zero Rated." },
    { key: "image", header: "Image URL", hint: "Optional public image URL." },
  ];
  return {
    columns,
    exampleRows: [{ name: "Sample Chicken Wrap", category: categoryNames[0] ?? "Main Course", price: 2.5, vatTreatment: "Standard Rated", image: "" }],
    buildCandidates: rows => {
      const seen = new Set<string>();
      return rowCandidates(rows, row => {
        const values = row.values;
        const name = excelText(values.name);
        const enteredCategory = excelText(values.category);
        const category = categories.find(item => normalized(item.name) === normalized(enteredCategory));
        const price = excelNumber(values.price);
        const enteredVatTreatment = normalized(values.vatTreatment);
        const vatTreatment = enteredVatTreatment === "standard rated" || enteredVatTreatment === "standard"
          ? "standard"
          : enteredVatTreatment === "zero rated" || enteredVatTreatment === "zero"
            ? "zero"
            : "";
        const image = excelText(values.image);
        const errors: string[] = [];
        if (!name) errors.push("Item name is required.");
        if (!enteredCategory) errors.push("Category is required.");
        else if (!category) errors.push("Category must match an existing menu category.");
        if (price === null || price < 0) errors.push("Price must be a valid number of zero or greater.");
        if (!vatTreatment) errors.push("Tax Rate must be Standard Rated or Zero Rated.");
        const key = `${normalized(name)}|${normalized(enteredCategory)}`;
        if (name && enteredCategory && seen.has(key)) errors.push("This item and category appear more than once in the file.");
        if (name && enteredCategory && existingItems.some(item =>
          normalized(item.name) === normalized(name) && normalized(item.categoryName) === normalized(enteredCategory),
        )) errors.push("An item with this name already exists in this category.");
        if (name && enteredCategory) seen.add(key);
        const data = {
          name,
          price: price ?? 0,
          vatTreatment,
          image: image || null,
          categoryId: category?.id,
          categoryName: category?.name ?? enteredCategory,
          available: true,
        };
        return {
          label: `Row ${row.rowNumber}: ${name || "Unnamed item"}`,
          preview: { Item: name || "—", Category: (category?.name ?? enteredCategory) || "—", Price: price ?? "—", "Tax Rate": vatTreatment === "standard" ? "Standard Rated" : vatTreatment === "zero" ? "Zero Rated" : "—" },
          errors,
          data: errors.length ? undefined : data,
        };
      });
    },
  };
}

export function customerImportDefinition(existingCustomers: any[]): ExcelImportDefinition {
  const columns: ExcelImportColumn[] = [
    { key: "name", header: "Name", required: true, hint: "Person or company name." },
    { key: "type", header: "Type", hint: "Individual or Corporate; defaults to Individual." },
    { key: "phone", header: "Phone", required: true },
    { key: "email", header: "Email", hint: "Optional. Leave blank if not available." },
    { key: "contactPerson", header: "Contact Person", hint: "Optional corporate contact." },
    { key: "crNumber", header: "CR Number", hint: "Optional corporate registration number." },
    { key: "vatNumber", header: "VAT Number", hint: "Optional VAT registration number." },
    { key: "billingAddress", header: "Billing Address", hint: "Optional." },
    { key: "status", header: "Status", hint: "Active or Inactive; defaults to Active." },
  ];
  return {
    columns,
    exampleRows: [{ name: "Sample Catering Co.", type: "Corporate", phone: "+973 1700 0000", email: "accounts@example.com", contactPerson: "A. Contact", crNumber: "123456-1", vatNumber: "", billingAddress: "Manama", status: "Active" }],
    buildCandidates: rows => {
      const seen = new Set<string>();
      return rowCandidates(rows, row => {
        const values = row.values;
        const name = excelText(values.name);
        const phone = excelText(values.phone);
        const email = excelText(values.email);
        const type = excelText(values.type) || "Individual";
        const status = excelText(values.status) || "Active";
        const errors: string[] = [];
        if (!name) errors.push("Name is required.");
        if (!phone) errors.push("Phone is required.");
        if (!["Individual", "Corporate"].includes(type)) errors.push("Type must be Individual or Corporate.");
        if (!["Active", "Inactive"].includes(status)) errors.push("Status must be Active or Inactive.");
        const phoneKey = normalized(phone);
        if (phoneKey && seen.has(phoneKey)) errors.push("This phone number appears more than once in the file.");
        if (phoneKey && existingCustomers.some(customer => normalized(customer.phone) === phoneKey)) {
          errors.push("A customer with this phone number already exists.");
        }
        if (phoneKey) seen.add(phoneKey);
        const data = {
          name,
          type,
          phone,
          email,
          contactPerson: excelText(values.contactPerson),
          crNumber: excelText(values.crNumber),
          vatNumber: excelText(values.vatNumber),
          billingAddress: excelText(values.billingAddress),
          status,
        };
        return {
          label: `Row ${row.rowNumber}: ${name || "Unnamed customer"}`,
          preview: { Customer: name || "—", Type: type, Phone: phone || "—" },
          errors,
          data: errors.length ? undefined : data,
        };
      });
    },
  };
}

const DEFAULT_VENDOR_CATEGORIES = [
  "Produce", "Meat & Poultry", "Seafood", "Dairy & Eggs", "Beverages",
  "Dry Goods", "Packaging", "Cleaning Supplies", "Equipment",
];
const DEFAULT_PAYMENT_TERMS = ["Net 7", "Net 15", "Net 30", "Net 45", "Net 60", "Cash on Delivery"];

export function vendorImportDefinition(existingVendors: any[], options?: { categories: readonly string[]; paymentTerms: readonly string[] }): ExcelImportDefinition {
  const VENDOR_CATEGORIES = options?.categories ?? DEFAULT_VENDOR_CATEGORIES;
  const PAYMENT_TERMS = options?.paymentTerms ?? DEFAULT_PAYMENT_TERMS;
  const columns: ExcelImportColumn[] = [
    { key: "name", header: "Vendor Name", required: true },
    { key: "category", header: "Category", required: true, hint: `Choose: ${VENDOR_CATEGORIES.join(", ")}.` },
    { key: "contactPerson", header: "Contact Person", required: true },
    { key: "phone", header: "Phone", required: true },
    { key: "email", header: "Email", required: true },
    { key: "crNumber", header: "CR Number", hint: "Optional." },
    { key: "vatNumber", header: "VAT Number", hint: "Optional." },
    { key: "address", header: "Address", hint: "Optional." },
    { key: "paymentTerms", header: "Payment Terms", hint: `Choose: ${PAYMENT_TERMS.join(", ")}. Defaults to Net 30.` },
  ];
  return {
    columns,
    exampleRows: [{ name: "Sample Produce Supplier", category: "Produce", contactPerson: "A. Contact", phone: "+973 1700 0000", email: "sales@example.com", crNumber: "", vatNumber: "", address: "Manama", paymentTerms: "Net 30" }],
    buildCandidates: rows => {
      const seen = new Set<string>();
      return rowCandidates(rows, row => {
        const values = row.values;
        const name = excelText(values.name);
        const enteredCategory = excelText(values.category);
        const category = VENDOR_CATEGORIES.find(option => normalized(option) === normalized(enteredCategory));
        const contactPerson = excelText(values.contactPerson);
        const phone = excelText(values.phone);
        const email = excelText(values.email);
        const paymentTerms = excelText(values.paymentTerms) || "Net 30";
        const errors: string[] = [];
        if (!name) errors.push("Vendor name is required.");
        if (!category) errors.push(`Category must be one of: ${VENDOR_CATEGORIES.join(", ")}.`);
        if (!contactPerson) errors.push("Contact person is required.");
        if (!phone) errors.push("Phone is required.");
        if (!email) errors.push("Email is required.");
        if (!PAYMENT_TERMS.includes(paymentTerms)) errors.push(`Payment terms must be one of: ${PAYMENT_TERMS.join(", ")}.`);
        const key = `${normalized(name)}|${normalized(phone)}`;
        if (name && phone && seen.has(key)) errors.push("This vendor and phone number appear more than once in the file.");
        if (name && phone && existingVendors.some(vendor =>
          normalized(vendor.name) === normalized(name) && normalized(vendor.phone) === normalized(phone),
        )) errors.push("This vendor and phone number already exist.");
        if (name && phone) seen.add(key);
        const data = {
          name,
          category: category ?? enteredCategory,
          contactPerson,
          phone,
          email,
          crNumber: excelText(values.crNumber),
          vatNumber: excelText(values.vatNumber),
          address: excelText(values.address),
          paymentTerms,
        };
        return {
          label: `Row ${row.rowNumber}: ${name || "Unnamed vendor"}`,
          preview: { Vendor: name || "—", Category: (category ?? enteredCategory) || "—", Phone: phone || "—" },
          errors,
          data: errors.length ? undefined : data,
        };
      });
    },
  };
}

const EMPLOYEE_DEPARTMENTS = ["Kitchen", "Front of House", "Management", "Delivery", "Finance", "Procurement", "HR"];
const EMPLOYMENT_TYPES = ["Full-time", "Part-time", "Contract"];
const EMPLOYEE_STATUSES = ["Active", "On Leave", "Inactive"];

export function employeeImportDefinition(existingEmployees: any[]): ExcelImportDefinition {
  const columns: ExcelImportColumn[] = [
    { key: "name", header: "Full Name", required: true },
    { key: "employeeId", header: "Employee ID", required: true, hint: "Must be unique." },
    { key: "cprNumber", header: "CPR Number", required: true, hint: "Enter as text to preserve leading zeros." },
    { key: "nationality", header: "Nationality", required: true },
    { key: "department", header: "Department", required: true, hint: `Choose: ${EMPLOYEE_DEPARTMENTS.join(", ")}.` },
    { key: "branch", header: "Branch", required: true },
    { key: "position", header: "Position", required: true },
    { key: "dateOfJoining", header: "Date of Joining", required: true, hint: "YYYY-MM-DD." },
    { key: "phone", header: "Phone" },
    { key: "email", header: "Email" },
    { key: "employmentType", header: "Employment Type", hint: `Choose: ${EMPLOYMENT_TYPES.join(", ")}. Defaults to Full-time.` },
    { key: "status", header: "Status", hint: `Choose: ${EMPLOYEE_STATUSES.join(", ")}. Defaults to Active.` },
    { key: "basicSalary", header: "Basic Salary (BHD)", hint: "Optional; defaults to zero." },
  ];
  return {
    columns,
    exampleRows: [{ name: "Sample Staff Member", employeeId: "EMP-0001", cprNumber: "00000000", nationality: "Bahraini", department: "Kitchen", branch: "Hoora", position: "Chef", dateOfJoining: "2026-01-15", phone: "+973 1700 0000", email: "staff@example.com", employmentType: "Full-time", status: "Active", basicSalary: 0 }],
    buildCandidates: rows => {
      const seen = new Set<string>();
      return rowCandidates(rows, row => {
        const values = row.values;
        const name = excelText(values.name);
        const employeeId = excelText(values.employeeId);
        const cprNumber = excelText(values.cprNumber);
        const nationality = excelText(values.nationality);
        const department = excelText(values.department);
        const branch = excelText(values.branch);
        const position = excelText(values.position);
        const dateOfJoining = excelDate(values.dateOfJoining) ?? "";
        const employmentType = excelText(values.employmentType) || "Full-time";
        const status = excelText(values.status) || "Active";
        const basicSalary = values.basicSalary === "" ? 0 : excelNumber(values.basicSalary);
        const errors: string[] = [];
        if (!name) errors.push("Full name is required.");
        if (!employeeId) errors.push("Employee ID is required.");
        if (!cprNumber) errors.push("CPR number is required.");
        if (!nationality) errors.push("Nationality is required.");
        if (!EMPLOYEE_DEPARTMENTS.includes(department)) errors.push(`Department must be one of: ${EMPLOYEE_DEPARTMENTS.join(", ")}.`);
        if (!branch) errors.push("Branch is required.");
        if (!position) errors.push("Position is required.");
        if (!dateOfJoining) errors.push("Date of joining must be a valid date in YYYY-MM-DD format.");
        if (!EMPLOYMENT_TYPES.includes(employmentType)) errors.push(`Employment type must be one of: ${EMPLOYMENT_TYPES.join(", ")}.`);
        if (!EMPLOYEE_STATUSES.includes(status)) errors.push(`Status must be one of: ${EMPLOYEE_STATUSES.join(", ")}.`);
        if (basicSalary === null || basicSalary < 0) errors.push("Basic salary must be a valid number of zero or greater.");
        const idKey = normalized(employeeId);
        if (idKey && seen.has(idKey)) errors.push("This employee ID appears more than once in the file.");
        if (idKey && existingEmployees.some(employee => normalized(employee.employeeId ?? employee.empId) === idKey)) {
          errors.push("This employee ID already exists.");
        }
        if (idKey) seen.add(idKey);
        const data = {
          name,
          employeeId,
          cprNumber,
          nationality,
          department,
          branch,
          position,
          dateOfJoining,
          phone: excelText(values.phone),
          email: excelText(values.email),
          employmentType,
          status,
          basicSalary: basicSalary ?? 0,
        };
        return {
          label: `Row ${row.rowNumber}: ${name || employeeId || "Unnamed employee"}`,
          preview: { Employee: name || "—", "Employee ID": employeeId || "—", Department: department || "—" },
          errors,
          data: errors.length ? undefined : data,
        };
      });
    },
  };
}

const INVENTORY_CATEGORIES = [
  "Meat & Poultry", "Seafood", "Vegetables", "Dairy", "Dry Goods",
  "Spices", "Oils & Sauces", "Beverages", "Bakery", "Packaging",
];
const INVENTORY_UNITS = ["kg", "g", "L", "mL", "pcs", "rolls", "boxes", "cans", "bags"];
const INVENTORY_LOCATIONS = ["Hoora", "Muharraq", "Juffair", "Isa Town", "Zallaq", "Riffa", "Nuwaidrat", "Budaiya"];

export function inventoryImportDefinition(existingItems: any[]): ExcelImportDefinition {
  const columns: ExcelImportColumn[] = [
    { key: "item", header: "Item", required: true },
    { key: "category", header: "Category", required: true, hint: `Choose: ${INVENTORY_CATEGORIES.join(", ")}.` },
    { key: "currentStock", header: "Opening Stock", required: true, hint: "Use 0 here. Record a real opening quantity through an approved Opening Stock adjustment." },
    { key: "minStock", header: "Minimum Stock", required: true },
    { key: "unit", header: "Unit", required: true, hint: `Choose: ${INVENTORY_UNITS.join(", ")}.` },
    { key: "location", header: "Location", required: true, hint: `Choose: ${INVENTORY_LOCATIONS.join(", ")}.` },
    { key: "unitCost", header: "Unit Cost (BHD)", hint: "Optional; defaults to zero." },
  ];
  return {
    columns,
    exampleRows: [{ item: "Sample Olive Oil", category: "Oils & Sauces", currentStock: 0, minStock: 2, unit: "L", location: "Hoora", unitCost: 1.25 }],
    buildCandidates: rows => {
      const seen = new Set<string>();
      return rowCandidates(rows, row => {
        const values = row.values;
        const item = excelText(values.item);
        const category = excelText(values.category);
        const currentStock = excelNumber(values.currentStock);
        const minStock = excelNumber(values.minStock);
        const unit = excelText(values.unit);
        const location = excelText(values.location);
        const unitCost = values.unitCost === "" ? 0 : excelNumber(values.unitCost);
        const errors: string[] = [];
        if (!item) errors.push("Item name is required.");
        if (!INVENTORY_CATEGORIES.includes(category)) errors.push(`Category must be one of: ${INVENTORY_CATEGORIES.join(", ")}.`);
        if (currentStock !== 0) errors.push("Import the item with zero stock. Use an approved Opening Stock adjustment for a starting quantity.");
        if (minStock === null || minStock < 0 || !Number.isInteger(minStock)) errors.push("Minimum stock must be a whole number of zero or greater.");
        if (!INVENTORY_UNITS.includes(unit)) errors.push(`Unit must be one of: ${INVENTORY_UNITS.join(", ")}.`);
        if (!INVENTORY_LOCATIONS.includes(location)) errors.push(`Location must be one of: ${INVENTORY_LOCATIONS.join(", ")}.`);
        if (unitCost === null || unitCost < 0) errors.push("Unit cost must be a valid number of zero or greater.");
        const key = `${normalized(item)}|${normalized(location)}`;
        if (item && location && seen.has(key)) errors.push("This item and location appear more than once in the file.");
        if (item && location && existingItems.some(existing =>
          normalized(existing.item) === normalized(item) && normalized(existing.location) === normalized(location),
        )) errors.push("This item already exists at this location.");
        if (item && location) seen.add(key);
        const data = { item, category, currentStock, minStock, unit, location, unitCost };
        return {
          label: `Row ${row.rowNumber}: ${item || "Unnamed inventory item"}`,
          preview: { Item: item || "—", Location: location || "—", "Opening Stock": currentStock ?? "—" },
          errors,
          data: errors.length ? undefined : data,
        };
      });
    },
  };
}