import { createFinancePostingEvent, type FinancePostingClient } from "./finance-posting";
import { isFixedAssetPostingAccount, isGroup } from "./accounting-rules";
import { resolveFinanceMappings } from "./finance-account-mappings";
import { reverseJournalLines, validateJournalLines } from "./approval-links";

type Actor = { id: string; name: string };
type CorrectionEvent = {
  event_type: string;
  journal_id: string | null;
  status: string;
  source_payload?: Record<string, any> | null;
};

const fail = (message: string, statusCode = 409) =>
  Object.assign(new Error(message), { statusCode });

function parseLines(value: unknown): any[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseMappings(value: unknown) {
  if (typeof value !== "string") return value ?? {};
  try {
    return JSON.parse(value);
  } catch {
    throw fail("Finance account mappings are not valid JSON");
  }
}

/**
 * Caller must own a transaction. Keeps the original posting and creates one
 * source-linked reversal and one corrected posting. Safe to retry after commit.
 */
export async function correctFixedAssetPosting(
  client: FinancePostingClient,
  assetId: string,
  actor: Actor,
  correctionDate = new Date().toISOString().slice(0, 10),
  correctionReason = "User-approved fixed asset posting correction",
) {
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtext($1))",
    [`fixed_asset_posting_correction:${assetId}`],
  );
  const { rows: assetRows } = await client.query(
    "SELECT * FROM fixed_assets WHERE id=$1 FOR UPDATE",
    [assetId],
  );
  const asset = assetRows[0];
  if (!asset) throw fail("Fixed asset not found.", 404);
  if (asset.approval_status !== "Approved") {
    throw fail("Only an approved fixed asset can receive a finance correction.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(correctionDate) ||
      new Date(`${correctionDate}T00:00:00.000Z`).toISOString().slice(0, 10) !== correctionDate) {
    throw fail("Choose a valid correction date.", 400);
  }

  const { rows: priorCorrections } = await client.query(
    `SELECT event_type,journal_id,status,source_payload FROM finance_posting_events
     WHERE source_type='asset_purchase_correction' AND source_id=$1
       AND event_type=ANY($2::text[])
     FOR UPDATE`,
    [assetId, ["reversal", "corrected"]],
  );
  if (priorCorrections.length) {
    const byType = new Map(priorCorrections.map((event: CorrectionEvent) => [event.event_type, event]));
    const reversal = byType.get("reversal");
    const corrected = byType.get("corrected");
    if (reversal?.status === "Posted" && reversal.journal_id &&
        corrected?.status === "Posted" && corrected.journal_id) {
      return {
        status: "Posted" as const,
        alreadyCorrected: true,
        assetId,
        assetCode: asset.code,
        originalJournalId: reversal.source_payload?.originalJournalId ?? null,
        reversalJournalId: reversal.journal_id,
        correctedJournalId: corrected.journal_id,
        amount: Number(asset.purchase_value),
      };
    }
    throw fail("A partial fixed-asset correction exists; reconcile its journal trail before retrying.");
  }

  const { rows: sourceEvents } = await client.query(
    `SELECT * FROM finance_posting_events
     WHERE source_type='asset_purchase' AND source_id=$1 AND event_type='approved'
     FOR UPDATE`,
    [assetId],
  );
  const sourceEvent = sourceEvents[0];
  if (!sourceEvent || sourceEvent.status !== "Posted" || !sourceEvent.journal_id) {
    throw fail("The approved asset purchase has no posted source journal to correct.");
  }
  const { rows: journalRows } = await client.query(
    "SELECT * FROM journal_entries WHERE id=$1 FOR UPDATE",
    [sourceEvent.journal_id],
  );
  const original = journalRows[0];
  if (!original || original.status !== "Posted" || original.branch !== asset.branch ||
      original.reference_no !== `asset_purchase:${assetId}:approved`) {
    throw fail("The source journal is missing, changed, or not linked to this asset.");
  }

  const { rows: accounts } = await client.query("SELECT * FROM accounts FOR UPDATE");
  const originalLines = parseLines(original.lines);
  const originalValidation = validateJournalLines(originalLines, accounts, true);
  if (!originalValidation.ok || originalLines.length !== 2) {
    throw fail("The source journal is not a valid two-line balanced entry.");
  }
  const debitLine = originalValidation.lines.find((line: any) => line.debit > 0);
  const creditLine = originalValidation.lines.find((line: any) => line.credit > 0);
  const sourceDebitAccount = accounts.find((account: any) => String(account.id) === String(debitLine?.accountId));
  const payableAccount = accounts.find((account: any) => String(account.id) === String(creditLine?.accountId));
  const amountMilli = Math.round(Number(asset.purchase_value) * 1000);
  if (!Number.isSafeInteger(amountMilli) || amountMilli <= 0 ||
      !debitLine || !creditLine ||
      Math.round(Number(debitLine.debit) * 1000) !== amountMilli ||
      Math.round(Number(creditLine.credit) * 1000) !== amountMilli ||
      sourceDebitAccount?.type !== "Assets" ||
      sourceDebitAccount?.classification === "Fixed Assets" ||
      !payableAccount || payableAccount.status !== "Active" ||
      payableAccount.type !== "Liabilities" || isGroup(payableAccount, accounts) ||
      ![String(asset.branch), "All Branches"].includes(String(payableAccount.branch))) {
    throw fail("The source journal no longer matches the expected misclassified asset purchase.");
  }

  const { rows: mappingRows } = await client.query(
    "SELECT value FROM company_settings WHERE key=$1",
    ["finance_account_mappings"],
  );
  const mappings = resolveFinanceMappings(parseMappings(mappingRows[0]?.value), String(asset.branch));
  const fixedAssetAccount = accounts.find((account: any) => String(account.id) === String(mappings.fixedAssets));
  if (!isFixedAssetPostingAccount(fixedAssetAccount, accounts, String(asset.branch))) {
    throw fail(`Configure an active ${asset.branch} account classified as Fixed Assets before correcting this purchase.`);
  }
  if (String(fixedAssetAccount.id) === String(sourceDebitAccount.id)) {
    throw fail("The source journal already debits the configured Fixed Assets account.");
  }

  const sourcePayload = {
    assetId,
    assetCode: asset.code,
    originalJournalId: original.id,
    originalJournalNo: original.no,
    originalReference: original.reference_no,
    correctionAccountId: fixedAssetAccount.id,
    amount: amountMilli / 1000,
    correctionDate,
      correctionReason,
  };
  const reversal = await createFinancePostingEvent(client, {
    sourceType: "asset_purchase_correction",
    sourceId: assetId,
    eventType: "reversal",
    sourcePayload,
    description: `Reversal of misclassified purchase ${asset.code} (${original.no}): ${correctionReason}`,
    date: correctionDate,
    branch: String(asset.branch),
    createdBy: actor.name,
    lines: reverseJournalLines(originalValidation.lines),
  }, actor);
  if (reversal.status !== "Posted" || !reversal.journal_id) {
    throw fail(reversal.reason || "The reversal journal could not be posted.");
  }

  const corrected = await createFinancePostingEvent(client, {
    sourceType: "asset_purchase_correction",
    sourceId: assetId,
    eventType: "corrected",
    sourcePayload: {
      ...sourcePayload,
      reversalEventId: reversal.id,
      reversalJournalId: reversal.journal_id,
    },
    description: `Corrected Fixed Assets posting for ${asset.code} (${original.no}): ${correctionReason}`,
    date: correctionDate,
    branch: String(asset.branch),
    createdBy: actor.name,
    lines: [
      { accountId: String(fixedAssetAccount.id), debit: amountMilli / 1000, credit: 0 },
      { accountId: String(payableAccount.id), debit: 0, credit: amountMilli / 1000 },
    ],
  }, actor);
  if (corrected.status !== "Posted" || !corrected.journal_id) {
    throw fail(corrected.reason || "The corrected fixed-asset journal could not be posted.");
  }

  const history = Array.isArray(asset.history) ? asset.history : parseLines(asset.history);
  history.push({
    id: `finance-correction-${assetId}`,
    date: correctionDate,
    description: `Finance correction posted: ${original.no} reversed by ${reversal.journal_id}; corrected posting ${corrected.journal_id}. Reason: ${correctionReason}`,
    user: actor.name,
  });
  await client.query(
    "UPDATE fixed_assets SET history=$1,updated_at=NOW() WHERE id=$2",
    [JSON.stringify(history), assetId],
  );

  return {
    status: "Posted" as const,
    alreadyCorrected: false,
    assetId,
    assetCode: asset.code,
    originalJournalId: original.id,
    originalJournalNo: original.no,
    reversalJournalId: reversal.journal_id,
    correctedJournalId: corrected.journal_id,
    fixedAssetAccountId: fixedAssetAccount.id,
    amount: amountMilli / 1000,
  };
}
