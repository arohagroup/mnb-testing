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
          {
            id: "PurchaseOrder:po-a",
            kind: "PurchaseOrder",
            date: "2026-02-27",
            vendorId: "vendor-a",
            vendorName: "Alpha Vendor",
            branch: "Hoora",
            reference: "PO-A-01",
            status: "Received",
            amount: 100,
            balanceImpact: 0,
            sourcePath: "/procurement/orders",
            description: "Order commitment only",
            currency: "BHD",
          },
          {
            id: "Receipt:grn-a",
            kind: "Receipt",
            date: "2026-02-28",
            vendorId: "vendor-a",
            vendorName: "Alpha Vendor",
            branch: "Hoora",
            reference: "GRN-A-01",
            status: "Posted",
            amount: 100,
            balanceImpact: 0,
            sourcePath: "/procurement/receiving",
            description: "PO-A-01",
            currency: "BHD",
          },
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
          no: "VP-2026-014",
          amount: 100,
          status: "Completed",
          method: "Cheque",
          reference: "CHQ-007",
          poRef: "PO-A-01",
          purchaseInvoiceNo: "INV-A-01",
          purchaseOrderNo: "PO-A-01",
        }],
        invoices: [{
          id: "inv-a",
          no: "INV-A-01",
          invoiceNo: "INV-A-01",
          item: "Aged basmati rice",
          category: "Dry goods",
          quantity: 20,
          unitPrice: 5,
          vat: 0,
          total: 100,
          status: "Received",
          goodsReceiptNo: "GRN-A-01",
          purchaseOrderNo: "PO-A-01",
        }],
        orders: [{
          id: "po-a",
          no: "PO-A-01",
          date: "2026-02-27",
          vendorId: "vendor-a",
          vendorName: "Alpha Vendor",
          branch: "Hoora",
          status: "Received",
          total: 100,
          deliveryDate: "",
          notes: "",
          lines: [],
        }],
        receipts: [{
          id: "grn-a",
          no: "GRN-A-01",
          date: "2026-02-28",
          vendor: "Alpha Vendor",
          branch: "Hoora",
          poRef: "PO-A-01",
          status: "Posted",
          remarks: "",
          lines: [],
        }],
        credits: [],
        goodsReturns: [],
      },
    });
  });

  it("shows vendor debit, credit, and balance totals and opens a printable activity popup", async () => {
    const { container } = render(<AllVendors />);

    expect(screen.getByRole("heading", { name: "All Vendors" })).toBeTruthy();
    const vendorTable = await screen.findByRole("grid", { name: "Vendor overview" });
    expect(within(vendorTable).getAllByText("Alpha Vendor")).toHaveLength(1);
    expect(within(vendorTable).getAllByText("Beta Vendor")).toHaveLength(1);
    expect(within(vendorTable).getAllByRole("columnheader")).toHaveLength(5);
    const alphaButton = await screen.findByRole("button", { name: "View activity for Alpha Vendor" });
    const alphaRow = alphaButton.closest('[role="row"]');
    expect(alphaRow).toBeTruthy();
    expect(within(alphaRow as HTMLElement).getAllByRole("gridcell").map(cell => cell.textContent)).toEqual([
      "vendor-a", "Alpha Vendor", "BHD 100.000", "BHD 100.000", "BHD 0.000",
    ]);
    const overallTotal = within(vendorTable).getByText("Overall total").closest('[role="row"]') as HTMLElement;
    expect(within(overallTotal).getAllByRole("gridcell").map(cell => cell.textContent).filter(Boolean)).toEqual([
      "Overall total", "BHD 100.000", "BHD 150.000", "BHD 50.000",
    ]);
    expect(screen.queryByLabelText("Activity type")).toBeNull();
    expect(screen.queryByLabelText("From date")).toBeNull();
    expect(container.querySelectorAll(".all-vendors-print-table thead th")).toHaveLength(0);

    fireEvent.click(alphaButton);
    expect(screen.getByLabelText("From date")).toBeTruthy();
    expect(screen.getByLabelText("To date")).toBeTruthy();
    expect(screen.getAllByLabelText("Branch / Division")).toHaveLength(2);
    expect(screen.getByLabelText("Activity type")).toBeTruthy();
    expect(screen.getByLabelText("Invoice / PO / reference")).toBeTruthy();
    expect(screen.getByTestId("button-print-vendor-activity")).toBeTruthy();
    const activityFlows = screen.getByRole("region", { name: "Alpha Vendor transactions" });
    const flowsGrid = within(activityFlows).getByTestId("table-purchase-flows");
    const flowToggle = await within(flowsGrid).findByRole("button", { name: "Collapse PO-A-01" });
    expect(flowToggle.getAttribute("aria-expanded")).toBe("true");
    expect(await within(flowsGrid).findByText("PURCHASE FLOW · PO-A-01")).toBeTruthy();
    const purchaseFlow = await within(activityFlows).findByTestId("vendor-flow-po-PO-A-01");
    const purchaseTable = await within(purchaseFlow).findByRole("table", { name: "PO-A-01 transactions" });
    expect(within(purchaseFlow).queryByRole("grid")).toBeNull();
    expect(within(purchaseTable).getAllByRole("columnheader").map(header => header.textContent?.trim())).toEqual([
      "Step", "Date", "Reference / description", "Status / posting", "Amount", "Journal debit", "Journal credit", "PO open", "GRNI balance", "AP balance", "Cash / bank paid", "Journal", "Actions",
    ]);
    expect(purchaseTable.querySelector('[data-testid="row-vendor-flow-transaction-PurchaseOrder-po-a"]')?.textContent).toContain("Purchase order");
    expect(purchaseTable.querySelector('[data-testid="row-vendor-flow-transaction-Receipt-grn-a"]')?.textContent).toContain("Goods receipt (GRN)");
    expect(purchaseTable.querySelector('[data-testid="row-vendor-flow-transaction-Invoice-inv-a"]')?.textContent).toContain("Supplier invoice");
    expect(purchaseTable.querySelector('[data-testid="row-vendor-flow-transaction-Payment-pay-a"]')?.textContent).toContain("Vendor payment");
    expect(await within(purchaseFlow).findByRole("button", { name: "INV-A-01" })).toBeTruthy();
    expect(await within(purchaseFlow).findByRole("button", { name: "GRN-A-01" })).toBeTruthy();
    expect(await within(purchaseFlow).findByRole("button", { name: "PO-A-01" })).toBeTruthy();
    const invoiceRow = purchaseTable.querySelector('[data-testid="row-vendor-flow-transaction-Invoice-inv-a"]') as HTMLElement;
    const invoiceSourceLink = await within(invoiceRow).findByRole("link", { name: /Source/ });
    expect(invoiceSourceLink.getAttribute("href")).toContain("/procurement/purchase-entry?purchaseId=inv-a");
    expect(invoiceSourceLink.getAttribute("href")).toContain("from=all-vendors");
    expect(invoiceSourceLink.getAttribute("target")).toBe("_blank");
    expect(invoiceSourceLink.getAttribute("rel")).toContain("noopener");
    fireEvent.change(within(activityFlows).getByRole("textbox", { name: "Search purchase flows" }), {
      target: { value: "Supplier invoice INV-A-01" },
    });
    expect(await within(purchaseTable).findByTestId("row-vendor-flow-transaction-Payment-pay-a")).toBeTruthy();
    fireEvent.click(within(flowsGrid).getByRole("button", { name: "Collapse PO-A-01" }));
    const collapsedFlowToggle = await within(flowsGrid).findByRole("button", { name: "Expand PO-A-01" });
    expect(collapsedFlowToggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(collapsedFlowToggle);
    const expandedPurchaseFlow = await within(activityFlows).findByTestId("vendor-flow-po-PO-A-01");
    fireEvent.click(within(expandedPurchaseFlow).getByRole("button", { name: "INV-A-01" }));
    const transactionDialog = screen.getByRole("dialog", { name: "INV-A-01" });
    expect(transactionDialog.textContent).toContain("Supplier invoice INV-A-01");
    expect(transactionDialog.getAttribute("class")).toContain("max-w-5xl");
    expect(within(transactionDialog).getByText("Transaction summary")).toBeTruthy();
    expect(within(transactionDialog).getByText("Financial impact")).toBeTruthy();
    expect(await within(transactionDialog).findByText("Aged basmati rice")).toBeTruthy();
    expect(within(transactionDialog).getByText("Dry goods")).toBeTruthy();
    expect(transactionDialog.textContent).not.toContain("inv-a");
    const detailSourceLink = within(transactionDialog).getByRole("link", { name: "Open source document" });
    expect(detailSourceLink.getAttribute("target")).toBe("_blank");

    const printHeader = container.querySelector(".all-vendors-print-header");
    expect(printHeader?.querySelector("h1")?.textContent).toBe("MOHAMMED NOOR BUKHARI RESTAURANT W.L.L.");
    expect(printHeader?.textContent).toContain("Account Activity from Beginning until Current");
    expect(printHeader?.textContent).toContain("Account ID: vendor-a");
    expect(printHeader?.textContent).toContain("Account Name: Alpha Vendor");
    expect(container.querySelectorAll(".all-vendors-print-table thead th")).toHaveLength(13);
    expect(container.querySelector("[data-testid='page-all-vendors'] > [data-testid='print-context']")).toBeTruthy();
    expect(container.querySelector("style")?.textContent).toContain("> [data-testid=\"print-context\"]");
  });

  it("keeps internal source UUIDs out of the transaction detail text", async () => {
    const internalId = "8ac448f2-4c4f-4f86-902d-113421b7a910";
    workspace.mockReturnValue({
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
      data: {
        suppliers: [{ id: "vendor-a", name: "Alpha Vendor" }],
        activity: [{
          ...invoice(internalId, "INV-UUID-CHECK", "vendor-a", "Alpha Vendor", 34.5),
          id: `Invoice:${internalId}`,
        }],
        invoices: [{
          id: internalId, no: "INV-UUID-CHECK", invoiceNo: "INV-UUID-CHECK",
          item: "Cooking oil", category: "Pantry", quantity: 3, unitPrice: 11.5, vat: 0, total: 34.5, status: "Received",
        }],
        orders: [],
        payments: [],
        receipts: [],
        credits: [],
        goodsReturns: [],
      },
    });
    render(<AllVendors />);
    fireEvent.click(await screen.findByRole("button", { name: "View activity for Alpha Vendor" }));
    const activityFlows = screen.getByRole("region", { name: "Alpha Vendor transactions" });
    fireEvent.click(await within(activityFlows).findByRole("button", { name: "INV-UUID-CHECK" }));
    const dialog = screen.getByRole("dialog", { name: "INV-UUID-CHECK" });
    expect(await within(dialog).findByText("Cooking oil")).toBeTruthy();
    expect(dialog.textContent).not.toContain(internalId);
  });

  it("shows actual GRN journal totals separately from AP and preserves earlier balances when filtered", async () => {
    const current = workspace();
    current.data.activity = current.data.activity.map((a: any) => ({
      ...a, flowReference: "PO-A-01",
      postingStatus: a.kind === "PurchaseOrder" ? "Commitment only" : "Posted",
      commitmentImpact: a.kind === "PurchaseOrder" ? 100 : a.kind === "Receipt" ? -100 : 0,
      grniImpact: a.kind === "Receipt" ? 100 : a.kind === "Invoice" ? -100 : 0,
      postedApImpact: a.balanceImpact,
      paymentImpact: a.kind === "Payment" ? 100 : 0,
      journalId: a.kind === "Receipt" ? "8ac448f2-4c4f-4f86-902d-113421b7a910" : "",
      journalNo: a.kind === "Receipt" ? "JV-GRN-01" : "",
      journalDebit: a.kind === "PurchaseOrder" ? 0 : a.amount,
      journalCredit: a.kind === "PurchaseOrder" ? 0 : a.amount,
    }));
    render(<AllVendors />);
    fireEvent.click(await screen.findByRole("button", { name: "View activity for Alpha Vendor" }));
    const activityFlows = screen.getByRole("region", { name: "Alpha Vendor transactions" });
    const journal = await within(activityFlows).findByRole("link", { name: "JV-GRN-01" });
    const grnRow = journal.closest("tr") as HTMLTableRowElement;
    const cells = Array.from(grnRow.querySelectorAll("td")).map(cell => cell.textContent);
    expect(cells.slice(5, 11)).toEqual(["BHD 100.000", "BHD 100.000", "BHD 0.000", "BHD 100.000", "BHD 0.000", "BHD 0.000"]);
    expect(journal.getAttribute("href")).toContain("/finance/journal-entries?journal=");
    expect(grnRow.textContent).not.toContain("8ac448f2");
    fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-03-02" } });
    fireEvent.change(screen.getByLabelText("Activity type"), { target: { value: "Payment" } });
    const payBtn = await within(activityFlows).findByRole("button", { name: "PAY-A-01" });
    const paidRow = payBtn.closest("tr") as HTMLTableRowElement;
    const paid = Array.from(paidRow.querySelectorAll("td")).map(cell => cell.textContent);
    expect(paid.slice(7, 11)).toEqual(["BHD 0.000", "BHD 0.000", "BHD 0.000", "BHD 100.000"]);
  });

  it("filters a vendor's popup by activity and invoice or reference number", async () => {
    render(<AllVendors />);

    fireEvent.click(await screen.findByRole("button", { name: "View activity for Alpha Vendor" }));
    const activityFlows = screen.getByRole("region", { name: "Alpha Vendor transactions" });
    fireEvent.change(screen.getByLabelText("Activity type"), { target: { value: "Payment" } });
    expect(within(activityFlows).queryByRole("button", { name: "INV-A-01" })).toBeNull();
    expect(await within(activityFlows).findByRole("button", { name: "PAY-A-01" })).toBeTruthy();
    expect(within(activityFlows).getByText(/Vendor payment/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Invoice / PO / reference"), { target: { value: "INV-A-01" } });
    expect(await within(activityFlows).findByRole("button", { name: "PAY-A-01" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("To date"), { target: { value: "2026-03-01" } });
    expect(within(activityFlows).getByText("No transactions match these filters.")).toBeTruthy();
  });

  it("links every activity type to its specific source record", async () => {
    const sources = [
      ["PurchaseOrder", "po-1", "PO-2026-001", "/procurement/orders", "poId", "poNo"],
      ["Invoice", "invoice-1", "PUR-0001", "/procurement/purchase-entry", "purchaseId", "purchaseNo"],
      ["Receipt", "grn-1", "GRN-2026-001", "/procurement/receiving", "grnId", "grnNo"],
      ["GoodsReturn", "return-1", "GR-2026-001", "/procurement/receiving-return", "returnId", "returnNo"],
      ["Payment", "payment-1", "VP-2026-001", "/procurement/vendor-payments", "paymentId", "paymentNo"],
      ["PurchaseReturn", "credit-1", "PR-2026-001", "/procurement/purchase-returns", "creditId", "creditNo"],
    ] as const;
    workspace.mockReturnValue({
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
      data: {
        suppliers: [{ id: "vendor-a", name: "Alpha Vendor" }],
        activity: sources.map(([kind, id, reference, sourcePath]) => ({
          id: `${kind}:${id}`,
          kind,
          date: "2026-03-01",
          vendorId: "vendor-a",
          vendorName: "Alpha Vendor",
          branch: "Hoora",
          reference,
          status: "Recorded",
          amount: 25,
          balanceImpact: 25,
          sourcePath,
          description: `${kind} source`,
          currency: "BHD",
        })),
        payments: [],
        invoices: [],
        receipts: [],
        credits: [],
        goodsReturns: [],
      },
    });

    render(<AllVendors />);
    fireEvent.click(await screen.findByRole("button", { name: "View activity for Alpha Vendor" }));
    const activityFlows = screen.getByRole("region", { name: "Alpha Vendor transactions" });
    const search = screen.getByRole("textbox", { name: "Search purchase flows" });
    for (const [, id, reference, path, idKey, numberKey] of sources) {
      fireEvent.change(search, { target: { value: reference } });
      const sourceLink = await within(activityFlows).findByRole("link", { name: `Source for ${reference}` });
      expect(sourceLink.getAttribute("target")).toBe("_blank");
      expect(sourceLink.getAttribute("href")).toBe(
        `${path}?${idKey}=${id}&${numberKey}=${encodeURIComponent(reference)}&from=all-vendors`,
      );
    }
  });
});
