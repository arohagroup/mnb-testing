import { createFinancePostingEvent } from "./finance-posting";
import { buildExpensePaymentLines } from "./expense-payment-accounting";

type Client = {
  query: (text: string, values?: any[]) => Promise<{ rows: any[] }>;
};

export async function createExpensePaymentPosting(
  client: Client,
  row: any,
  actor: { id: string; name: string },
) {
  if (String(row.payment_status ?? row.paymentStatus ?? "Unpaid") !== "Paid") return null;
  const approvedEvent = await client.query(
    `SELECT * FROM finance_posting_events
     WHERE source_type='expense' AND source_id=$1 AND event_type='approved' FOR SHARE`,
    [row.id],
  );
  const approvalEvent = approvedEvent.rows[0];
  const paymentAccountId = row.payment_account_id ?? row.paymentAccountId;
  const payablePayload = approvalEvent
    ? typeof approvalEvent.source_payload === "string"
      ? JSON.parse(approvalEvent.source_payload)
      : approvalEvent.source_payload ?? {}
    : {};
  const payableLine = (Array.isArray(payablePayload.lines) ? payablePayload.lines : [])
    .find((line: any) => Number(line.credit) > 0);
  const payableAccountId = approvalEvent?.status === "Posted" ? payableLine?.accountId : undefined;
  const lines = buildExpensePaymentLines(Number(row.amount), payableAccountId, paymentAccountId);
  const reason = approvalEvent?.status !== "Posted"
    ? "The expense liability journal must post before its payment can clear Accounts Payable."
    : !lines
      ? "The expense liability account or saved payment destination is unavailable."
      : undefined;
  const paymentDate = row.payment_date ?? row.paymentDate ?? row.date;
  return createFinancePostingEvent(client, {
    sourceType: "expense",
    sourceId: String(row.id),
    eventType: "payment",
    sourcePayload: {
      sourceNo: row.no,
      amount: Number(row.amount),
      method: row.method,
      paymentAccountId,
      paymentBankAccountId: row.payment_bank_account_id ?? row.paymentBankAccountId ?? null,
      paymentDate,
      paymentReference: row.payment_reference ?? row.paymentReference ?? null,
      payableAccountId,
      branch: row.branch,
    },
    description: `Expense payment ${row.no || row.id} — ${row.description}`,
    date: paymentDate,
    branch: row.branch,
    createdBy: actor.name,
    lines,
    reason,
  }, actor);
}
