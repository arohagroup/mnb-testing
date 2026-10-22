/** Explicit branch overrides; never reinterpret an account's branch or balance. */
export function resolveFinanceMappings(value: unknown, branch?: string): Record<string, any> {
  const stored = typeof value === "string" ? JSON.parse(value) : (value ?? {});
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
    throw new Error("Stored finance account mappings must be an object");
  }
  const { branchMappings, ...base } = stored;
  const override = branch && branchMappings && Object.hasOwn(branchMappings, branch)
    ? branchMappings[branch] : undefined;
  if (!override) return base;
  if (typeof override !== "object" || Array.isArray(override) || override.branchMappings) {
    throw new Error("Invalid branch finance account mappings");
  }
  const resolved = { ...base, ...override };
  for (const field of ["bankAccounts", "paymentMethodAccounts", "expenseCategoryAccounts", "purchaseCategoryAccounts"]) {
    if (base[field] || override[field]) resolved[field] = { ...base[field], ...override[field] };
  }
  return resolved;
}
