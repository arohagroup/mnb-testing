type PosInvoiceOrder = {
  id: string;
  order_no: string;
  date: string | Date;
  location: string;
  amount: number | string;
  status: string;
};

type PosInvoiceEvent = {
  status: string;
  reason?: string | null;
  source_payload: unknown;
};

const finiteNonNegative = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0;
};

function readPayload(value: unknown): Record<string, any> | null {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, any>
    : null;
}

/**
 * Builds a read-only invoice view from the immutable POS posting snapshot.
 * POS already records its finance event; this document must never post a second entry.
 */
export function mapPosOrderToEInvoice(order: PosInvoiceOrder, event: PosInvoiceEvent) {
  if (order.status !== "Served") return null;

  const payload = readPayload(event.source_payload);
  if (!payload || !Array.isArray(payload.items) || !payload.items.length ||
      !Array.isArray(payload.payments) || !payload.payments.length ||
      !payload.taxSnapshot || typeof payload.taxSnapshot !== "object") {
    return null;
  }

  const total = Number(order.amount);
  const subtotal = Number(payload.subtotal);
  const discount = Number(payload.discount);
  const vat = Number(payload.vat);
  const serviceCharge = Number(payload.serviceCharge);
  const itemVat = Number(payload.itemVat);
  const serviceChargeVat = Number(payload.serviceChargeVat);
  const branch = String(payload.branch ?? order.location ?? "").trim();
  const payloadAmount = Number(payload.amount);

  if (!branch || !Number.isFinite(total) || total <= 0 ||
      !finiteNonNegative(subtotal) || !finiteNonNegative(discount) ||
      !finiteNonNegative(vat) || !finiteNonNegative(serviceCharge) ||
      !finiteNonNegative(itemVat) || !finiteNonNegative(serviceChargeVat) ||
      !Number.isFinite(payloadAmount) || Math.abs(payloadAmount - total) > 0.0005) {
    return null;
  }

  const items = payload.items.map((item: any) => {
    const qty = Number(item.quantity);
    const unitPrice = Number(item.unitPrice);
    const lineTotal = Number(item.lineTotal);
    if (!String(item.name ?? "").trim() || !Number.isFinite(qty) || qty <= 0 ||
        !Number.isFinite(unitPrice) || unitPrice < 0 ||
        !Number.isFinite(lineTotal) || lineTotal < 0 ||
        Math.abs(qty * unitPrice - lineTotal) > 0.001) {
      return null;
    }
    return {
      description: String(item.name).trim(),
      qty,
      unit: "item",
      unitPrice,
      total: lineTotal,
      category: String(item.category ?? ""),
    };
  });
  if (items.some((item: any) => item === null)) return null;

  const payments = payload.payments.map((payment: any) => {
    const amount = Number(payment.amount);
    if (!String(payment.methodName ?? "").trim() || !Number.isFinite(amount) || amount <= 0) return null;
    return {
      paymentMethodId: String(payment.paymentMethodId ?? ""),
      methodName: String(payment.methodName).trim(),
      methodType: String(payment.methodType ?? ""),
      amount,
      reference: String(payment.reference ?? ""),
    };
  });
  if (payments.some((payment: any) => payment === null)) return null;
  const paidAmount = payments.reduce((sum: number, payment: any) => sum + payment.amount, 0);
  if (Math.abs(paidAmount - total) > 0.0005) return null;

  const issueDate = String(order.date).slice(0, 10);
  const invoiceNo = `POS-${String(order.order_no || order.id)}`;
  return {
    id: `pos:${order.id}`,
    no: invoiceNo,
    invoiceNo,
    issueDate,
    dueDate: issueDate,
    customerId: null,
    customerName: "POS / Walk-in customer",
    branch,
    status: "Paid",
    subtotal,
    discount,
    vat,
    itemVat,
    serviceChargeVat,
    serviceCharge,
    vatInclusive: payload.vatInclusive === true,
    total,
    amountDue: 0,
    notes: "POS bill paid at checkout. Accounting is handled by the existing POS posting flow.",
    sourceType: "pos_order",
    items,
    payments,
    financePosting: {
      status: event.status,
      reason: event.reason ?? null,
    },
  };
}
