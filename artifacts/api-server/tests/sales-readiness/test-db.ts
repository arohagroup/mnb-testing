import { drizzle } from "drizzle-orm/pg-proxy";
export * from "../../../../lib/db/src/schema";
let handler: (sql: string, params?: any[]) => Promise<any>;
export function setQueryHandler(next: typeof handler) { handler = next; }
export const pool = {
  query: (sql: string, params: any[] = []) => handler(sql, params),
  connect: async () => ({
    query: (sql: string, params: any[] = []) => handler(sql, params),
    release() {},
  }),
};
export const db = drizzle(async (sql, params) => {
  const result = await handler(sql, params);
  return { rows: result.rows.map((row: any) => Object.values(row)) };
});
