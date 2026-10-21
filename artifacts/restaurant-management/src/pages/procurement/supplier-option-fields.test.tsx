import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { SupplierOptionFields, supplierOptionsKey } from "./supplier-option-fields";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

vi.mock("@/lib/api", () => ({ api: { vendors: { options: vi.fn(), addOption: vi.fn(), deleteCategory: vi.fn() } } }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
const defaults = { categories: ["Produce", "Equipment"], paymentTerms: ["Net 30", "Cash on Delivery"], deletableCategories: [] as string[] };
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
function Form() {
  const [category, setCategory] = useState("Produce");
  const [terms, setTerms] = useState("Net 30");
  return <SupplierOptionFields category={category} paymentTerms={terms} onCategoryChange={setCategory} onPaymentTermsChange={setTerms} />;
}
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(<QueryClientProvider client={client}><Form /></QueryClientProvider>);
  return { ...result, client };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.vendors.options).mockResolvedValue(defaults);
});

describe("custom supplier categories and payment terms", () => {
  it("allows mouse-wheel scrolling in the category list inside a modal supplier form", async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}>
      <Dialog open><DialogContent><DialogTitle>Add supplier</DialogTitle>
        <DialogDescription>Supplier details</DialogDescription><Form />
      </DialogContent></Dialog>
    </QueryClientProvider>);
    await waitFor(() => expect((screen.getByLabelText("Category *") as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByLabelText("Category *"));
    const list = screen.getByRole("button", { name: "Select category Produce" }).parentElement!.parentElement!;
    list.style.overflowY = "auto";
    Object.defineProperties(list, {
      scrollHeight: { configurable: true, value: 1000 },
      clientHeight: { configurable: true, value: 256 },
      scrollTop: { configurable: true, writable: true, value: 100 },
    });
    const down = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 80 });
    fireEvent(list, down);
    expect(down.defaultPrevented).toBe(false);
    const up = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -80 });
    fireEvent(list, up);
    expect(up.defaultPrevented).toBe(false);
  });
  it("saves a category, selects it, and keeps it available when the form is reopened", async () => {
    const user = userEvent.setup();
    const updated = { ...defaults, categories: [...defaults.categories, "Spices"], deletableCategories: ["Spices"] };
    vi.mocked(api.vendors.addOption).mockResolvedValue(updated);
    const view = mount();
    await waitFor(() => expect((screen.getByLabelText("Category *") as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole("button", { name: "Add new category" }));
    await user.type(screen.getByLabelText("New category"), "  Spices  ");
    await user.click(screen.getByRole("button", { name: "Save option" }));
    await waitFor(() => expect(screen.getByLabelText("Category *").textContent).toContain("Spices"));
    expect(api.vendors.addOption).toHaveBeenCalledWith({ kind: "category", name: "Spices" });
    expect(view.client.getQueryData(supplierOptionsKey)).toEqual(updated);
    view.unmount();
    vi.mocked(api.vendors.options).mockResolvedValue(updated);
    mount();
    await waitFor(() => expect((screen.getByLabelText("Category *") as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByLabelText("Category *"));
    expect(await screen.findByRole("button", { name: "Select category Spices" })).toBeTruthy();
  });

  it("saves and selects a custom payment term without changing the category", async () => {
    const user = userEvent.setup();
    vi.mocked(api.vendors.addOption).mockResolvedValue({ ...defaults, paymentTerms: [...defaults.paymentTerms, "Net 90"] });
    mount();
    await waitFor(() => expect((screen.getByLabelText("Category *") as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole("button", { name: "Add new payment terms" }));
    await user.type(screen.getByLabelText("New payment terms"), "Net 90");
    await user.click(screen.getByRole("button", { name: "Save option" }));
    await waitFor(() => expect((screen.getByRole("combobox", { name: "Payment Terms" }) as HTMLSelectElement).value).toBe("Net 90"));
    expect(screen.getByLabelText("Category *").textContent).toContain("Produce");
  });

  it("shows duplicate errors without adding an option or changing the selected value", async () => {
    const user = userEvent.setup();
    vi.mocked(api.vendors.addOption).mockRejectedValue(new Error("This option already exists."));
    mount();
    await waitFor(() => expect((screen.getByLabelText("Category *") as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole("button", { name: "Add new category" }));
    await user.type(screen.getByLabelText("New category"), "produce");
    await user.click(screen.getByRole("button", { name: "Save option" }));
    expect((await screen.findByRole("alert")).textContent).toContain("already exists");
    expect(screen.getByLabelText("Category *").textContent).toContain("Produce");
  });

  it("cancels or rejects an empty option without saving", async () => {
    const user = userEvent.setup();
    mount();
    await waitFor(() => expect((screen.getByLabelText("Category *") as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole("button", { name: "Add new category" }));
    fireEvent.change(screen.getByLabelText("New category"), { target: { value: "   " } });
    expect((screen.getByRole("button", { name: "Save option" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("New category")).toBeNull();
    expect(api.vendors.addOption).not.toHaveBeenCalled();
  });

  it("offers a retry if loading saved options fails", async () => {
    vi.mocked(api.vendors.options).mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValue(defaults);
    const user = userEvent.setup();
    mount();
    expect((await screen.findByRole("alert")).textContent).toContain("Could not load");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect((screen.getByLabelText("Category *") as HTMLButtonElement).disabled).toBe(false));
  });

  it("offers delete only for unused custom categories and lets the user cancel", async () => {
    const user = userEvent.setup();
    vi.mocked(api.vendors.options).mockResolvedValue({ ...defaults, categories: [...defaults.categories, "testing", "Used custom"], deletableCategories: ["testing"] });
    mount();
    await waitFor(() => expect((screen.getByLabelText("Category *") as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByLabelText("Category *"));
    expect(screen.queryByRole("button", { name: "Delete category Produce" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete category Used custom" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Delete category testing" }));
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(api.vendors.deleteCategory).not.toHaveBeenCalled();
  });

  it("deletes a selected custom category, clears the selection, and updates the list", async () => {
    const user = userEvent.setup();
    vi.mocked(api.vendors.options).mockResolvedValue({ ...defaults, categories: [...defaults.categories, "testing"], deletableCategories: ["testing"] });
    vi.mocked(api.vendors.deleteCategory).mockResolvedValue(defaults);
    const { client } = mount();
    await waitFor(() => expect((screen.getByLabelText("Category *") as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByLabelText("Category *"));
    await user.click(screen.getByRole("button", { name: "Select category testing" }));
    expect(screen.getByLabelText("Category *").textContent).toContain("testing");
    await user.click(screen.getByLabelText("Category *"));
    await user.click(screen.getByRole("button", { name: "Delete category testing" }));
    await user.click(screen.getByRole("button", { name: /^Delete category$/ }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(api.vendors.deleteCategory).toHaveBeenCalledWith("testing");
    expect(screen.getByLabelText("Category *").textContent).toContain("Select category");
    expect(client.getQueryData(supplierOptionsKey)).toEqual(defaults);
    await user.click(screen.getByLabelText("Category *"));
    expect(screen.queryByRole("button", { name: "Select category testing" })).toBeNull();
  });

  it("keeps the category if the server finds it is now used by a supplier", async () => {
    const user = userEvent.setup();
    vi.mocked(api.vendors.options).mockResolvedValue({ ...defaults, categories: [...defaults.categories, "testing"], deletableCategories: ["testing"] });
    vi.mocked(api.vendors.deleteCategory).mockRejectedValue(new Error("This category is used by a supplier and cannot be deleted."));
    const { client } = mount();
    await waitFor(() => expect((screen.getByLabelText("Category *") as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByLabelText("Category *"));
    await user.click(screen.getByRole("button", { name: "Delete category testing" }));
    await user.click(screen.getByRole("button", { name: /^Delete category$/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("used by a supplier");
    expect((client.getQueryData(supplierOptionsKey) as typeof defaults).categories).toContain("testing");
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });
});
