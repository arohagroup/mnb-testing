import { describe, expect, it, vi } from "vitest";
import { assetRegisterRows, printAssetLabel } from "./fixed-asset-output";

const asset = {
  code: "MNB-HBN-IT-COM-2026-12-001", name: "Dell <b>", category: "Laptop",
  department: "IT", branch: "Hoora", purchase_date: "2026-12-21", purchase_value: "100.000", status: "Active",
};

describe("fixed asset outputs", () => {
  it("exports the asset number", () => {
    expect(assetRegisterRows([asset])[1].slice(0, 2)).toEqual([asset.code, asset.name]);
  });

  it("prints a barcode label without interpreting the asset name as HTML", () => {
    const doc = document.implementation.createHTMLDocument();
    const print = vi.fn();
    vi.spyOn(window, "open").mockReturnValue({ document: doc, print, focus: vi.fn() } as unknown as Window);
    expect(printAssetLabel(asset)).toBe(true);
    expect(doc.querySelectorAll("svg rect").length).toBeGreaterThan(20);
    expect(doc.body.textContent).toContain(asset.code);
    expect(doc.querySelector("b")).toBeNull();
    expect(print).toHaveBeenCalled();
  });
});
