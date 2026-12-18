import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { PopupDetailRow } from "./popup-detail-row";

const fields = [
  { label: "Supplier", value: "TEST - Procurement Flow Vendor 01" },
  { label: "Contact Person", value: "Test Contact" },
  { label: "Phone", value: "987654" },
  { label: "Email", value: "testcontact@gmail.com" },
  { label: "Payment Terms", value: "Net 30" },
];

describe("PopupDetailRow layout toggle", () => {
  it("starts wrapped and can switch to a single horizontally scrollable row", async () => {
    const user = userEvent.setup();
    render(<PopupDetailRow fields={fields} ariaLabel="Supplier details" />);

    const region = screen.getByRole("region", { name: "Supplier details" });
    const details = region.querySelector("dl")!;
    const fieldsViewport = within(region).getByTestId("popup-detail-fields");
    const showSingleRow = within(region).getByRole("button", { name: "Show fields in one row" });

    expect(fieldsViewport.contains(showSingleRow)).toBe(false);
    expect(details.className).toContain("grid");
    expect(details.style.gridTemplateColumns).toContain("auto-fit");

    await user.click(showSingleRow);
    const wrapFields = within(region).getByRole("button", { name: "Wrap fields into multiple rows" });
    expect(wrapFields).toBeTruthy();
    expect(fieldsViewport.contains(wrapFields)).toBe(false);
    expect(region.querySelector("dl")?.className).toContain("w-max");

    await user.click(within(region).getByRole("button", { name: "Wrap fields into multiple rows" }));
    expect(within(region).getByRole("button", { name: "Show fields in one row" })).toBeTruthy();
    expect(region.querySelector("dl")?.className).toContain("grid");
  });

  it("keeps all field values available in either layout", async () => {
    const user = userEvent.setup();
    render(<PopupDetailRow fields={fields} ariaLabel="Supplier details" />);
    const region = screen.getByRole("region", { name: "Supplier details" });

    for (const field of fields) {
      expect(within(region).getByText(field.value)).toBeTruthy();
    }

    await user.click(within(region).getByRole("button", { name: "Show fields in one row" }));
    for (const field of fields) {
      expect(within(region).getByText(field.value)).toBeTruthy();
    }
  });
});
