import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { connect } from "./database.mjs";

const journalNos = ["JV-2026-009", "JV-2026-010"];
const submittedBy = "Replit Agent (user-confirmed correction)";
const submittedById = "replit-agent";

async function main() {
  const { client } = await connect();
  try {
    await client.query("BEGIN");
    const journalsResult = await client.query(
      `SELECT id,no,date,branch,status,description,lines FROM journal_entries
       WHERE no=ANY($1::text[]) ORDER BY no FOR UPDATE`,
      [journalNos],
    );
    assert.equal(journalsResult.rowCount, 2, "Both correction drafts must exist.");
    const existingApproval = await client.query(
      `SELECT source_no,status FROM approvals
       WHERE source_type='journal_entry' AND source_id=ANY($1::text[])`,
      [journalsResult.rows.map(row => row.id)],
    );
    assert.equal(existingApproval.rowCount, 0, "Correction approval requests already exist.");

    const accounts = await client.query(
      "SELECT id,type,branch,status,parent_id FROM accounts",
    );
    const accountById = new Map(accounts.rows.map(account => [account.id, account]));
    const now = new Date().toISOString();
    const submitted = [];

    for (const journal of journalsResult.rows) {
      assert.equal(journal.status, "Draft", `${journal.no} is not a draft.`);
      const lines = typeof journal.lines === "string" ? JSON.parse(journal.lines) : journal.lines;
      assert(Array.isArray(lines) && lines.length >= 2, `${journal.no} has invalid lines.`);
      let debitTotal = 0;
      let creditTotal = 0;
      for (const line of lines) {
        const account = accountById.get(line.accountId);
        assert(account, `${journal.no} references a missing account.`);
        assert(!account.status || account.status === "Active", `${journal.no} references an inactive account.`);
        assert(!(account.parent_id && accounts.rows.some(row => row.parent_id === account.id)),
          `${journal.no} references a group account.`);
        assert([journal.branch, "All Branches"].includes(account.branch),
          `${journal.no} references an account outside its branch.`);
        const debit = Number(line.debit ?? 0);
        const credit = Number(line.credit ?? 0);
        assert(Number.isFinite(debit) && Number.isFinite(credit) && debit >= 0 && credit >= 0);
        assert((debit > 0) !== (credit > 0), `${journal.no} has a line with invalid debit/credit sides.`);
        debitTotal += debit;
        creditTotal += credit;
      }
      assert(debitTotal > 0 && Math.round(debitTotal * 1000) === Math.round(creditTotal * 1000),
        `${journal.no} does not balance.`);

      const approvalId = `APR-${randomUUID()}`;
      await client.query(
        `INSERT INTO approvals
          (id,type,submitted_by,date,amount,description,status,comment,
           source_type,source_id,source_no,source_path,submitted_by_id)
         VALUES ($1,'Journal Entry',$2,$3,$4,$5,'Pending','',
                 'journal_entry',$6,$7,'/finance/journal-entries',$8)`,
        [
          approvalId,
          submittedBy,
          journal.date,
          debitTotal,
          journal.description,
          journal.id,
          journal.no,
          submittedById,
        ],
      );
      const updated = await client.query(
        `UPDATE journal_entries
         SET status='Pending Approval',
             approval_history=COALESCE(approval_history,'[]'::jsonb) ||
               jsonb_build_array(jsonb_build_object(
                 'date',$1::timestamptz,'action','Pending','by',$2::text,'comment',''
               )),
             updated_at=NOW()
         WHERE id=$3 AND status='Draft'
         RETURNING no,status`,
        [now, submittedBy, journal.id],
      );
      assert.equal(updated.rowCount, 1, `Could not submit ${journal.no}.`);
      submitted.push({ journalNo: journal.no, approvalId, status: updated.rows[0].status });
    }

    await client.query("COMMIT");
    console.log(JSON.stringify({
      submitted,
      message: "Both correction entries are pending Finance approval. Account balances change only after approval and posting.",
    }, null, 2));
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

await main();
