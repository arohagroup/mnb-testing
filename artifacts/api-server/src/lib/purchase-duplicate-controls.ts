type Client = { query(sql: string, params?: any[]): Promise<{ rows: any[] }> };
const normalized = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const conflict = (message: string): never => { throw Object.assign(new Error(message), { statusCode: 409 }); };

/** Serialize duplicate checks with the insert/update in the caller's transaction. No backfill or DDL. */
export async function assertUniqueSupplierInvoice(client: Client, vendor: string, reference: string, excludeId = 0) {
  const supplier = normalized(vendor), number = normalized(reference);
  if (!number) return; // Legacy/direct invoices can have only the generated PUR reference.
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`supplier_invoice:${supplier}:${number}`]);
  const duplicate = (await client.query(
    `SELECT no FROM purchase_entries
     WHERE lower(regexp_replace(btrim(vendor),'\\s+',' ','g'))=$1
       AND lower(regexp_replace(btrim(invoice_no),'\\s+',' ','g'))=$2
       AND id<>$3 AND status<>'Cancelled' LIMIT 1`, [supplier, number, excludeId],
  )).rows[0];
  if (duplicate) conflict(`Supplier invoice ${reference.trim()} is already recorded as ${duplicate.no}. Open that invoice instead of creating another.`);
}

export async function assertUniquePaymentReference(client: Client, payment: any, excludeId = "") {
  const reference = normalized(payment.reference);
  if (!reference || payment.status === "Cancelled") return;
  const supplier = normalized(payment.vendorName);
  const banks = payment.method === "Cash" ? [] : (await client.query("SELECT id,code,name,bank_name FROM bank_accounts")).rows;
  const bankKey = (value: unknown) => {
    const matches = banks.filter(b => [b.id, b.code, b.name, b.bank_name].some(v => v && normalized(v) === normalized(value)));
    return normalized(matches.length === 1 ? matches[0].id : value);
  };
  const bank = payment.method === "Cash" ? "cash" : bankKey(payment.bank);
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`supplier_payment:${reference}`]);
  const rows = (await client.query(
    `SELECT id,no,method,bank,vendor_name,reference FROM vendor_payments
     WHERE lower(regexp_replace(btrim(reference),'\\s+',' ','g'))=$1 AND id<>$2 AND status<>'Cancelled'`,
    [reference, excludeId],
  )).rows;
  const duplicate = rows.find(p => p.method === payment.method && (payment.method === "Cash"
    ? normalized(p.vendor_name) === supplier : bankKey(p.bank) === bank));
  if (duplicate) conflict(`Payment reference ${String(payment.reference).trim()} is already recorded as ${duplicate.no}. Check that payment before retrying.`);
}
