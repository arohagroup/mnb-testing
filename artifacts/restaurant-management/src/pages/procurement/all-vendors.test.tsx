import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AllVendors from "./all-vendors";

const workspace = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-procurement", () => ({ useWorkspace: workspace }));

const invoice = (id: string, no: string, vendorId: string, vendorName: string, amount: number) => ({
  id: `Invoice:${id}`,
  kind: "Invoice",
  date: "2026-03-01",
  vendorId,
  vendorName,
  branch: "Hoora",
  reference: no,
  status: "Received",
  amount,
  balanceImpact: amount,
  sourcePath: "/procurement/purchase-entry",
  description: `Supplier invoice ${no}`,
  currency: "BHD",
});

describe("All Vendors report", () => {
  beforeEach(() => {
    workspace.mockReturnValue({
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
      data: {
        generatedAt: "2026-03-10T10:00:00.000Z",
        suppliers: [
          { id: "vendor-a", name: "Alpha Vendor" },
          { id: "vendor-b", name: "Beta Vendor" },
        ],
        activity: [
          invoice("inv-a", "INV-A-01", "vendor-a", "Alpha Vendor", 100),
          {
            id: "Payment:pay-a",
            kind: "Payment",
            date: "2026-03-02",
            vendorId: "vendor-a",
            vendorName: "Alpha Vendor",
            branch: "Hoora",
            reference: "PAY-A-01",
            status: "Completed",
            amount: 100,
            balanceImpact: -100,
            sourcePath: "/procurement/vendor-payments",
            description: "Allocated to invoice INV-A-01",
            currency: "BHD",
          },
          invoice("inv-b", "INV-B-01", "vendor-b", "Beta Vendor", 50),
        ],
        payments: [{
          id: "pay-a",
          method: "Cheque",
          reference: "CHQ-007",
          poRef: "PO-A-01",
        }],
        invoices: [{ id: "inv-a", no: "INV-A-01", invoiceNo: "INV-A-01" }],
        receipts: [],
        credits: [],
        goodsReturns: [],
      },
    });
  });

  it("shows vendor activity with related invoice and PO references", () => {
    const { container } = render(<AllVendors />);

    expect(screen.getByRole("heading", { name: "All Vendors" })).toBeTruthy();
    const activityTable = screen.getByRole("table", { name: "All vendor activity" });
    expect(within(activityTable).getByText("Invoice INV-A-01")).toBeTruthy();
    expect(within(activityTable).getByText(/PO PO-A-01/)).toBeTruthy();
    const printHeader = container.querySelector(".all-vendors-print-header");
    expect(printHeader?.querySelector("h1")?.textContent).toBe("MOHAMMED NOOR BUKHARI RESTAURANT W.L.L.");
    expect(printHeader?.textContent).toContain("Account Activity from Beginning until Current");
    expect(printHeader?.textContent).toContain("Account ID: —");
    expect(printHeader?.textContent).toContain("Account Name: All vendors");
    expect(container.querySelectorAll(".all-vendors-print-table thead th")).toHaveLength(10);
    expect(container.querySelector("[data-testid='page-all-vendors'] > [data-testid='print-context']")).toBeTruthy();
    expect(container.querySelector("style")?.textContent).toContain("> [data-testid=\"print-context\"]");
  });

  it("can show payment method and reference, and filter to outstanding vendors", () => {
    render(<AllVendors />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Show payment method / reference" }));
    const activityTable = screen.getByRole("table", { name: "All vendor activity" });
    expect(within(activityTable).getByText("Cheque · CHQ-007")).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox", { name: "Show outstanding only" }));
    expect(within(activityTable).queryByText("Alpha Vendor")).toBeNull();
    expect(within(activityTable).getByText("Beta Vendor")).toBeTruthy();
  });
});
