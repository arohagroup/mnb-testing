import { describe, expect, it } from "vitest";
import { filterNavigationItems } from "@/components/navigation-filter";

type Item = {
  label: string;
  href: string;
  allowed: boolean;
  children?: Item[];
};

const canView = (item: Item) => item.allowed;

describe("navigation module search", () => {
  const sections: Item[] = [
    {
      label: "Invoicing",
      href: "/invoicing",
      allowed: true,
      children: [
        { label: "E-Invoices", href: "/invoicing/invoices", allowed: true },
        { label: "Quotations", href: "/invoicing/quotations", allowed: true },
        { label: "Sales Returns", href: "/invoicing/sales-returns", allowed: false },
      ],
    },
    { label: "Menu Management", href: "/pos", allowed: true },
  ];

  it("returns matching nested modules and keeps their parent visible", () => {
    expect(filterNavigationItems(sections, "Restaurant Operations", "quotations", canView)).toEqual([
      {
        ...sections[0],
        children: [{ label: "Quotations", href: "/invoicing/quotations", allowed: true }],
      },
    ]);
  });

  it("shows all permitted modules when the section name matches", () => {
    expect(filterNavigationItems(sections, "Restaurant Operations", "operations", canView)).toEqual([
      {
        ...sections[0],
        children: sections[0].children?.slice(0, 2),
      },
      sections[1],
    ]);
  });
});
