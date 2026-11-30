import { purchaseOrders, purchaseOrderLines } from "../../../../lib/db/src/schema/procurement";
import { PgDialect } from "drizzle-orm/pg-core";
export { purchaseOrders, purchaseOrderLines, vendorPayments } from "../../../../lib/db/src/schema/procurement";

export const state = {
  orders: [] as any[], lines: [] as any[], queries: [] as string[],
  vat: { vatRegistered: true, vatRate: 10 },
  failLines: false,
};

function whereId(condition: any): string {
  return condition.queryChunks.find((chunk: any) => chunk?.constructor?.name === "Param")?.value;
}
function records(table: unknown) { return table === purchaseOrders ? state.orders : state.lines; }
export const pool = {
  async query(sql: string) {
    state.queries.push(sql);
    if (sql.includes("FROM tax_settings")) return { rows: [{ data: state.vat }] };
    if (sql.includes("FROM vendors")) return { rows: [{ id: "v1", name: "ABC Spice Supplier", status: "Active" }] };
    if (sql.includes("FROM branches")) return { rows: [{ name: "Isa Town" }] };
    if (sql.includes("FROM purchase_returns") || sql.includes("FROM vendor_payments") || sql.includes("FROM goods_receiving")) return { rows: [] };
    throw new Error(`Unexpected SQL: ${sql}`);
  },
};
export const db: any = {
  async execute(statement: any) {
    const query = new PgDialect().sqlToQuery(statement);
    if (query.sql.includes("FROM inventory_catalog")) return { rows: [] };
    if (query.sql.includes("FROM inventory_items")) return { rows: [
      { id: "SPICES-ISA", item: "Spices", location: "Isa Town", catalog_id: null },
    ] };
    return { rows: [] };
  },
  select() {
    return { from(table: unknown) {
      return {
        async orderBy() { return structuredClone(records(table)); },
        async where(condition: any) {
          const key = table === purchaseOrders ? "id" : "poId";
          return structuredClone(records(table).filter(row => row[key] === whereId(condition)));
        },
        then(resolve: any, reject: any) { return Promise.resolve(structuredClone(records(table))).then(resolve, reject); },
      };
    } };
  },
  insert(table: unknown) {
    return { values(values: any) {
      if (table === purchaseOrderLines && state.failLines) throw new Error("Simulated line failure");
      const rows = (Array.isArray(values) ? values : [values]).map(row => ({
        ...(table === purchaseOrderLines ? { id: state.lines.length + 1 } : {}),
        ...row,
      }));
      records(table).push(...structuredClone(rows));
      return Object.assign(Promise.resolve(rows), { returning: async () => structuredClone(rows) });
    } };
  },
  update(table: unknown) {
    return { set(values: any) { return { where(condition: any) { return { async returning() {
      const row = records(table).find(row => row.id === whereId(condition));
      if (!row) return [];
      Object.assign(row, values);
      return structuredClone([row]);
    } }; } }; } };
  },
  delete() {
    return { async where(condition: any) {
      state.lines = state.lines.filter(row => row.poId !== whereId(condition));
    } };
  },
  async transaction(callback: (client: any) => Promise<any>) {
    const snapshot = structuredClone({ orders: state.orders, lines: state.lines });
    try { return await callback(db); }
    catch (error) { Object.assign(state, snapshot); throw error; }
  },
};
