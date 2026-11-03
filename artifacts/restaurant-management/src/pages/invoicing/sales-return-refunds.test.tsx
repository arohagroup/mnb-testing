import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SalesReturnRefundDialog from "@/components/sales-return-refund-dialog";

const apiMock = vi.hoisted(() => ({ list: vi.fn(), refund: vi.fn() }));
vi.mock("@/lib/api", () => ({
  api: { paymentMethods: { list: apiMock.list }, salesReturns: { refund: apiMock.refund } },
}));
const methods = [
  { id: "cash", name: "Cash", type: "cash", enabled: true },
  { id: "legacy", name: "Legacy Cash", type: "Cash", enabled: true },
  { id: "card", name: "Cash Back Card", type: "CaRd", enabled: true },
  { id: "bank", name: "Bank Transfer", type: " bAnK ", enabled: true },
  { id: "disabled", name: "Disabled Cash", type: "cash", enabled: false },
  { id: "voucher", name: "Gift Card", type: "voucher", enabled: true },
  { id: "corporate", name: "Corporate", type: "corporate", enabled: true },
  { id: "crypto", name: "Crypto", type: "crypto", enabled: true },
];
const readyReturn = { id: "return-1", no: "SR-001", status: "Approved", creditPostingStatus: "Posted",
  refundableAmount: 5, refundedAmount: 0 };
function setup() {
  const callbacks = { onClose: vi.fn(), onSuccess: vi.fn() };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><SalesReturnRefundDialog salesReturn={readyReturn} {...callbacks} /></QueryClientProvider>);
  return callbacks;
}
beforeEach(() => {
  vi.clearAllMocks();
  apiMock.list.mockResolvedValue(methods);
  apiMock.refund.mockResolvedValue({ status: "Posted" });
});
afterEach(cleanup);

describe("Sales return refund payment compatibility", () => {
  it("shows saved and legacy cash/card/bank types, but excludes disabled and non-payout tenders", async () => {
    setup();
    await screen.findByRole("option", { name: "Cash" });
    expect(screen.getAllByRole("option").map(option => (option as HTMLOptionElement).value))
      .toEqual(["", "cash", "legacy", "card", "bank"]);
  });

  it.each(["cash", "legacy"])("allows %s without a reference and sends the actual payment ID", async id => {
    const callbacks = setup();
    await screen.findByRole("option", { name: "Cash" });
    fireEvent.change(screen.getByTestId("select-method"), { target: { value: id } });
    expect(screen.getByTestId("button-submit-refund")).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByTestId("button-submit-refund"));
    await waitFor(() => expect(apiMock.refund).toHaveBeenCalledWith("return-1", expect.objectContaining({
      amount: 5, paymentMethodId: id, requestId: expect.any(String), date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    })));
    expect(apiMock.refund.mock.calls[0][1]).not.toHaveProperty("reference");
    await waitFor(() => expect(callbacks.onClose).toHaveBeenCalledOnce());
    expect(callbacks.onSuccess).toHaveBeenCalledOnce();
  });

  it.each(["card", "bank"])("requires a reference for %s regardless of type casing or payment name", async id => {
    setup();
    await screen.findByRole("option", { name: "Cash" });
    fireEvent.change(screen.getByTestId("select-method"), { target: { value: id } });
    expect(screen.getByTestId("button-submit-refund")).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByTestId("input-reference"), { target: { value: "   " } });
    expect(screen.getByTestId("button-submit-refund")).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByTestId("input-reference"), { target: { value: " REF-123 " } });
    expect(screen.getByTestId("button-submit-refund")).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByTestId("button-submit-refund"));
    await waitFor(() => expect(apiMock.refund).toHaveBeenCalledWith("return-1",
      expect.objectContaining({ paymentMethodId: id, reference: "REF-123" })));
  });

  it("keeps invalid amounts disabled rather than sending an over-refund", async () => {
    setup();
    await screen.findByRole("option", { name: "Cash" });
    fireEvent.change(screen.getByTestId("select-method"), { target: { value: "cash" } });
    for (const amount of ["0", "-1", "5.001", "1.0001"]) {
      fireEvent.change(screen.getByTestId("input-amount"), { target: { value: amount } });
      expect(screen.getByTestId("button-submit-refund")).toHaveProperty("disabled", true);
    }
    expect(apiMock.refund).not.toHaveBeenCalled();
  });

  it("shows server errors without closing and reuses the request ID for an unchanged retry", async () => {
    apiMock.refund.mockRejectedValueOnce(new Error("Posting failed"));
    const callbacks = setup();
    await screen.findByRole("option", { name: "Cash" });
    fireEvent.change(screen.getByTestId("select-method"), { target: { value: "cash" } });
    fireEvent.click(screen.getByTestId("button-submit-refund"));
    await screen.findByText("Posting failed");
    expect(callbacks.onClose).not.toHaveBeenCalled();
    expect(callbacks.onSuccess).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("button-submit-refund"));
    await waitFor(() => expect(callbacks.onClose).toHaveBeenCalledOnce());
    expect(apiMock.refund).toHaveBeenCalledTimes(2);
    expect(apiMock.refund.mock.calls[1][1].requestId).toEqual(apiMock.refund.mock.calls[0][1].requestId);
  });
});
