import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";

afterEach(() => vi.unstubAllGlobals());
describe("PO receipt-derived status at the API boundary", () => {
  it("shows a partially received PO without changing its historical saved status", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([{
      id: "po", no: "PO-2026-003", status: "Received", total: 100, lines: [],
      receiptStatus: "Partially Received", receivedAmount: 50, remainingCommitment: 50,
    }]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const [order] = await api.purchaseOrders.list();
    expect(order.status).toBe("Partially");
    expect(order.recordedStatus).toBe("Received");
    expect(order.remainingCommitment).toBe(50);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.method).toBeUndefined();
  });
  it("preserves approval, cancellation and closed states rather than inventing transitions", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify([
      { no: "PO-DRAFT", status: "Draft", receiptStatus: "Fully Received", lines: [] },
      { no: "PO-CANCELLED", status: "Cancelled", receiptStatus: "Partially Received", lines: [] },
      { no: "PO-CLOSED", status: "Closed", receiptStatus: "Partially Received", lines: [] },
    ]), { status: 200 })));
    expect((await api.purchaseOrders.list()).map((o: any) => o.status)).toEqual(["Draft", "Cancelled", "Closed"]);
  });
});
