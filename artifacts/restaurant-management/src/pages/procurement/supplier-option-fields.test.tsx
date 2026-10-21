import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { SupplierOptionFields, supplierOptionsKey } from "./supplier-option-fields";

vi.mock("@/lib/api", () => ({ api: { vendors: { options: vi.fn(), addOption: vi.fn() } } }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
const defaults = { categories: ["Produce", "Equipment"], paymentTerms: ["Net 30", "Cash on Delivery"] };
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
  it("saves a category, selects it, and keeps it available when the form is reopened", async () => {
    const user = userEvent.setup();
    const updated = { ...defaults, categories: [...defaults.categories, "Spices"] };
    vi.mocked(api.vendors.addOption).mockResolvedValue(updated);
    const view = mount();
    await screen.findByRole("option", { name: "Equipment" });
    await user.click(screen.getByRole("button", { name: "Add new category" }));
    await user.type(screen.getByLabelText("New category"), "  Spices  ");
    await user.click(screen.getByRole("button", { name: "Save option" }));
    await waitFor(() => expect((screen.getByRole("combobox", { name: "Category *" }) as HTMLSelectElement).value).toBe("Spices"));
    expect(api.vendors.addOption).toHaveBeenCalledWith({ kind: "category", name: "Spices" });
    expect(view.client.getQueryData(supplierOptionsKey)).toEqual(updated);
    view.unmount();
    vi.mocked(api.vendors.options).mockResolvedValue(updated);
    mount();
    expect(await screen.findByRole("option", { name: "Spices" })).toBeTruthy();
  });

  it("saves and selects a custom payment term without changing the category", async () => {
    const user = userEvent.setup();
    vi.mocked(api.vendors.addOption).mockResolvedValue({ ...defaults, paymentTerms: [...defaults.paymentTerms, "Net 90"] });
    mount();
    await screen.findByRole("option", { name: "Equipment" });
    await user.click(screen.getByRole("button", { name: "Add new payment terms" }));
    await user.type(screen.getByLabelText("New payment terms"), "Net 90");
    await user.click(screen.getByRole("button", { name: "Save option" }));
    await waitFor(() => expect((screen.getByRole("combobox", { name: "Payment Terms" }) as HTMLSelectElement).value).toBe("Net 90"));
    expect((screen.getByRole("combobox", { name: "Category *" }) as HTMLSelectElement).value).toBe("Produce");
  });

  it("shows duplicate errors without adding an option or changing the selected value", async () => {
    const user = userEvent.setup();
    vi.mocked(api.vendors.addOption).mockRejectedValue(new Error("This option already exists."));
    mount();
    await screen.findByRole("option", { name: "Equipment" });
    await user.click(screen.getByRole("button", { name: "Add new category" }));
    await user.type(screen.getByLabelText("New category"), "produce");
    await user.click(screen.getByRole("button", { name: "Save option" }));
    expect((await screen.findByRole("alert")).textContent).toContain("already exists");
    expect((screen.getByRole("combobox", { name: "Category *" }) as HTMLSelectElement).value).toBe("Produce");
  });

  it("cancels or rejects an empty option without saving", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByRole("option", { name: "Equipment" });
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
    expect(await screen.findByRole("option", { name: "Equipment" })).toBeTruthy();
  });
});
