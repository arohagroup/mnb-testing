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
const firstHelpText = "Explains which report settings apply to new reports."
const secondHelpText = "Explains when saved reports become available."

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

function renderDialogWithMultipleHelpDescriptions() {
  return render(
    <Dialog open>
      <DialogContent>
        <DialogTitle>Report settings</DialogTitle>
        <DialogDescription info>{firstHelpText}</DialogDescription>
        <DialogDescription info>{secondHelpText}</DialogDescription>
      </DialogContent>
    </Dialog>
  )
}

describe("dialog help description", () => {
  it("keeps multiple help explanations matched to their own triggers", async () => {
    renderDialogWithMultipleHelpDescriptions()
    const dialog = screen.getByRole("dialog", { name: "Report settings" })
    const descriptionIds = dialog.getAttribute("aria-describedby")?.split(" ")
    expect(descriptionIds).toHaveLength(2)
    expect(new Set(descriptionIds).size).toBe(2)

    const helpButtons = screen.getAllByRole("button", {
      name: "More information",
    })

    fireEvent.pointerEnter(helpButtons[0], { pointerType: "mouse" })
    let popovers = await screen.findAllByRole("dialog", {
      name: "More information",
    })
    expect(within(popovers[0]).getByText(firstHelpText)).toBeTruthy()
    expect(within(popovers[0]).queryByText(secondHelpText)).toBeNull()

    fireEvent.pointerLeave(helpButtons[0], { pointerType: "mouse" })
    fireEvent.pointerEnter(helpButtons[1], { pointerType: "mouse" })
    await waitFor(() => {
      popovers = screen.getAllByRole("dialog", { name: "More information" })
      expect(popovers.some((popover) =>
        within(popover).queryByText(secondHelpText)
      )).toBe(true)
    })
    await waitFor(() =>
      expect(
        screen.getAllByRole("dialog", { name: "More information" })
      ).toHaveLength(1)
    )
    popovers = screen.getAllByRole("dialog", { name: "More information" })
    expect(within(popovers[0]).getByText(secondHelpText)).toBeTruthy()
    expect(within(popovers[0]).queryByText(firstHelpText)).toBeNull()
  })

  it("does not open or restore a sibling when a help popover closes", async () => {
    const user = userEvent.setup()
    renderDialogWithMultipleHelpDescriptions()
    const helpButtons = screen.getAllByRole("button", {
      name: "More information",
    })

    await user.click(helpButtons[0])
    let popovers = await screen.findAllByRole("dialog", {
      name: "More information",
    })
    expect(within(popovers[0]).getByText(firstHelpText)).toBeTruthy()

    await user.click(helpButtons[1])
    await waitFor(() =>
      expect(
        screen.getAllByRole("dialog", { name: "More information" })
      ).toHaveLength(1)
    )
    popovers = screen.getAllByRole("dialog", { name: "More information" })
    expect(within(popovers[0]).getByText(secondHelpText)).toBeTruthy()

    await user.click(helpButtons[1])
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "More information" })
      ).toBeNull()
    )
    expect(screen.getByRole("dialog", { name: "Report settings" })).toBeTruthy()
    expect(helpButtons[0].getAttribute("aria-expanded")).toBe("false")
  })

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
