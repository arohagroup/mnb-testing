import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { NativeSelect } from "@/components/ui/native-select";

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as typeof ResizeObserver;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
});

describe("NativeSelect adapter", () => {
  it("keeps the original value and change-event behavior for short lists", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = render(
      <form>
        <NativeSelect name="branch" required aria-label="Branch" onChange={onChange}>
          <option value="">Select branch</option>
          <option value="Hoora">Hoora</option>
          <option value="Muharraq">Muharraq</option>
        </NativeSelect>
      </form>,
    );

    await user.click(screen.getByRole("combobox", { name: "Branch" }));
    await user.click(screen.getByRole("option", { name: "Muharraq" }));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ target: expect.objectContaining({ value: "Muharraq" }) }),
    );
    expect((container.querySelector('select[name="branch"]') as HTMLSelectElement).value).toBe("Muharraq");
  });

  it("uses a searchable menu for long lists and shows the complete label", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const choices = Array.from({ length: 12 }, (_, index) => `Catalog item ${index + 1} with a complete name`);
    const { container } = render(
      <NativeSelect name="inventory" aria-label="Inventory item" defaultValue={choices[0]} onChange={onChange}>
        {choices.map(choice => <option key={choice} value={choice}>{choice}</option>)}
      </NativeSelect>,
    );

    await user.click(screen.getByRole("combobox", { name: "Inventory item" }));
    expect(screen.getByPlaceholderText("Search options…")).toBeTruthy();
    const optionList = screen.getByRole("listbox");
    expect(optionList.style.maxHeight).toBe("min(45dvh, 280px)");
    expect(optionList.className).toContain("overflow-y-auto");
    expect(optionList.className).toContain("overscroll-y-contain");
    await user.click(screen.getByRole("option", { name: choices[11] }));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ target: expect.objectContaining({ value: choices[11] }) }),
    );
    expect((container.querySelector('select[name="inventory"]') as HTMLSelectElement).value).toBe(choices[11]);
  });

  it("associates a wrapping label with the styled combobox rather than the hidden native select", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <label>
        <span>Outlet</span>
        <NativeSelect name="outlet" aria-label="Outlet" defaultValue="Hoora">
          <option value="Hoora">Hoora</option>
          <option value="Muharraq">Muharraq</option>
        </NativeSelect>
      </label>,
    );

    const hiddenSelect = container.querySelector('select[name="outlet"]') as HTMLSelectElement;
    expect(hiddenSelect.hidden).toBe(true);

    const label = container.querySelector("label") as HTMLLabelElement;
    const combobox = screen.getByRole("combobox", { name: "Outlet" });
    expect(label.control).toBe(combobox);

    await user.click(screen.getByText("Outlet"));
    expect(screen.getByRole("option", { name: "Muharraq" })).toBeTruthy();
  });
});
