export const QUOTATION_STATUSES = ["Draft", "Pending", "Accepted", "Rejected"] as const;

export function isQuotationStatus(value: unknown): value is typeof QUOTATION_STATUSES[number] {
  return typeof value === "string" && QUOTATION_STATUSES.includes(value as typeof QUOTATION_STATUSES[number]);
}

export function parseQuotation(body: any) {
  const customer = typeof body?.customer === "string" ? body.customer.trim() : "";
  const subject = typeof body?.subject === "string" ? body.subject.trim() : "";
  if (!customer || customer.length > 200) return { error: "Enter a customer name of up to 200 characters." } as const;
  if (!subject || subject.length > 500) return { error: "Enter a subject of up to 500 characters." } as const;
  const raw = body?.amount;
  if ((typeof raw !== "number" && typeof raw !== "string") || String(raw).trim() === "") {
    return { error: "Enter a quotation amount, including 0 for a no-charge quotation." } as const;
  }
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount < 0 || amount > 999_999_999.999 || Number(amount.toFixed(3)) !== amount) {
    return { error: "Amount must be between BHD 0.000 and 999999999.999, with at most three decimal places." } as const;
  }
  const status = body?.status === undefined ? "Draft" : body.status;
  if (!isQuotationStatus(status)) return { error: "Choose Draft, Pending, Accepted, or Rejected." } as const;
  return { value: { customer, subject, amount, status } } as const;
}
