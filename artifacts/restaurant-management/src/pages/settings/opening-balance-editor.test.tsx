import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { OpeningBalanceKind, OpeningBalanceWorkspace } from "@workspace/api-client-react";
import { BatchEditor } from "./opening-balance-editor";
import { emptyLine } from "@/lib/opening-balance-validation";

const workspace: OpeningBalanceWorkspace = {
  batches: [], branches: ["Hoora", "Riffa"], staffId: "maker", canApprove: true,
  accounts: [
    { id: "eq", code: "30000", name: "Opening equity", type: "Equity", branch: "All Branches", isControl: false },
    { id: "ap", code: "13040", name: "Accounts payable", type: "Liabilities", branch: "All Branches", isControl: true },
    { id: "ar", code: "11000", name: "Accounts receivable", type: "Assets", branch: "All Branches", isControl: true },
    { id: "cash", code: "12000", name: "Cash in Hand", type: "Assets", branch: "All Branches", isControl: false },
    { id: "other", code: "12001", name: "Other outlet cash", type: "Assets", branch: "Riffa", isControl: false },
  ],
  vendors: [{ id: "v1", code: "S025", name: "Test supplier" }],
  customers: [{ id: "c1", code: "C025", name: "Test customer" }],
};

it.each(["vendor", "customer", "gl"] as OpeningBalanceKind[])("saves the %s form with a separate division and no branch suffix in account labels", kind => {
  const onSave = vi.fn();
  render(<BatchEditor workspace={workspace} initial={{ kind, branch: "", controlAccountId: "", offsetAccountId: "", lines: [emptyLine()] }}
    saving={false} onSave={onSave} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByTestId("button-save-batch"));
  expect(onSave).not.toHaveBeenCalled();
  for (const name of ["Date", "Div.", "A/C Code", "Account Name", "Trans#", "Ref", "Description", "Forward Debit", "Forward Credit"]) {
    expect(screen.getByRole("columnheader", { name })).toBeTruthy();
  }
  fireEvent.change(screen.getByTestId("select-batch-branch"), { target: { value: "Hoora" } });
  fireEvent.change(screen.getByTestId("select-offset-account"), { target: { value: "eq" } });
  expect(screen.getByRole("option", { name: "30000 - Opening equity" })).toBeTruthy();
  if (kind !== "gl") fireEvent.change(screen.getByTestId("select-control-account"), { target: { value: kind === "vendor" ? "ap" : "ar" } });
  const select = screen.getByTestId("select-line-entity-0");
  if (kind === "gl") {
    expect(within(select).queryByRole("option", { name: /Accounts payable|Accounts receivable|Opening equity|Other outlet/ })).toBeNull();
    expect(within(select).getByRole("option", { name: "12000 - Cash in Hand" })).toBeTruthy();
  }
  fireEvent.change(select, { target: { value: kind === "vendor" ? "v1" : kind === "customer" ? "c1" : "cash" } });
  fireEvent.change(screen.getByTestId("input-line-date-0"), { target: { value: "2026-11-30" } });
  fireEvent.change(screen.getByTestId("input-line-division-0"), { target: { value: "AD" } });
  fireEvent.change(screen.getByTestId("input-line-trans-0"), { target: { value: "OPEN-001" } });
  const side = kind === "vendor" ? "credit" : "debit";
  fireEvent.change(screen.getByTestId(`input-line-${side}-0`), { target: { value: "12.3456" } });
  fireEvent.click(screen.getByTestId("button-save-batch"));
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(screen.getByTestId(`input-line-${side}-0`), { target: { value: "12.345" } });
  fireEvent.click(screen.getByTestId("button-save-batch"));
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave.mock.calls[0][0].branch).toBe("Hoora");
  expect(onSave.mock.calls[0][0].lines[0].division).toBe("AD");
  expect(screen.getAllByRole("option").every(option => !option.textContent?.includes("All Branches"))).toBe(true);
});
