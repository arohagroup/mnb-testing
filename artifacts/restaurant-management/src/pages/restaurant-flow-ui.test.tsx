import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import CustomerOrder from "./customer-order";
import SalesReturnRefundDialog from "@/components/sales-return-refund-dialog";

vi.mock("@/lib/api", () => ({
  api: {
    qrOrders: { menu: vi.fn(), create: vi.fn() },
    paymentMethods: { list: vi.fn() },
    salesReturns: { refund: vi.fn() },
  },
}));

const wrap = (ui: ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

afterEach(() => { vi.clearAllMocks(); window.history.pushState({}, "", "/"); });

const menu = { tableId: "t1", tableNumber: "7", branch: "Seef", items: [{ id: "i1", name: "Shawarma", category: "Mains", price: 1.5 }] };

describe("CustomerOrder", () => {
  it("shows a not-found state without a table param and never calls the API", () => {
    wrap(<CustomerOrder />);
    expect(screen.getByTestId("state-no-table")).toBeTruthy();
    expect(api.qrOrders.menu).not.toHaveBeenCalled();
  });

  it("shows an error with retry for an invalid table", async () => {
    window.history.pushState({}, "", "/customer-order?table=bad");
    vi.mocked(api.qrOrders.menu).mockRejectedValue(new Error("Table not found"));
    wrap(<CustomerOrder />);
    expect(await screen.findByTestId("state-error")).toBeTruthy();
    expect(screen.getByText("Table not found")).toBeTruthy();
    expect(screen.getByTestId("button-retry-menu")).toBeTruthy();
  });

  it("reuses requestId on retry and shows unpaid success", async () => {
    window.history.pushState({}, "", "/customer-order?table=t1");
    vi.mocked(api.qrOrders.menu).mockResolvedValue(menu as any);
    vi.mocked(api.qrOrders.create)
      .mockRejectedValueOnce(new Error("Network down"))
      .mockResolvedValueOnce({ id: "r1", status: "Pending", total: 1.5, items: [{ itemId: "i1", name: "Shawarma", quantity: 1, unitPrice: 1.5 }] } as any);
    const user = userEvent.setup();
    wrap(<CustomerOrder />);
    await user.click(await screen.findByTestId("button-inc-i1"));
    await user.click(screen.getByTestId("button-submit-request"));
    await screen.findByTestId("text-submit-error");
    await user.click(screen.getByTestId("button-submit-request"));
    const done = await screen.findByTestId("state-submitted");
    expect(done.textContent).toMatch(/not yet paid/i);
    expect(done.textContent).toMatch(/staff confirmation/i);
    const calls = vi.mocked(api.qrOrders.create).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0][0].requestId).toBe(calls[1][0].requestId);
    expect(calls[1][0]).toMatchObject({ tableId: "t1", items: [{ itemId: "i1", quantity: 1 }] });
  });
});

describe("SalesReturnRefundDialog", () => {
  const ready = { id: "s1", no: "SR-1", status: "Approved", creditPostingStatus: "Posted", refundableAmount: 10, refundedAmount: 4 };

  it("shows not-ready state and no submit button when credit is not posted", () => {
    vi.mocked(api.paymentMethods.list).mockResolvedValue([]);
    wrap(<SalesReturnRefundDialog salesReturn={{ ...ready, creditPostingStatus: "Pending" }} onClose={vi.fn()} onSuccess={vi.fn()} />);
    expect(screen.getByTestId("refund-not-ready")).toBeTruthy();
    expect(screen.queryByTestId("button-submit-refund")).toBeNull();
  });

  it("blocks amounts over the remaining entitlement", async () => {
    vi.mocked(api.paymentMethods.list).mockResolvedValue([{ id: "m1", name: "Cash", type: "Cash", enabled: true }]);
    const user = userEvent.setup();
    wrap(<SalesReturnRefundDialog salesReturn={ready} onClose={vi.fn()} onSuccess={vi.fn()} />);
    await screen.findByRole("option", { name: "Cash" });
    await user.selectOptions(screen.getByTestId("select-method"), "m1");
    const submit = screen.getByTestId("button-submit-refund") as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
    await user.clear(screen.getByTestId("input-amount"));
    await user.type(screen.getByTestId("input-amount"), "6.001");
    expect(submit.disabled).toBe(true);
  });

  it("does not call onSuccess/onClose when the refund fails", async () => {
    vi.mocked(api.paymentMethods.list).mockResolvedValue([{ id: "m2", name: "Bank Transfer", type: "Bank", enabled: true }, { id: "m3", name: "Old", type: "Cash", enabled: false }]);
    vi.mocked(api.salesReturns.refund).mockRejectedValue(new Error("Period closed"));
    const onSuccess = vi.fn(), onClose = vi.fn();
    const user = userEvent.setup();
    wrap(<SalesReturnRefundDialog salesReturn={ready} onClose={onClose} onSuccess={onSuccess} />);
    await screen.findByRole("option", { name: "Bank Transfer" });
    expect(screen.queryByRole("option", { name: "Old" })).toBeNull();
    await user.selectOptions(screen.getByTestId("select-method"), "m2");
    expect((screen.getByTestId("button-submit-refund") as HTMLButtonElement).disabled).toBe(true); // reference required
    await user.type(screen.getByTestId("input-reference"), "TRX-9");
    await user.click(screen.getByTestId("button-submit-refund"));
    expect((await screen.findByTestId("refund-error")).textContent).toBe("Period closed");
    expect(vi.mocked(api.salesReturns.refund).mock.calls[0][1]).toMatchObject({ amount: 6, paymentMethodId: "m2", reference: "TRX-9" });
    await waitFor(() => expect(onSuccess).not.toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
  });
});
