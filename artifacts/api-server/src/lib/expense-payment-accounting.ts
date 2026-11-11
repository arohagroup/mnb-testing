export type ExpensePaymentMethod = "Bank Transfer" | "Cheque" | "Cash";

export function resolveExpensePaymentAccountId(
  method: ExpensePaymentMethod,
  mappings: Record<string, any>,
  bankAccountId?: string | null,
): string | undefined {
  if (method === "Cash") {
    return typeof mappings.cashOnHand === "string" ? mappings.cashOnHand : undefined;
  }
  if (!bankAccountId) return undefined;
  const accountId = mappings.bankAccounts?.[bankAccountId];
  return typeof accountId === "string" ? accountId : undefined;
}

export function buildExpensePaymentLines(
  amount: number,
  payableAccountId: string | undefined,
  paymentAccountId: string | undefined,
) {
  if (!Number.isFinite(amount) || amount <= 0 || !payableAccountId || !paymentAccountId) return undefined;
  return [
    { accountId: payableAccountId, debit: amount, credit: 0 },
    { accountId: paymentAccountId, debit: 0, credit: amount },
  ];
}
