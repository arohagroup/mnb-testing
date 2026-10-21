import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import Approvals from "./approvals";

vi.mock("@/lib/api", () => ({
  default: { approvals: { list: vi.fn(), updateStatus: vi.fn(), resubmit: vi.fn() } },
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

const supplierApproval = {
  id: "APR-SUPPLIER",
  type: "Vendor Creation",
  submittedBy: "Administrator",
  date: "2026-10-21",
  amount: null,
  description: "Original supplier description",
  status: "Pending",
  supplierName: "Current Supplier Name",
  sourceNo: "V-123",
  sourcePath: "/procurement/vendors",
};

beforeEach(() => {
  vi.mocked(api.approvals.list).mockResolvedValue([{ ...supplierApproval }]);
});
afterEach(() => vi.clearAllMocks());

describe("supplier names in approval workflow", () => {
  it("shows the linked name in the list and the details separately from the description", async () => {
    const user = userEvent.setup();
    render(<Approvals />);
    await user.click((await screen.findAllByText("APR-SUPPLIER"))[0]);
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("Supplier Name")).toBeTruthy();
    expect(dialog.getByText("Current Supplier Name")).toBeTruthy();
    expect(dialog.getByText("Original supplier description")).toBeTruthy();
    expect(api.approvals.updateStatus).not.toHaveBeenCalled();
  });

  it("keeps the supplier name in confirmation and details after an approval response", async () => {
    const user = userEvent.setup();
    vi.mocked(api.approvals.updateStatus).mockResolvedValue({ ...supplierApproval, status: "Approved" });
    render(<Approvals />);
    await user.click((await screen.findAllByText("APR-SUPPLIER"))[0]);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Approve" }));
    const confirmation = within(screen.getByRole("dialog", { name: "Approve Request" }));
    expect(confirmation.getByText("Current Supplier Name")).toBeTruthy();
    await user.click(confirmation.getByRole("button", { name: "Confirm Approve" }));
    const details = await screen.findByRole("dialog");
    expect(within(details).getByText("Current Supplier Name")).toBeTruthy();
    expect(within(details).getByText("Approved")).toBeTruthy();
  });

  it("searches by the linked supplier name even if the description differs", async () => {
    const user = userEvent.setup();
    render(<Approvals />);
    await screen.findAllByText("APR-SUPPLIER");
    await user.type(screen.getByPlaceholderText(/search/i), "Current Supplier");
    expect(screen.getAllByText("APR-SUPPLIER").length).toBeGreaterThan(0);
  });

  it("does not invent a name for an unavailable supplier", async () => {
    vi.mocked(api.approvals.list).mockResolvedValue([{ ...supplierApproval, supplierName: null }]);
    const user = userEvent.setup();
    render(<Approvals />);
    await user.click((await screen.findAllByText("APR-SUPPLIER"))[0]);
    expect(within(screen.getByRole("dialog")).getByText("Supplier not linked or no longer available")).toBeTruthy();
  });

  it("does not label a journal request as a supplier", async () => {
    vi.mocked(api.approvals.list).mockResolvedValue([{ ...supplierApproval, type: "Journal Entry", supplierName: null }]);
    const user = userEvent.setup();
    render(<Approvals />);
    await user.click((await screen.findAllByText("APR-SUPPLIER"))[0]);
    expect(within(screen.getByRole("dialog")).queryByText("Supplier Name")).toBeNull();
  });
});
