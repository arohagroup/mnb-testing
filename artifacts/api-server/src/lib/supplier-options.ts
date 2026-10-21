type Client = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };
export type SupplierOptions = { categories: string[]; paymentTerms: string[]; deletableCategories: string[] };
export type SupplierOptionInput = { kind: "category" | "paymentTerm"; name: string };
const KEYS = { categories: "supplier_categories", paymentTerms: "supplier_payment_terms" };
const DEFAULTS: Pick<SupplierOptions, "categories" | "paymentTerms"> = {
  categories: ["Produce", "Meat & Poultry", "Seafood", "Dairy & Eggs", "Beverages", "Dry Goods", "Packaging", "Cleaning Supplies", "Equipment"],
  paymentTerms: ["Net 7", "Net 15", "Net 30", "Net 45", "Net 60", "Cash on Delivery"],
};
const normalize = (name: string) => name.trim().replace(/\s+/g, " ");
function unique(values: string[]) {
  const seen = new Set<string>();
  return values.map(normalize).filter(name => {
    const key = name.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function loadSupplierOptions(client: Client): Promise<SupplierOptions> {
  const { rows: settings } = await client.query(
    "SELECT key,value FROM company_settings WHERE key=ANY($1::text[])", [Object.values(KEYS)],
  );
  const saved = new Map<string, string[]>();
  for (const setting of settings) {
    const value = typeof setting.value === "string" ? JSON.parse(setting.value) : setting.value;
    if (!Array.isArray(value) || value.some(name => typeof name !== "string")) {
      throw new Error("Saved supplier options are invalid");
    }
    saved.set(setting.key, value);
  }
  const { rows: suppliers } = await client.query("SELECT category,payment_terms FROM vendors");
  const categories = unique([...DEFAULTS.categories, ...(saved.get(KEYS.categories) ?? []),
    ...suppliers.map(row => row.category).filter(value => typeof value === "string")]);
  const protectedCategories = new Set([
    ...DEFAULTS.categories,
    ...suppliers.map(row => row.category).filter(value => typeof value === "string"),
  ].map(value => normalize(value).toLowerCase()));
  return {
    categories,
    deletableCategories: categories.filter(name => !protectedCategories.has(name.toLowerCase())),
    paymentTerms: unique([...DEFAULTS.paymentTerms, ...(saved.get(KEYS.paymentTerms) ?? []),
      ...suppliers.map(row => row.payment_terms).filter(value => typeof value === "string")]),
  };
}

/** Caller owns the transaction. Serialize saves to prevent duplicate/lost options. */
export async function addSupplierOption(client: Client, input: SupplierOptionInput): Promise<SupplierOptions> {
  const name = normalize(input.name);
  if (!name || name.length > 64 || !["category", "paymentTerm"].includes(input.kind)) {
    throw Object.assign(new Error("Enter a name between 1 and 64 characters."), { statusCode: 400 });
  }
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["supplier-option-settings"]);
  const options = await loadSupplierOptions(client);
  const field = input.kind === "category" ? "categories" : "paymentTerms";
  if (options[field].some(value => value.toLowerCase() === name.toLowerCase())) {
    throw Object.assign(new Error("This option already exists. Select it from the dropdown."), { statusCode: 409 });
  }
  options[field].push(name);
  if (input.kind === "category") options.deletableCategories.push(name);
  await client.query(
    "INSERT INTO company_settings(key,value) VALUES ($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value",
    [KEYS[field], JSON.stringify(options[field])],
  );
  return options;
}

/** Removes only unused custom choices, never supplier records or built-in options. */
export async function removeSupplierCategory(client: Client, rawName: string): Promise<SupplierOptions> {
  const name = normalize(rawName);
  if (!name || name.length > 64) {
    throw Object.assign(new Error("Choose a valid category name."), { statusCode: 400 });
  }
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["supplier-option-settings"]);
  // Keep the usage check consistent while concurrent supplier writes finish or wait.
  await client.query("LOCK TABLE vendors IN SHARE MODE");
  const options = await loadSupplierOptions(client);
  const category = options.categories.find(value => value.toLowerCase() === name.toLowerCase());
  if (!category) throw Object.assign(new Error("This category no longer exists."), { statusCode: 404 });
  if (DEFAULTS.categories.some(value => value.toLowerCase() === category.toLowerCase())) {
    throw Object.assign(new Error("Built-in categories cannot be deleted."), { statusCode: 409 });
  }
  if (!options.deletableCategories.includes(category)) {
    throw Object.assign(new Error("This category is used by a supplier and cannot be deleted."), { statusCode: 409 });
  }
  await client.query(
    "INSERT INTO company_settings(key,value) VALUES ($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value",
    [KEYS.categories, JSON.stringify(options.categories.filter(value => value !== category))],
  );
  return loadSupplierOptions(client);
}
