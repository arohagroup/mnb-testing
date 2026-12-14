import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import Payable from "./finance/payable";
import VendorPayments from "./procurement/vendor-payments";

vi.mock("@/lib/api", () => ({ api: {
  finance: { accountsPayable: vi.fn() },
  vendors: { list: vi.fn() },
  vendorPayments: { list: vi.fn(), options: vi.fn(), create: vi.fn(), update: vi.fn() },
  purchaseOrders: { list: vi.fn() },
} }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

const report = {
  invoices: [{ id: 1, no: "PUR-1", vendor: "ABC Spices", branch: "Hoora", date: "2026-10-01",
    total: "55", status: "Received", outstandingAmount: 35, paidAmount: 20, creditAmount: 0,
    supplierCredit: 0, netBalance: 35, postingStatus: "Posted" }],
  payments: [], unallocatedPayments: [], needsReview: [],
  reconciliation: { documentBalance: 35, ledgerBalance: 35, difference: 0, scopeLimited: false, reconciled: true },
};
const wrap = (ui: React.ReactElement) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.finance.accountsPayable).mockResolvedValue(report as any);
  vi.mocked(api.vendors.list).mockResolvedValue([{ id: "supplier", name: "ABC Spices" }]);
  vi.mocked(api.vendorPayments.list).mockResolvedValue([]);
  vi.mocked(api.vendorPayments.options).mockResolvedValue({ ...report, banks: [] } as any);
  vi.mocked(api.purchaseOrders.list).mockResolvedValue([]);
});

describe("Supplier invoice payable flow", () => {
  it("shows invoice-based balances and the actual ledger reconciliation", async () => {
    wrap(<Payable />);
    expect(await screen.findByText("PUR-1")).toBeTruthy();
    expect(within(screen.getByRole("grid", { name: "Vendor balances" })).getByText("ABC Spices")).toBeTruthy();
    expect(within(screen.getByRole("grid", { name: "Supplier invoice details" })).getByText("ABC Spices")).toBeTruthy();
    expect(screen.getByText("Ledger Reconciliation — Reconciled")).toBeTruthy();
    expect(screen.queryByText("Open Purchase Orders")).toBeNull();
  });

  it("shows vendor balances and payment rows linked to invoice, PO, and GRN references", async () => {
    vi.mocked(api.finance.accountsPayable).mockResolvedValue({
      ...report,
      invoices: [{
        ...report.invoices[0], total: 55, netBalance: 35,
        purchaseOrderNo: "PO-2026-003", goodsReceiptNo: "GRN-2026-004",
      }],
      payments: [{
        id: "payment-1", no: "VP-2026-003", vendorName: "ABC Spices", date: "2026-10-02",
        method: "Bank Transfer", bankName: "Hoora Bank", reference: "TRF-003",
        amount: 20, status: "Completed", currency: "BHD", purchaseInvoiceId: 1,
        poRef: "PO-2026-003",
      }],
    } as any);
    wrap(<Payable />);

    const balances = await screen.findByRole("grid", { name: "Vendor balances" });
    const vendorRow = within(balances).getByText("ABC Spices").closest('[role="row"]');
    expect(vendorRow?.textContent).toContain("BHD 55.000");
    expect(vendorRow?.textContent).toContain("BHD 20.000");
    expect(vendorRow?.textContent).toContain("BHD 35.000");

    const invoices = screen.getByRole("grid", { name: "Supplier invoice details" });
    expect(within(invoices).getByText("PO-2026-003")).toBeTruthy();
    expect(within(invoices).getByText("GRN-2026-004")).toBeTruthy();

    const paymentTable = screen.getByRole("grid", { name: "Vendor payment details" });
    const paymentRow = within(paymentTable).getByText("VP-2026-003").closest('[role="row"]');
    expect(paymentRow?.textContent).toContain("PUR-1");
    expect(paymentRow?.textContent).toContain("PO-2026-003");
    expect(paymentRow?.textContent).toContain("GRN-2026-004");
    expect(paymentRow?.textContent).toContain("Hoora Bank");
  });

  it("keeps legacy unallocated payments visible without claiming reconciliation", async () => {
    vi.mocked(api.finance.accountsPayable).mockResolvedValue({ ...report,
      unallocatedPayments: [{ id:"old", no:"VP-OLD", vendorName:"ABC Spices", amount:5, poRef:"PO-1" }],
      reconciliation: { ...report.reconciliation, reconciled:false, difference:-5 },
    } as any);
    wrap(<Payable />);
    expect(await screen.findByText("Ledger Reconciliation — Review needed")).toBeTruthy();
    expect(screen.getByText(/VP-OLD/)).toBeTruthy();
    expect(screen.getByText(/have not been deleted/)).toBeTruthy();
  });

  it("records payment against the selected invoice, not a purchase order", async () => {
    vi.mocked(api.vendorPayments.create).mockResolvedValue({ id:"pay", paymentNo:"VP-1" });
    const user=userEvent.setup();
    wrap(<VendorPayments />);
    await user.click(screen.getByRole("button", { name:"Record Payment" }));
    const dialog=await screen.findByRole("dialog");
    await within(dialog).findByRole("option", { name:"ABC Spices" });
    await user.selectOptions(within(dialog).getAllByRole("combobox")[0], "supplier");
    await user.selectOptions(within(dialog).getAllByRole("combobox")[1], "Cash");
    await user.selectOptions(within(dialog).getAllByRole("combobox")[2], "Completed");
    await user.selectOptions(within(dialog).getAllByRole("combobox")[3], "1");
    await user.type(within(dialog).getByRole("spinbutton"), "20");
    await user.click(within(dialog).getByRole("button", { name:"Record Payment" }));
    await waitFor(() => expect(api.vendorPayments.create).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.vendorPayments.create).mock.calls[0][0]).toMatchObject({
      purchaseInvoiceId:1, vendorName:"ABC Spices", amount:20, method:"Cash", status:"Completed", currency:"BHD",
    });
    expect(vi.mocked(api.vendorPayments.create).mock.calls[0][0].poRef).toBeUndefined();
  });

  it("opens readable payment details from the payment number", async () => {
    const bankAccountId = "8e5c2a4d-7b31-4f08-9a62-1c5d8f3a6b20";
    vi.mocked(api.vendorPayments.options).mockResolvedValue({
      ...report,
      invoices: [{ ...report.invoices[0], purchase_order_no: "PO-2026-003" }],
      banks: [{ id: bankAccountId, code: "ASB-01", name: "Al Salam Operating Account", bank_name: "Al Salam Bank" }],
    } as any);
    vi.mocked(api.vendorPayments.list).mockResolvedValue([{
      id: "vp-3",
      no: "VP-2026-003",
      paymentNo: "VP-2026-003",
      vendorId: "supplier",
      vendorName: "ABC Spices",
      poRef: "PO-2026-003",
      amount: 20,
      method: "Bank Transfer",
      bank: bankAccountId,
      reference: "TRF-003",
      status: "Completed",
      currency: "BHD",
      paymentDate: "2026-10-02",
      purchaseInvoiceId: 1,
    }] as any);
    const user = userEvent.setup();
    wrap(<VendorPayments />);

    const paymentNumberButtons = await screen.findAllByRole("button", { name: "View details for payment VP-2026-003" });
    await user.click(paymentNumberButtons[0]);

    const dialog = await screen.findByRole("dialog", { name: "VP-2026-003" });
    expect(dialog.textContent).toContain("ABC Spices");
    expect(dialog.textContent).toContain("BHD 20.000");
    expect(within(dialog).getByText("Al Salam Operating Account")).toBeTruthy();
    expect(dialog.textContent).not.toContain(bankAccountId);
    expect(within(dialog).getByText("TRF-003")).toBeTruthy();
    expect(within(dialog).getByText("PUR-1")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "PUR-1" }).getAttribute("href"))
      .toBe("/procurement/purchase-entry?purchaseId=1&purchaseNo=PUR-1&from=vendor-payment");
    expect(within(dialog).getByRole("link", { name: "PO-2026-003" }).getAttribute("href"))
      .toBe("/procurement/orders?poNo=PO-2026-003");
    expect(within(dialog).queryByText("Supplier invoice ID")).toBeNull();
  });

  it("completes an existing pending payment only after invoice selection and confirmation", async () => {
    vi.mocked(api.vendorPayments.list).mockResolvedValue([{
      id: "vp-3", paymentNo: "VP-2026-003", vendorId: "supplier", vendorName: "ABC Spices",
      poRef: "PO-2026-003", amount: 20, method: "Cash", paymentDate: "2026-10-02",
      reference: "CASH-003", status: "Pending", currency: "BHD",
    }] as any);
    vi.mocked(api.vendorPayments.update).mockResolvedValue({ id: "vp-3", paymentNo: "VP-2026-003", status: "Completed" } as any);
    const user = userEvent.setup();
    wrap(<VendorPayments />);
    await user.click(await screen.findByRole("button", { name: "Complete" }));
    const dialog = await screen.findByRole("dialog", { name: "Complete vendor payment" });
    await user.selectOptions(within(dialog).getByLabelText("Finalized supplier invoice *"), "1");
    expect(within(dialog).getByRole("button", { name: "Complete payment and post" })).toHaveProperty("disabled", true);
    await user.click(within(dialog).getByRole("checkbox"));
    await user.click(within(dialog).getByRole("button", { name: "Complete payment and post" }));
    await waitFor(() => expect(api.vendorPayments.update).toHaveBeenCalledWith("vp-3", {
      status: "Completed", purchaseInvoiceId: 1,
    }));
  });
});
