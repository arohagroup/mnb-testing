import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { connect } from "./database.mjs";

const sourceNo = "JV-2026-008";
const correctionDate = "2026-10-28";
const receivableId = "acc-1791032097332";
const salesId = "98a464e9-7f38-4d3d-b8a6-f481486f347a";
const makerName = "Replit Agent (user-confirmed correction)";
const makerId = "replit-agent";
const reason =
  "The user confirmed this was an ordinary sale; the original debit/credit orientation was reversed.";

async function main() {
  const { client } = await connect();
  try {
    await client.query("BEGIN");
    const markerResult = await client.query(
      "SELECT value FROM company_settings WHERE key=$1",
      ["demo_dataset"],
    );
    assert.equal(markerResult.rowCount, 1, "The isolated demo-dataset marker is required.");
    const marker = typeof markerResult.rows[0].value === "string"
      ? JSON.parse(markerResult.rows[0].value)
      : markerResult.rows[0].value;
    assert.equal(marker.to, correctionDate, "Correction date must match the demo reporting cutoff.");

    const sourceResult = await client.query(
      "SELECT * FROM journal_entries WHERE no=$1 FOR UPDATE",
      [sourceNo],
    );
    assert.equal(sourceResult.rowCount, 1, "Source journal must exist exactly once.");
    const source = sourceResult.rows[0];
    assert.equal(source.status, "Posted", "Source journal must remain posted.");
    assert.equal(source.branch, "Head Office", "Unexpected source branch.");
    const sourceLines = typeof source.lines === "string" ? JSON.parse(source.lines) : source.lines;
    assert.equal(sourceLines.length, 2, "Expected a two-line sale journal.");

    const lineByAccount = new Map(sourceLines.map(line => [line.accountId, line]));
    const originalReceivableLine = lineByAccount.get(receivableId);
    const originalSalesLine = lineByAccount.get(salesId);
    assert(originalReceivableLine && originalSalesLine, "Expected Talabat AR and Sales accounts.");
    assert.equal(Number(originalReceivableLine.debit), 0);
    assert.equal(Number(originalReceivableLine.credit), 50000);
    assert.equal(Number(originalSalesLine.debit), 50000);
    assert.equal(Number(originalSalesLine.credit), 0);

    const accountResult = await client.query(
      "SELECT id,name,type,branch,status,balance FROM accounts WHERE id=ANY($1::text[]) FOR UPDATE",
      [[receivableId, salesId]],
    );
    assert.equal(accountResult.rowCount, 2, "Both source accounts must exist.");
    const receivable = accountResult.rows.find(row => row.id === receivableId);
    const sales = accountResult.rows.find(row => row.id === salesId);
    assert.equal(receivable.type, "Assets");
    assert.equal(sales.type, "Revenue");
    assert.equal(receivable.branch, "Head Office");
    assert.equal(sales.branch, "Head Office");
    assert(accountResult.rows.every(row => row.status === "Active"));
    assert.equal(Number(receivable.balance), -51500, "Receivables changed; review before correcting.");
    assert.equal(Number(sales.balance), -50000, "Talabat Sales changed; review before correcting.");

    const existing = await client.query(
      `SELECT id,no,status FROM journal_entries
       WHERE reference_no=ANY($1::text[])
          OR description LIKE $2
          OR description LIKE $3
       FOR UPDATE`,
      [
        [`REVERSAL:${sourceNo}`, `CORRECTION:${sourceNo}`],
        `%Reversal of journal % (${sourceNo})%`,
        `%Corrected ordinary sale replacing ${sourceNo}%`,
      ],
    );
    assert.equal(existing.rowCount, 0, "A correction draft already exists; refusing to duplicate it.");

    const voucherType = source.voucher_type || "JV";
    const prefix = `${voucherType}-${correctionDate.slice(0, 4)}-`;
    async function nextVoucherNumber() {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext($1))",
        [`voucher_number:${prefix}`],
      );
      const result = await client.query(
        `SELECT COALESCE(MAX(substring(no from length($1)+1)::bigint),0)+1 AS next
         FROM journal_entries
         WHERE starts_with(no,$1)
           AND substring(no from length($1)+1) ~ '^[0-9]+$'`,
        [prefix],
      );
      return `${prefix}${String(result.rows[0].next).padStart(3, "0")}`;
    }

    const reversalLines = sourceLines.map(line => ({
      ...line,
      debit: Number(line.credit ?? 0),
      credit: Number(line.debit ?? 0),
    }));
    const replacementLines = [
      {
        accountId: receivableId,
        debit: 50000,
        credit: 0,
        branch: "Head Office",
        costCenter: "",
        description: `Corrected sale replacing ${sourceNo}`,
      },
      {
        accountId: salesId,
        debit: 0,
        credit: 50000,
        branch: "Head Office",
        costCenter: "",
        description: `Corrected sale replacing ${sourceNo}`,
      },
    ];
    const timestamp = new Date().toISOString();

    async function insertDraft({ referenceNo, description, lines, history }) {
      const id = `je-${randomUUID()}`;
      const no = await nextVoucherNumber();
      const result = await client.query(
        `INSERT INTO journal_entries
          (id,no,date,branch,voucher_type,reference_no,description,status,created_by,lines,approval_history)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'Draft',$8,$9::jsonb,$10::jsonb)
         RETURNING id,no,date,branch,reference_no,description,status`,
        [
          id,
          no,
          correctionDate,
          source.branch,
          voucherType,
          referenceNo,
          description,
          makerName,
          JSON.stringify(lines),
          JSON.stringify(history),
        ],
      );
      return result.rows[0];
    }

    const reversal = await insertDraft({
      referenceNo: `REVERSAL:${source.reference_no || source.no}`,
      description: `Reversal of journal ${source.id} (${source.no}) — ${reason}`,
      lines: reversalLines,
      history: [{
        date: timestamp,
        action: "Reversal Draft Created",
        by: makerName,
        actorId: makerId,
        originalJournalId: source.id,
        originalJournalNo: source.no,
        reason,
      }],
    });
    const replacement = await insertDraft({
      referenceNo: `CORRECTION:${source.no}`,
      description: `Corrected ordinary sale replacing ${source.no} — user-confirmed correction`,
      lines: replacementLines,
      history: [{
        date: timestamp,
        action: "Correction Draft Created",
        by: makerName,
        actorId: makerId,
        originalJournalId: source.id,
        originalJournalNo: source.no,
        reason,
      }],
    });

    await client.query("COMMIT");
    console.log(JSON.stringify({
      sourceJournal: source.no,
      drafts: [reversal, replacement],
      status: "Draft only; each entry must go through Finance approval and posting.",
      expectedReceivableAfterBothAreApprovedAndPosted: 48500,
      expectedTalabatSalesBalanceAfterBothAreApprovedAndPosted: 50000,
    }, null, 2));
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

await main();
