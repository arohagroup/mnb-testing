import assert from "node:assert/strict";
import test from "node:test";
import {
  convertLegacyVoucherNumber,
  extractYearMonth,
  formatVoucherNumber,
  isNewVoucherNumberFormat,
  nextMonthlyVoucherNumber,
  parseLegacyVoucherNumber,
} from "../../src/lib/voucher-numbering";
import { buildMigrationPlan } from "../../src/lib/voucher-number-migration";

test("formats voucher and expense numbers as [Type][YYYY]-[MM]-[NNN] with no hyphen after prefix", () => {
  assert.equal(formatVoucherNumber("RV", "2026", "12", 3), "RV2026-12-003");
  assert.equal(formatVoucherNumber("EXP", "2026", "12", 1), "EXP2026-12-001");
  assert.equal(formatVoucherNumber("JV", "2026", "12", 1), "JV2026-12-001");
  assert.equal(formatVoucherNumber("BPV", "2026", "11", 4), "BPV2026-11-004");
  assert.equal(formatVoucherNumber("PCV", "2026", "01", 12), "PCV2026-01-012");
  assert.equal(formatVoucherNumber("jv", "2026", "07", 1000), "JV2026-07-1000");
});

test("extracts year and month from ISO dates, full timestamps, and fallback dates", () => {
  assert.deepEqual(extractYearMonth("2026-12-18"), { year: "2026", month: "12" });
  assert.deepEqual(extractYearMonth("2026-11-10T00:00:00.000+00:00"), { year: "2026", month: "11" });
  assert.deepEqual(extractYearMonth(null, "2026-10-31T09:00:00.000Z"), { year: "2026", month: "10" });
});

test("converts legacy voucher/expense numbers while preserving serial and handling idempotency", () => {
  assert.equal(convertLegacyVoucherNumber("RV-2026-003", "2026-12-18"), "RV2026-12-003");
  assert.equal(convertLegacyVoucherNumber("EXP-2026-001", "2026-11-10"), "EXP2026-11-001");
  assert.equal(convertLegacyVoucherNumber("JV-2026-001", "2026-11-10"), "JV2026-11-001");
  assert.equal(convertLegacyVoucherNumber("JV-2026-009", "2026-11-10T00:00:00.000+00:00"), "JV2026-11-009");
  assert.equal(convertLegacyVoucherNumber("PCV-2026-0007", "2026-08-05"), "PCV2026-08-007");
  assert.equal(convertLegacyVoucherNumber("RV2026-12-003", "2026-12-18"), "RV2026-12-003");
  assert.equal(isNewVoucherNumberFormat("RV2026-12-003"), true);
  assert.equal(isNewVoucherNumberFormat("RV-2026-003"), false);
  assert.deepEqual(parseLegacyVoucherNumber("BPV-2026-004"), { prefix: "BPV", year: "2026", serial: "004" });
});

test("monthly sequence resets per month and increments sequentially under advisory lock", async () => {
  const existing = ["JV2026-11-001", "JV2026-11-002", "EXP2026-12-001"];
  const locks: string[] = [];
  const client = {
    async query(sql: string, params: any[] = []) {
      if (/pg_advisory_xact_lock/i.test(sql)) {
        locks.push(params[0]);
        return { rows: [] };
      }
      const prefix = String(params[0]);
      const max = existing
        .filter((no) => no.startsWith(prefix))
        .map((no) => Number(no.slice(prefix.length)))
        .reduce((acc, n) => Math.max(acc, n), 0);
      return { rows: [{ next: String(max + 1) }] };
    },
  };

  const novNext = await nextMonthlyVoucherNumber(client, "journal_entries", "JV", "2026-11-28");
  assert.equal(novNext, "JV2026-11-003");
  existing.push(novNext);

  const decFirst = await nextMonthlyVoucherNumber(client, "journal_entries", "JV", "2026-12-01");
  assert.equal(decFirst, "JV2026-12-001");

  const expDecSecond = await nextMonthlyVoucherNumber(client, "expenses", "EXP", "2026-12-15");
  assert.equal(expDecSecond, "EXP2026-12-002");

  const pcvDecFirst = await nextMonthlyVoucherNumber(client, "petty_cash_vouchers", "PCV", "2026-12-15");
  assert.equal(pcvDecFirst, "PCV2026-12-001");

  assert.deepEqual(locks, [
    "voucher_number:journal_entries:JV2026-11-",
    "voucher_number:journal_entries:JV2026-12-",
    "voucher_number:expenses:EXP2026-12-",
    "voucher_number:petty_cash_vouchers:PCV2026-12-",
  ]);
});

test("migration planner detects duplicate target numbers and skips already-migrated rows", () => {
  const cleanPlan = buildMigrationPlan("journal_entries", [
    { id: "1", no: "RV-2026-003", date: "2026-12-18" },
    { id: "2", no: "JV2026-12-001", date: "2026-12-01" },
  ]);
  assert.equal(cleanPlan.planned.length, 1);
  assert.equal(cleanPlan.planned[0].newNo, "RV2026-12-003");
  assert.equal(cleanPlan.skippedAlreadyMigrated, 1);
  assert.equal(cleanPlan.duplicates.length, 0);

  const collidingPlan = buildMigrationPlan("journal_entries", [
    { id: "1", no: "RV-2026-003", date: "2026-12-18" },
    { id: "2", no: "RV2026-12-003", date: "2026-12-19" },
  ]);
  assert.equal(collidingPlan.duplicates.length, 1);
  assert.equal(collidingPlan.duplicates[0].newNo, "RV2026-12-003");
});
