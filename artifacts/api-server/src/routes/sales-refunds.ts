import { Router } from "express";
import { pool } from "@workspace/db";
import { PaySalesReturnRefundBody } from "@workspace/api-zod";
import { assertJournalScope } from "../lib/accounting-rules";
import { resolveFinanceMappings } from "../lib/finance-account-mappings";
import { createFinancePostingEvent } from "../lib/finance-posting";

const router = Router();
const fail = (message: string, statusCode=409): never => { throw Object.assign(new Error(message), { statusCode }); };
const response = (row: any) => ({ id: row.id, returnId: row.return_id, amount: Number(row.amount), journalId: row.journal_id, status: "Posted" });
router.post("/sales-returns/:id/refund", async (req,res): Promise<void> => {
  const parsed = PaySalesReturnRefundBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Provide a positive BHD amount, valid date, payment method and request ID" }); return; }
  if (req.staff?.role !== "Super Admin" && !req.staff?.permissions.finance) { res.status(403).json({ error: "Finance permission is required to record refunds" }); return; }
  const body = parsed.data;
  const date = body.date.toISOString().slice(0,10);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const row = (await client.query("SELECT * FROM sales_returns WHERE id=$1 FOR UPDATE", [req.params.id])).rows[0];
    if (!row) fail("Return not found",404);
    assertJournalScope(req.staff,row);
    const existing = (await client.query("SELECT * FROM sales_return_refunds WHERE id=$1", [body.requestId])).rows[0];
    if (existing) {
      if (existing.return_id !== row.id || Number(existing.amount)!==body.amount || existing.payment_method_id!==body.paymentMethodId ||
        String(existing.reference)!==String(body.reference??"") ||
        (existing.date instanceof Date ? existing.date.toISOString().slice(0,10) : String(existing.date).slice(0,10))!==date) fail("Request ID was used for different refund details");
      await client.query("COMMIT"); res.json(response(existing)); return;
    }
    if (row.status !== "Approved" || row.refundable_amount===null || !row.credit_account_id) fail("A posted invoice credit with a verified cash entitlement is required");
    const credit = (await client.query(
      `SELECT j.id FROM finance_posting_events f JOIN journal_entries j ON j.id=f.journal_id
       WHERE f.source_type='sales_return' AND f.source_id=$1 AND f.status='Posted' AND j.status='Posted'`, [row.id],
    )).rows[0];
    if (!credit || (await client.query("SELECT id FROM journal_entries WHERE description LIKE $1", [`Reversal of journal ${credit.id}%`])).rows.length) fail("The original credit is missing or reversed");
    const paid = Number((await client.query("SELECT COALESCE(sum(amount),0) AS amount FROM sales_return_refunds WHERE return_id=$1", [row.id])).rows[0].amount);
    if (Math.round(body.amount*1000)>Math.round((Number(row.refundable_amount)-paid)*1000)) fail("Refund exceeds the verified amount remaining");
    const method = (await client.query("SELECT * FROM payment_methods WHERE id=$1 AND enabled=true", [body.paymentMethodId])).rows[0];
    const methodType = String(method?.type ?? "").trim().toLowerCase();
    if (!method || !["cash","card","bank"].includes(methodType)) fail("Choose an enabled cash, card or bank payment method",400);
    if (methodType!=="cash" && !body.reference?.trim()) fail("A refund transaction reference is required for non-cash payouts",400);
    const mapping = resolveFinanceMappings((await client.query("SELECT value FROM company_settings WHERE key=$1", ["finance_account_mappings"])).rows[0]?.value,row.branch);
    const paymentAccount = mapping.paymentMethodAccounts?.[method.id];
    if (!paymentAccount) fail("Configure the selected payment method's finance account for this branch");
    const posting = await createFinancePostingEvent(client, {
      sourceType:"sales_refund",sourceId:body.requestId,eventType:"paid",
       sourcePayload:{ returnId:row.id,amount:body.amount,paymentMethodId:body.paymentMethodId,methodType:method.type,reference:body.reference },
      description:`Customer refund for ${row.no}`,date,branch:row.branch,createdBy:req.staff?.name,
      lines:[{accountId:row.credit_account_id,debit:body.amount,credit:0},{accountId:paymentAccount,debit:0,credit:body.amount}],
    }, { id:req.staff!.id,name:req.staff!.name });
    if (posting.status!=="Posted") fail(posting.reason ?? "Refund could not be posted");
    const refund = (await client.query(
      `INSERT INTO sales_return_refunds(id,return_id,amount,payment_method_id,reference,date,journal_id,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [body.requestId,row.id,body.amount,method.id,body.reference??"",date,posting.journal_id,req.staff!.name],
    )).rows[0];
    if (Math.round((paid+body.amount)*1000)===Math.round(Number(row.refundable_amount)*1000)) {
      await client.query("UPDATE sales_returns SET status='Refunded' WHERE id=$1", [row.id]);
    }
    await client.query("COMMIT"); res.json(response(refund));
  } catch (error:any) { await client.query("ROLLBACK"); res.status(error.statusCode??500).json({error:error.message}); }
  finally { client.release(); }
});
export default router;
