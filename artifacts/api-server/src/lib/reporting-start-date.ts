type Reader = { query: (sql: string, values?: any[]) => Promise<{ rows: any[] }> };

/** Production reporting includes data from 2026-10-01. Only an explicitly
 * labelled, isolated local demo may expose its own earlier comparison history. */
export async function reportingStartDate(reader: Reader, liveCutoff = "2026-10-01") {
  if (process.env.NODE_ENV === "production" || process.env.USE_PRODUCTION_DATABASE !== "false" ||
      process.env.NEON_DATABASE_URL || !process.env.DATABASE_URL) return liveCutoff;
  const target = new URL(process.env.DATABASE_URL);
  if (!["helium", "heliumdb", "localhost", "127.0.0.1", "::1", "[::1]"].includes(target.hostname) ||
      target.pathname !== "/heliumdb") return liveCutoff;
  if (process.env.PRODUCTION_NEON_DATABASE_URL) {
    const production = new URL(process.env.PRODUCTION_NEON_DATABASE_URL);
    if (production.hostname === target.hostname && production.pathname === target.pathname) return liveCutoff;
  }
  const { rows } = await reader.query("SELECT value FROM company_settings WHERE key=$1", ["demo_dataset"]);
  if (!rows[0]) return liveCutoff;
  const marker = JSON.parse(rows[0].value);
  if (marker.label !== "DEMO DATA — NOT REAL BUSINESS PERFORMANCE" || typeof marker.from !== "string") {
    throw new Error("Invalid demo dataset reporting marker");
  }
  const date = new Date(`${marker.from}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(marker.from) || !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== marker.from) throw new Error("Invalid demo reporting start date");
  return marker.from;
}
