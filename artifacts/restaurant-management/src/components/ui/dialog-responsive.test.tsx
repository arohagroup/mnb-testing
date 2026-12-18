import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./dialog";

function DialogWithHelp() {
  return (
    <Dialog open>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Supplier details</DialogTitle>
          <DialogDescription info>
            Help text that should remain available in a compact dialog.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-[900px]">Long form content</div>
      </DialogContent>
    </Dialog>
  );
}

describe("compact dialog behavior", () => {
  it("bounds dialog and help content for narrow screens", () => {
    render(<DialogWithHelp />);

    const dialog = screen.getByRole("dialog");
    const helpButton = screen.getByRole("button", { name: "More information" });
    const closeButton = screen.getByRole("button", { name: "Close" });

    expect(dialog.className).toContain("w-[calc(100vw-2rem)]");
    expect(dialog.className).toContain("max-h-[calc(100dvh-2rem)]");
    expect(dialog.className).toContain("overscroll-contain");
    expect(closeButton.className).toContain("h-9 w-9");
    expect(helpButton.className).toContain("h-9 w-9");
  });

  it("opens and dismisses help with repeated touch-style taps", async () => {
    const user = userEvent.setup();
    render(<DialogWithHelp />);

    const trigger = screen.getByRole("button", { name: "More information" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    await user.click(trigger);
    const helpPopover = screen.getByRole("dialog", { name: "More information" });
    expect(helpPopover.textContent).toContain("Help text that should remain available");
    expect(helpPopover.className).toContain("max-w-[calc(100vw-2rem)]");
    expect(helpPopover.className).toContain("max-h-[calc(100dvh-2rem)]");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    await user.click(trigger);
    expect(screen.queryByRole("dialog", { name: "More information" })).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });
});
