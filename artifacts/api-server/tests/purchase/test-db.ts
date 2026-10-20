let connection: any;
let pending: Promise<unknown> = Promise.resolve();
export const attachConnection = (client: any) => { connection = client; pending = Promise.resolve(); };
const query = (text: string, values?: any[]) => {
  const run = pending.then(async () => {
    // Keep the real outer transaction open, pinning one PgBouncer backend.
    // Handler transaction boundaries become local savepoints only in this test adapter.
    if (text === "BEGIN") return connection.query("SAVEPOINT purchase_api");
    if (text === "COMMIT") return connection.query("RELEASE SAVEPOINT purchase_api");
    if (text === "ROLLBACK") {
      await connection.query("ROLLBACK TO SAVEPOINT purchase_api");
      return connection.query("RELEASE SAVEPOINT purchase_api");
    }
    return connection.query(text, values);
  });
  pending = run.catch(() => undefined);
  return run;
};
export const pool = {
  query,
  connect: async () => ({
    query,
    release: () => undefined,
  }),
};
