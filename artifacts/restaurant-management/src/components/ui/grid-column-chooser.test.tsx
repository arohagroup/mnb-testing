import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { GridColumnChooser } from "./grid-column-chooser";
import type { GridColumnDescriptor } from "@/lib/grid-column-preferences";

const descriptors: GridColumnDescriptor[] = [
  { colId: "date", headerName: "Date", defaultHide: false, defaultPinned: null },
  { colId: "hierarchy", headerName: "Class / Group / Head", defaultHide: true, defaultPinned: null },
  { colId: "account", headerName: "Account", defaultHide: false, defaultPinned: null },
];

describe("GridColumnChooser", () => {
  it("lists columns and fires toggle, show all, hide all, and reset callbacks", async () => {
    const user = userEvent.setup();
    const onToggleColumn = vi.fn();
    const onShowAll = vi.fn();
    const onHideAll = vi.fn();
    const onResetToDefault = vi.fn();

    render(
      <GridColumnChooser
        columns={descriptors}
        visibility={{ date: true, hierarchy: false, account: true }}
        onToggleColumn={onToggleColumn}
        onShowAll={onShowAll}
        onHideAll={onHideAll}
        onResetToDefault={onResetToDefault}
      />,
    );

    const trigger = screen.getByTestId("button-column-chooser");
    expect(trigger.textContent).toContain("2/3");

    await user.click(trigger);

    expect(screen.getByText("2 of 3 visible")).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: "Class / Group / Head" }));
    expect(onToggleColumn).toHaveBeenCalledWith("hierarchy", true);

    await user.click(screen.getByTestId("button-columns-show-all"));
    expect(onShowAll).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTestId("button-columns-hide-all"));
    expect(onHideAll).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTestId("button-columns-reset"));
    expect(onResetToDefault).toHaveBeenCalledTimes(1);
  });
});
