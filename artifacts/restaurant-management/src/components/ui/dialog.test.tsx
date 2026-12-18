import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"

const helpText = "Explains how this setting affects future reports."

function renderDialog() {
  return render(
    <Dialog open>
      <DialogContent>
        <DialogTitle>Report settings</DialogTitle>
        <button type="button">Save settings</button>
        <DialogDescription info>{helpText}</DialogDescription>
      </DialogContent>
    </Dialog>
  )
}

describe("dialog help description", () => {
  it("opens on hover and keyboard focus, then closes when those interactions end", async () => {
    renderDialog()
    const helpButton = screen.getByRole("button", { name: "More information" })

    fireEvent.pointerEnter(helpButton, { pointerType: "mouse" })
    const popover = await screen.findByRole("dialog", {
      name: "More information",
    })
    expect(popover.textContent).toContain(helpText)
    fireEvent.pointerLeave(helpButton, { pointerType: "mouse" })
    fireEvent.pointerEnter(popover, { pointerType: "mouse" })
    expect(screen.getByRole("dialog", { name: "More information" })).toBe(
      popover
    )
    fireEvent.pointerLeave(popover, { pointerType: "mouse" })
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "More information" })
      ).toBeNull()
    )
  })

  it("opens when keyboard navigation focuses the help button and closes after focus leaves", async () => {
    const user = userEvent.setup()
    renderDialog()
    const helpButton = screen.getByRole("button", { name: "More information" })

    for (
      let tabCount = 0;
      tabCount < 4 && document.activeElement !== helpButton;
      tabCount += 1
    ) {
      await user.tab()
    }
    expect(document.activeElement).toBe(helpButton)
    expect(
      (await screen.findByRole("dialog", { name: "More information" }))
        .textContent
    ).toContain(helpText)

    await user.tab()
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "More information" })
      ).toBeNull()
    )
  })

  it("toggles by click and closes on Escape without closing the dialog", async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = screen.getByRole("dialog", { name: "Report settings" })
    const helpButton = screen.getByRole("button", { name: "More information" })

    await user.click(helpButton)
    expect(
      await screen.findByRole("dialog", { name: "More information" })
    ).toBeTruthy()
    await user.click(helpButton)
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "More information" })
      ).toBeNull()
    )

    await user.click(helpButton)
    expect(
      await screen.findByRole("dialog", { name: "More information" })
    ).toBeTruthy()
    await user.keyboard("{Escape}")
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "More information" })
      ).toBeNull()
    )
    expect(screen.getByRole("dialog", { name: "Report settings" })).toBe(dialog)
  })

  it("closes a clicked-open popover on an outside click", async () => {
    const user = userEvent.setup()
    renderDialog()

    await user.click(screen.getByRole("button", { name: "More information" }))
    expect(
      await screen.findByRole("dialog", { name: "More information" })
    ).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Save settings" }))

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "More information" })
      ).toBeNull()
    )
    expect(screen.getByRole("dialog", { name: "Report settings" })).toBeTruthy()
  })

  it("keeps a touch-activated help popover open after the pointer leaves", async () => {
    renderDialog()
    const helpButton = screen.getByRole("button", { name: "More information" })

    fireEvent.pointerEnter(helpButton, { pointerType: "touch" })
    fireEvent.click(helpButton)
    fireEvent.pointerLeave(helpButton, { pointerType: "touch" })

    expect(
      (await screen.findByRole("dialog", { name: "More information" }))
        .textContent
    ).toContain(helpText)
  })

  it("keeps the help text available as the dialog's accessible description", () => {
    renderDialog()
    const dialog = screen.getByRole("dialog", { name: "Report settings" })
    const descriptionId = dialog.getAttribute("aria-describedby")

    expect(descriptionId).toBeTruthy()
    const description = document.getElementById(descriptionId!)
    expect(description?.textContent).toContain(helpText)
    expect(description?.classList.contains("sr-only")).toBe(true)
    expect(
      within(dialog)
        .getByRole("button", { name: "More information" })
        .getAttribute("aria-controls")
    ).toBeTruthy()
  })
})
