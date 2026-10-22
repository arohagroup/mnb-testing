type QueryResult = { rows: unknown[]; rowCount: number; command: string; oid: number; fields: unknown[] };
type QueryHandler = (sql: string, params?: unknown[]) => Promise<QueryResult>;

let handler: QueryHandler = async () => ({
  rows: [],
  rowCount: 0,
  command: "SELECT",
  oid: 0,
  fields: [],
});

export function setFinanceTestQueryHandler(next: QueryHandler) {
  handler = next;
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

export const expenses = { date: "date", amount: "amount", branch: "branch" };
export const purchaseOrders = {};
export const purchaseOrderLines = {};
export const vendorPayments = {};
export const db = {
  select() {
    return {
      from() {
        return {
          async orderBy() {
            return (await handler("SELECT * FROM expenses ORDER BY date")).rows;
          },
          async where() {
            return [];
          },
        };
      },
    };
  },
};