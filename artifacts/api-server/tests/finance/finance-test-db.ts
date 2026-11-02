type QueryResult = { rows: unknown[]; rowCount: number; command: string; oid: number; fields: unknown[] };
type QueryHandler = (sql: string, params?: unknown[]) => Promise<QueryResult>;

let handler: QueryHandler = async () => ({
  rows: [],
  rowCount: 0,
  command: "SELECT",
  oid: 0,
  fields: [],
});
let invoiceFixtures: { invoices: any[]; lines: any[] } = { invoices: [], lines: [] };

export function setFinanceTestQueryHandler(next: QueryHandler) {
  handler = next;
}

export function setInvoiceTestFixtures(invoices: any[], lines: any[] = []) {
  invoiceFixtures = { invoices, lines };
}

function normalizeQuery(query: unknown, params: unknown[] = []) {
    const sql = typeof query === "string"
      ? query
      : String((query as { text?: unknown })?.text ?? query);
    return handler(sql, params);
}

export const pool = {
  query: normalizeQuery,
  async connect() {
    return {
      query: normalizeQuery,
      release() {},
    };
  },
};

export const expenses = { date: "date", amount: "amount", branch: "branch", approvalStatus: "approval_status" };
export const backOfficeInvoices = { date: "date" };
export const invoiceLines = { invoiceId: "invoiceId" };
export const purchaseOrders = {};
export const purchaseOrderLines = {};
export const vendorPayments = {};
export const db = {
  select() {
    return {
      from(table: unknown) {
        const rows = table === backOfficeInvoices
          ? invoiceFixtures.invoices
          : table === invoiceLines
            ? invoiceFixtures.lines
            : [];
        return {
          then(resolve: (value: any[]) => unknown, reject?: (error: unknown) => unknown) {
            return Promise.resolve(rows).then(resolve, reject);
          },
          async orderBy() {
            if (table === backOfficeInvoices) return invoiceFixtures.invoices;
            if (table === invoiceLines) return invoiceFixtures.lines;
            return (await handler("SELECT * FROM expenses ORDER BY date")).rows;
          },
          async where() {
            if (table === backOfficeInvoices) return invoiceFixtures.invoices;
            if (table === invoiceLines) return invoiceFixtures.lines;
            return [];
          },
        };
      },
    };
  },
};