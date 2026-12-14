import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { periodRange, type DashboardDateRange } from "@/lib/dashboard-date-ranges";
import { DashboardFilters } from "./filters";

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

type Preset = "today" | "7d" | "30d" | "custom";

function FilterHarness() {
  const [preset, setPreset] = useState<Preset>("7d");
  const [range, setRange] = useState<DashboardDateRange>({ from: "2026-10-29", to: "2026-11-04" });

  return (
    <DashboardFilters
      location="all"
      branches={[]}
      onLocation={() => undefined}
      preset={preset}
      range={range}
      onPreset={next => {
        setPreset(next);
        setRange(periodRange(next, "2026-11-04"));
      }}
      onRangeChange={next => {
        setPreset("custom");
        setRange(next);
      }}
      fetching={false}
      onRefresh={() => undefined}
    />
  );
}

describe("executive dashboard date filters", () => {
  it("shows only the requested quick periods and always shows editable From and To dates", () => {
    render(<FilterHarness />);

    expect(screen.getByRole("button", { name: "Today" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Last 7 days" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Last 30 days" })).toBeTruthy();
    expect(screen.queryByText("Period")).toBeNull();
    expect(screen.queryByRole("button", { name: "Custom" })).toBeNull();
    expect(screen.queryByRole("button", { name: "This week" })).toBeNull();
    expect(screen.queryByRole("button", { name: "This month" })).toBeNull();
    expect(screen.queryByRole("button", { name: "This year" })).toBeNull();

    const startDate = screen.getByLabelText("From date") as HTMLInputElement;
    const endDate = screen.getByLabelText("To date") as HTMLInputElement;
    expect(startDate.value).toBe("2026-10-29");
    expect(endDate.value).toBe("2026-11-04");

    fireEvent.change(startDate, { target: { value: "2026-10-30" } });
    expect((screen.getByLabelText("From date") as HTMLInputElement).value).toBe("2026-10-30");

    fireEvent.click(screen.getByRole("button", { name: "Last 30 days" }));
    expect((screen.getByLabelText("From date") as HTMLInputElement).value).toBe("2026-10-06");
    expect((screen.getByLabelText("To date") as HTMLInputElement).value).toBe("2026-11-04");
  });

  it("renders a single styled location dropdown without a backing native select", async () => {
    const user = userEvent.setup();
    const onLocation = vi.fn();
    const { container } = render(
      <DashboardFilters
        location="all"
        branches={["Hoora", "Muharraq"]}
        onLocation={onLocation}
        preset="7d"
        range={{ from: "2026-10-29", to: "2026-11-04" }}
        onPreset={() => undefined}
        onRangeChange={() => undefined}
        fetching={false}
        onRefresh={() => undefined}
      />,
    );

    expect(container.querySelector("select")).toBeNull();
    const trigger = screen.getByRole("combobox", { name: "Filter by location" });
    expect(trigger.closest("label")).toBeNull();

    await user.click(trigger);
    await user.click(screen.getByRole("option", { name: "Hoora" }));
    expect(onLocation).toHaveBeenCalledWith("Hoora");
  });
});
