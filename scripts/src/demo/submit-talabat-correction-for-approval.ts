import assert from "node:assert/strict";
import { connect } from "./database.mjs";
import { submitForApprovalInTransaction } from "../../../artifacts/api-server/src/lib/approval-links.ts";

async function main() {
  const { client } = await connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `SELECT id,no,date,status,description FROM journal_entries
       WHERE no=ANY($1::text[]) ORDER BY no FOR UPDATE`,
      [["JV-2026-009", "JV-2026-010"]],
    );
    assert.equal(result.rowCount, 2, "Both correction drafts must exist.");
    assert(result.rows.every(row => row.status === "Draft"),
      "Both correction entries must still be drafts.");

    const submitted = [];
    for (const journal of result.rows) {
      const approval = await submitForApprovalInTransaction(client, {
        type: "Journal Entry",
        sourceType: "journal_entry",
        sourceId: journal.id,
        sourceNo: journal.no,
        sourcePath: "/finance/journal-entries",
        submittedById: "replit-agent",
        submittedBy: "Replit Agent (user-confirmed correction)",
        date: journal.date,
        description: journal.description,
      });
      submitted.push({
        journalNo: journal.no,
        journalId: journal.id,
        approvalId: approval.id,
        approvalStatus: approval.status,
      });
    }

    await client.query("COMMIT");
    console.log(JSON.stringify({
      submitted,
      message: "Both corrections are pending Finance approval; no account balances have changed yet.",
    }, null, 2));
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

await main();
