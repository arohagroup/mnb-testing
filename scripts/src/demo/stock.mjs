import assert from "node:assert/strict";
import { materials, itemId, money, actor, openingDate } from "./context.mjs";
export async function opening(ctx) {
  for (const branch of ctx.branches) {
    const map = ctx.maps[branch.id];
    const bank = ctx.bank[branch.id];
    const capital = branch.type === "Restaurant" ? 50000 : 150000;
    await ctx.post("bank_account", bank.id, "opening", openingDate, branch, [
      { accountId: map.bankLedger, debit: capital, credit: 0 },
      { accountId: map.cashOnHand, debit: 5000, credit: 0 },
      { accountId: map.pettyCash, debit: 1000, credit: 0 },
      { accountId: map.openingBalanceEquity, debit: 0, credit: capital + 6000 },
    ], { documentedOpening: `DEMO shareholder capital; bank ${capital}, cash 5,000, petty cash 1,000 BHD. No opening debt.` });
    if (branch.type === "Head Office") continue;
    const quantities = branch.type === "Warehouse" ? [1000, 1000, 500, 100] : [50, 50, 20, 5];
    const lines = materials.slice(0, 4).map((m, i) => ({ key: m.key, qty: quantities[i] }));
    const value = money(lines.reduce((n, l) => n + l.qty * materials.find(m => m.key === l.key).cost, 0));
    const row = await ctx.insert("stock_adjustments", { no: `DEMO-OPEN-${branch.id}`, date: openingDate,
      branch: branch.name, type: "Opening Stock", status: "Posted", reason: "DEMO documented opening inventory contributed as capital",
      lines: lines.map(l => { const m = materials.find(m => m.key === l.key); return {
        itemId: itemId(branch, m.key), item: m.name, unit: m.unit, systemQty: 0,
        actualQty: l.qty, unitCost: m.cost, value: l.qty * m.cost,
      }; }) });
    await ctx.approve("stock_adjustment", row, branch, openingDate, value, "/warehouse/stock-adjustments");
    await ctx.move("stock_adjustment", row.id, "posted", openingDate, branch, lines);
    await ctx.post("stock_adjustment", row.id, "posted", openingDate, branch, [
      { accountId: map.inventoryAsset, debit: value, credit: 0 },
      { accountId: map.openingBalanceEquity, debit: 0, credit: value },
    ], { documentedOpening: true, inventoryValue: value, lines: row.lines });
  }
}
export async function produce(ctx, date, branch, product, quantity, recipe) {
  const material = materials.find(m => m.key === product);
  const consumed = Object.entries(recipe).map(([key, qty]) => ({ key, qty: money(-qty * quantity) }));
  const inputValue = money(consumed.reduce((n, l) => n - l.qty * materials.find(m => m.key === l.key).cost, 0));
  assert.equal(inputValue, money(quantity * material.cost), "Production BOM must conserve inventory value.");
  const row = await ctx.insert("production_entries", { no: `DEMO-PE-${date}-${branch.id}-${product}`, date,
    branch: branch.name, finished_product: material.name, output_qty: quantity, output_unit: material.unit,
    status: "Completed", bom: consumed.map(l => {
      const m = materials.find(m => m.key === l.key);
      return { rawMaterial: m.name, qty: -l.qty, unit: m.unit, unitCost: m.cost, totalCost: -l.qty * m.cost };
    }), notes: "DEMO value-neutral conversion: no change in the branch inventory control total." });
  await ctx.move("production_entry", row.id, "consumed", date, branch, consumed);
  await ctx.move("production_entry", row.id, "produced", date, branch, [{ key: product, qty: quantity }]);
}
export async function purchaseMonth(ctx, date) {
  const branch = ctx.warehouse;
  const map = ctx.maps[branch.id];
  // All receipts use fixed, documented demo costs, so transfers and production retain exact valuation.
  const quantities = [9500, 7800, 1750, 700];
  const monthIndex = Number(date.slice(5, 7));
  for (const [i, material] of materials.slice(0, 4).entries()) {
    const vendor = ctx.vendors[i];
    const qty = quantities[i], net = money(qty * material.cost);
    const rate = ctx.tax.vat.vatRegistered ? ctx.tax.vat.vatRate : 0;
    const vat = money(net * rate / 100), total = money(net + vat);
    const poId = `DEMO-PO-${date}-${i}`;
    const po = await ctx.insert("purchase_orders", { id: poId, no: poId, date, vendor_id: vendor.id,
      vendor_name: vendor.name, branch: branch.name, status: "Approved", notes: "DEMO monthly warehouse replenishment",
      delivery_date: date, total, vat_rate: rate });
    await ctx.insert("purchase_order_lines", { po_id: po.id, item: material.name, qty,
      unit: material.unit, unit_price: material.cost, total: net });
    await ctx.approve("purchase_order", po, branch, date, total, "/procurement/purchase-orders");
    const receipt = await ctx.insert("goods_receiving", { no: `DEMO-GRN-${date}-${i}`, date,
      po_ref: po.no, vendor: vendor.name, branch: branch.name, status: "Posted",
      account_id: map.inventoryAsset, grni_flow: true, remarks: "DEMO purchase receipt; no duplicate invoice stock movement",
      lines: [{ item: material.name, orderedQty: qty, receivedQty: qty, unit: material.unit,
        unitCost: material.cost, vatRate: rate }] });
    await ctx.move("goods_receiving", receipt.id, "posted", date, branch, [{ key: material.key, qty }]);
    const snapshot = ctx.engine.receiptAccountingSnapshot(receipt);
    const receiptLines = await ctx.engine.buildGrniReceiptLines(ctx.client, snapshot);
    await ctx.post("goods_receiving", receipt.id, "posted", date, branch, receiptLines.lines, snapshot);
    const invoice = await ctx.insert("purchase_entries", { no: `DEMO-SI-${date}-${i}`, vendor: vendor.name, date,
      invoice_no: `DEMO-SUPPLIER-${date}-${i}`, item: material.name, category: material.category,
      quantity: qty, unit_price: material.cost, vat: rate, total, status: "Received",
      account_id: map.inventoryAsset, grni_flow: true, goods_receipt_id: receipt.id,
      matched_receipt_value: net, branch: branch.name });
    const payload = { accountingFlow: "grni_v1", goodsReceiptId: receipt.id, matchedReceiptValue: net,
      quantity: qty, unitPrice: material.cost, total, branch: branch.name, vendor: vendor.name };
    const matched = await ctx.engine.buildMatchedInvoiceLines(ctx.client, payload);
    await ctx.post("purchase_entry", invoice.id, "received", date, branch, matched.lines, payload);
    // Recent invoices intentionally retain 25% due to demonstrate current/30/60-day ageing.
    const recent = date >= "2026-08-01";
    ctx.schedule(`${date.slice(0, 7)}-10`, async paymentDate => {
      const amount = money(total * (recent ? .75 : 1));
      const id = `DEMO-VP-${date}-${i}`;
      await ctx.insert("vendor_payments", { id, no: id, date: paymentDate, vendor_id: vendor.id,
        vendor_name: vendor.name, po_ref: po.no, purchase_invoice_id: invoice.id,
        amount, method: "Bank Transfer", bank: ctx.bank[branch.id].id, reference: id,
        status: "Completed", currency: "BHD", notes: "DEMO allocated supplier payment" });
      await ctx.post("vendor_payment", id, "completed", paymentDate, branch, [
        { accountId: map.accountsPayable, debit: amount, credit: 0 },
        { accountId: map.bankLedger, debit: 0, credit: amount },
      ], { purchaseInvoiceId: invoice.id, payableAccountId: map.accountsPayable,
        vendorName: vendor.name, amount, method: "Bank Transfer", bank: ctx.bank[branch.id].id });
      if (!recent) await ctx.client.query("UPDATE purchase_entries SET status='Paid' WHERE id=$1", [invoice.id]);
    });
    await ctx.client.query("UPDATE vendors SET total_orders=total_orders+1,total_spend=total_spend+$1 WHERE id=$2", [total, vendor.id]);
  }
  await produce(ctx, date, branch, "base", 400, { rice: 1, oil: .1, spice: .025 });
  await produce(ctx, date, branch, "pack", 1000, { chicken: .2, base: .3, spice: .005 });
  for (const dest of ctx.restaurants) {
    const requested = { rice: 1100, chicken: 900, oil: 200, spice: 80, pack: 100 };
    const reqId = `DEMO-SR-${date}-${dest.id}`;
    const request = await ctx.insert("purchase_requests", { id: reqId, no: reqId, date,
      requested_by: `DEMO Storekeeper ${dest.name}`, branch: dest.name, category: "Store Replenishment",
      status: "Approved", priority: monthIndex % 3 === 0 ? "High" : "Normal",
      notes: "DEMO store request fulfilled by the linked warehouse transfer; existing request model reused.",
      lines: Object.entries(requested).map(([key, qty]) => {
        const material = materials.find(m => m.key === key);
        return { item: material.name, qty, unit: material.unit, estimatedCost: qty * material.cost };
      }) });
    await ctx.approve("purchase_request", request, dest, date, 0, "/procurement/purchase-requests");
    const lines = await ctx.engine.prepareStockTransferDraftLines(ctx.client, branch.name, dest.name,
      Object.entries(requested).map(([key, qty]) => ({ itemId: itemId(branch, key), qty })));
    const transfer = await ctx.insert("stock_transfers", { no: `DEMO-ST-${date}-${dest.id}`, date,
      from_location: branch.name, to_location: dest.name, status: "Draft",
      notes: `DEMO fulfilment of store request ${reqId}`, lines });
    const dispatched = await ctx.engine.postStockTransferDispatch(ctx.client, transfer, actor);
    assert(dispatched.posted, dispatched.reason);
    transfer.lines = dispatched.lines;
    const received = await ctx.engine.postStockTransferReceipt(ctx.client, transfer, actor);
    assert(received.posted, received.reason);
    await ctx.client.query("UPDATE stock_transfers SET status='Received',lines=$1 WHERE id=$2",
      [JSON.stringify(transfer.lines), transfer.id]);
    await ctx.client.query("UPDATE inventory_transactions SET created_at=$1::date+interval '10 hours',updated_at=$1::date+interval '10 hours' WHERE source_type='stock_transfer' AND source_id=$2",
      [date, String(transfer.id)]);
    ctx.schedule(`${date.slice(0, 7)}-26`, async d => {
      const destMap = ctx.maps[dest.id], sourceMap = ctx.maps[branch.id], amount = dispatched.amount;
      await ctx.post("stock_transfer", transfer.id, "settled_receiver", d, dest, [
        { accountId: destMap.interbranchPayable, debit: amount, credit: 0 },
        { accountId: destMap.bankLedger, debit: 0, credit: amount },
      ], { transferNo: transfer.no, amount, counterparty: branch.name });
      await ctx.post("stock_transfer", transfer.id, "settled_sender", d, branch, [
        { accountId: sourceMap.bankLedger, debit: amount, credit: 0 },
        { accountId: sourceMap.interbranchReceivable, debit: 0, credit: amount },
      ], { transferNo: transfer.no, amount, counterparty: dest.name });
    });
    await produce(ctx, date, dest, "base", 400, { rice: 1, oil: .1, spice: .025 });
    ctx.schedule(`${date.slice(0, 7)}-18`, async d => {
      const map = ctx.maps[dest.id];
      const waste = await ctx.insert("wastage", { no: `DEMO-WASTE-${d}-${dest.id}`, date: d,
        branch: dest.name, item: materials[1].name, qty: 2, unit: "kg", unit_cost: 2,
        reason: "DEMO temperature-control spoilage", approved_by: actor.name });
      await ctx.move("wastage", waste.id, "recorded", d, dest, [{ key: "chicken", qty: -2 }]);
      await ctx.post("wastage", waste.id, "recorded", d, dest, [
        { accountId: map.inventoryAdjustmentLoss, debit: 4, credit: 0 },
        { accountId: map.inventoryAsset, debit: 0, credit: 4 },
      ], { quantity: 2, unitCost: 2, totalValue: 4, valuationVerified: true });
      const stock = Number((await ctx.client.query("SELECT current_stock FROM inventory_items WHERE id=$1", [itemId(dest, "rice")])).rows[0].current_stock);
      const adjust = await ctx.insert("stock_adjustments", { no: `DEMO-COUNT-${d}-${dest.id}`, date: d,
        branch: dest.name, type: "Decrease", status: "Posted", reason: "DEMO physical count shortage of one kg",
        lines: [{ itemId: itemId(dest, "rice"), item: materials[0].name, unit: "kg",
          systemQty: stock, actualQty: stock - 1, unitCost: 1, value: -1 }] });
      await ctx.approve("stock_adjustment", adjust, dest, d, 1, "/warehouse/stock-adjustments");
      await ctx.move("stock_adjustment", adjust.id, "posted", d, dest, [{ key: "rice", qty: -1 }]);
      await ctx.post("stock_adjustment", adjust.id, "posted", d, dest, [
        { accountId: map.inventoryAdjustmentLoss, debit: 1, credit: 0 },
        { accountId: map.inventoryAsset, debit: 0, credit: 1 },
      ], { valuationVerified: true, lines: adjust.lines });
    });
  }
}
