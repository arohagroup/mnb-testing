const SUPPORTED_VOUCHER_TABLES = ["journal_entries", "expenses", "petty_cash_vouchers"] as const;
export type VoucherNumberTable = (typeof SUPPORTED_VOUCHER_TABLES)[number];

const LEGACY_VOUCHER_RE = /^([A-Z0-9]+)-(\d{4})-(\d+)$/;
const NEW_VOUCHER_RE = /^([A-Z0-9]+)(\d{4})-(\d{2})-(\d{3,})$/;

export function extractYearMonth(
  date: string | Date | null | undefined,
  fallbackDate?: string | Date | null,
): { year: string; month: string } {
  const candidates = [date, fallbackDate];
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (candidate instanceof Date && !Number.isNaN(candidate.getTime())) {
      const iso = candidate.toISOString();
      return { year: iso.slice(0, 4), month: iso.slice(5, 7) };
    }
    const raw = String(candidate).trim();
    const match = raw.match(/^(\d{4})-(\d{2})(?:-\d{2})?/);
    if (match) {
      const monthNum = Number(match[2]);
      if (monthNum >= 1 && monthNum <= 12) {
        return { year: match[1], month: match[2] };
      }
    }
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      const iso = parsed.toISOString();
      return { year: iso.slice(0, 4), month: iso.slice(5, 7) };
    }
  }
  const now = new Date().toISOString();
  return { year: now.slice(0, 4), month: now.slice(5, 7) };
}

export function formatVoucherNumber(
  prefix: string,
  year: string,
  month: string,
  serial: number | bigint | string,
  width = 3,
): string {
  const cleanPrefix = String(prefix ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]+$/.test(cleanPrefix)) {
    throw new Error(`Invalid voucher prefix: "${prefix}"`);
  }
  if (!/^\d{4}$/.test(year)) {
    throw new Error(`Invalid voucher year: "${year}"`);
  }
  const monthNum = Number(month);
  if (!/^\d{2}$/.test(month) || monthNum < 1 || monthNum > 12) {
    throw new Error(`Invalid voucher month: "${month}"`);
  }
  if (!Number.isInteger(width) || width < 1 || width > 8) {
    throw new Error(`Invalid voucher serial width: ${width}`);
  }
  const serialText = String(serial).replace(/^0+(?=\d)/, "");
  if (!/^\d+$/.test(serialText)) {
    throw new Error(`Invalid voucher serial: "${serial}"`);
  }
  return `${cleanPrefix}${year}-${month}-${serialText.padStart(width, "0")}`;
}

export function isNewVoucherNumberFormat(no: string): boolean {
  return NEW_VOUCHER_RE.test(String(no ?? "").trim());
}

export function parseLegacyVoucherNumber(no: string): {
  prefix: string;
  year: string;
  serial: string;
} | null {
  const match = String(no ?? "").trim().match(LEGACY_VOUCHER_RE);
  if (!match) return null;
  return { prefix: match[1], year: match[2], serial: match[3] };
}

/**
 * Converts a legacy voucher/expense number (e.g. RV-2026-003) into the new
 * monthly format ([Type][Year]-[Month]-[Serial], e.g. RV2026-12-003) using the
 * record's voucher/creation date for the 2-digit month while preserving the
 * existing serial number zero-padded to at least `width` digits.
 *
 * Returns null if the number does not match the legacy format and is not
 * already in the new format.
 */
export function convertLegacyVoucherNumber(
  no: string,
  recordDate: string | Date | null | undefined,
  fallbackDate?: string | Date | null,
  width = 3,
): string | null {
  const trimmed = String(no ?? "").trim();
  if (isNewVoucherNumberFormat(trimmed)) return trimmed;
  const parsed = parseLegacyVoucherNumber(trimmed);
  if (!parsed) return null;
  const { month } = extractYearMonth(recordDate, fallbackDate);
  return formatVoucherNumber(parsed.prefix, parsed.year, month, parsed.serial, width);
}

/**
 * Generates the next sequential voucher/expense number for a table and voucher
 * prefix in the format [VoucherType][YYYY]-[MM]-[NNN], resetting monthly under
 * a transaction-scoped PostgreSQL advisory lock.
 */
export async function nextMonthlyVoucherNumber(
  client: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> },
  table: VoucherNumberTable,
  prefix: string,
  date: string | Date,
  width = 3,
): Promise<string> {
  if (!SUPPORTED_VOUCHER_TABLES.includes(table)) {
    throw new Error(`Unsupported voucher-number table: "${table}"`);
  }
  const cleanPrefix = String(prefix ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]+$/.test(cleanPrefix) || !Number.isInteger(width) || width < 1 || width > 8) {
    throw new Error("Invalid voucher-number format");
  }
  const { year, month } = extractYearMonth(date);
  const seriesPrefix = `${cleanPrefix}${year}-${month}-`;

  await client.query(
    "SELECT pg_advisory_xact_lock(hashtext($1))",
    [`voucher_number:${table}:${seriesPrefix}`],
  );
  const result = await client.query(
    `SELECT COALESCE(MAX(substring(no from length($1)+1)::bigint), 0) + 1 AS next
     FROM ${table}
     WHERE starts_with(no, $1) AND substring(no from length($1)+1) ~ '^[0-9]+$'`,
    [seriesPrefix],
  );
  return formatVoucherNumber(cleanPrefix, year, month, result.rows[0]?.next ?? 1, width);
}
