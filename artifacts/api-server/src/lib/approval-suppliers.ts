type QueryClient = {
  query: (sql: string, params?: any[]) => Promise<{ rows: any[] }>;
};

/** Resolve names from linked supplier records, never from free-text descriptions. */
export async function addApprovalSupplierNames(client: QueryClient, approvals: any[]) {
  const supplierIds = [...new Set(
    approvals.filter(row => row.source_type === "vendor" && row.source_id)
      .map(row => String(row.source_id)),
  )];
  const suppliers = supplierIds.length
    ? (await client.query("SELECT id,name FROM vendors WHERE id=ANY($1::text[])", [supplierIds])).rows
    : [];
  const names = new Map(suppliers.map(row => [String(row.id), row.name]));
  return approvals.map(row => ({
    ...row,
    supplier_name: row.source_type === "vendor"
      ? names.get(String(row.source_id)) ?? null
      : null,
  }));
}
