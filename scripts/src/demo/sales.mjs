import assert from "node:assert/strict";
import { dishes, itemId, materials, money, actor } from "./context.mjs";
const weekday = date => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${date}T12:00:00Z`).getUTCDay()];
export async function dailySales(ctx, date) {
  const day = Number(date.slice(-2));
  const month = Number(date.slice(5, 7));
  for (const [b, branch] of ctx.restaurants.entries()) {
    const map = ctx.maps[branch.id];
    let cashSales = 0, cardSales = 0, benefitSales = 0, totalSales = 0;
    for (let slot = 0; slot < 4; slot++) {
      const id = `DEMO-POS-${date}-${branch.id}-${slot}`;
      const seed = day * 7 + b * 11 + slot * 13 + month;
      const quantities = [9 + seed % 3, 5 + Math.floor(seed / 3) % 3, 3 + Math.floor(seed / 9) % 3];
      // One-portion weekend changes provide variation without manufacturing report totals.
      if (["Fri", "Sat"].includes(weekday(date))) quantities[0]++;
      if (month === 7 || month === 8) quantities[0]--;
      const orderType = slot < 2 ? "Dine-in" : slot === 2 ? "Takeaway" : "Delivery";
      const tax = ctx.engine.calculatePosTax(ctx.tax, { orderType, discountPercent: 0,
        items: dishes.map((d, i) => ({ itemId: `DEMO-MENU-${d.key}`, name: d.name,
          category: "Food", quantity: quantities[i], unitPrice: d.price })) });
      tax.amount = tax.total;
      const method = ctx.methods[(slot + b + day) % ctx.methods.length];
      const payment = { paymentMethodId: method.id, methodType: method.type, methodName: method.name,
        amount: tax.amount, tenderedAmount: tax.amount, changeAmount: 0, reference: id };
      const payload = { ...tax, branch: branch.name, payments: [payment] };
      await ctx.insert("orders", { id, order_no: id, date, day_of_week: weekday(date), location: branch.name,
        table_no: slot < 2 ? String(slot + 1) : orderType, amount: tax.amount, status: "Served",
        created_at: `${date}T${String(12 + slot * 2).padStart(2, "0")}:00:00Z` });
      for (const [i, item] of tax.items.entries()) await ctx.insert("order_items", {
        id: `${id}-LINE-${i}`, order_id: id, item_name: item.name, quantity: item.quantity, unit_price: item.unitPrice,
      });
      await ctx.insert("order_payments", { id: `${id}-PAY`, order_id: id, payment_method_id: method.id,
        method_type: method.type, method_name: method.name, amount: tax.amount, tendered_amount: tax.amount,
        change_amount: 0, reference: id, created_at: `${date}T20:00:00Z` });
      const proposal = await ctx.engine.buildPosOrderLines(ctx.client, payload);
      await ctx.post("pos_order", id, "served", date, branch, proposal.lines, payload);
      const cost = await ctx.engine.postPosConsumption(ctx.client, { id, branch: branch.name, date,
        items: tax.items, createdBy: actor.name });
      assert.equal(cost.status, "Posted", cost.reason);
      await ctx.client.query(`UPDATE inventory_transactions SET created_at=$1::date+interval '18 hours',updated_at=$1::date+interval '18 hours'
        WHERE source_type='pos_order' AND source_id=$2`, [date, id]);
      for (const item of tax.items) {
        const dish = dishes.find(d => d.name === item.name);
        const cost = money(Object.entries(dish.ingredients).reduce((n, [k, q]) => n + q * materials.find(m => m.key === k).cost, 0));
        const key = `${branch.id}-${dish.key}-${slot < 2 ? "dine" : slot === 2 ? "take" : "delivery"}`;
        const existing = ctx.productMix.get(key);
        if (existing) existing.qty_sold += item.quantity;
        else ctx.productMix.set(key, { id: `DEMO-MIX-${key}`, name: dish.name, category: "Food", branch: branch.name,
          qty_sold: item.quantity, selling_price: dish.price, recipe_cost: cost,
          shift: "DEMO Day Shift", channel: orderType, platform: slot === 3 ? "DEMO Direct Delivery" : null });
      }
      if (slot === 3 && day % 7 === 0) await ctx.insert("delivery_orders", {
        id: `DEMO-DO-${id}`, platform: "DEMO Direct Delivery", order_number: id,
        customer_name: "DEMO delivery customer", customer_address: "DEMO Bahrain address", items: tax.items,
        subtotal: tax.subtotal, delivery_fee: 0, total: tax.amount, status: "Delivered", branch: branch.name,
        notes: `DEMO fulfilment of POS ${id}; not a second sale.`, created_at: `${date}T18:00:00Z`,
      });
      if (day === 16 && slot === 0) {
        // Cooked food is credited and refunded, never returned to ingredient stock.
        const returnId = `DEMO-SR-POS-${date}-${branch.id}`;
        await ctx.insert("sales_returns", { id: returnId, no: returnId, date, invoice_ref: id,
          customer: "DEMO Walk-in Customer", branch: branch.name, reason: "DEMO cooked meal quality return",
          status: "Refunded", notes: "DEMO full original receipt credit. Cooked ingredients are not restocked.",
          credited_amount: tax.amount, refundable_amount: tax.amount, credit_account_id: map.accountsReceivable });
        await ctx.insert("sales_return_lines", { return_id: returnId, item: `DEMO full POS receipt ${id}`,
          qty: 1, unit_price: tax.amount });
        const debitReversal = proposal.lines.filter(l => Number(l.credit) > 0)
          .map(l => ({ accountId: l.accountId, debit: Number(l.credit), credit: 0 }));
        await ctx.post("sales_return", returnId, "approved", date, branch, [
          ...debitReversal, { accountId: map.accountsReceivable, debit: 0, credit: tax.amount },
        ], { invoiceId: id, invoiceRef: id, sourceDocumentType: "pos_order", amount: tax.amount,
          stockEffect: "none", manualReviewOnly: true });
        const refundId = `${returnId}-REFUND`;
        const refund = await ctx.post("sales_return_refund", refundId, "paid", date, branch, [
          { accountId: map.accountsReceivable, debit: tax.amount, credit: 0 },
          { accountId: map.paymentMethodAccounts[method.id], debit: 0, credit: tax.amount },
        ], { returnId, paymentMethodId: method.id, reference: refundId, amount: tax.amount });
        await ctx.insert("sales_return_refunds", { id: refundId, return_id: returnId, amount: tax.amount,
          payment_method_id: method.id, reference: refundId, date, journal_id: refund.journal_id, created_by: actor.name });
      }
      totalSales = money(totalSales + tax.amount);
      if (method.type === "cash") cashSales = money(cashSales + tax.amount);
      else if (method.type === "benefit") benefitSales = money(benefitSales + tax.amount);
      else cardSales = money(cardSales + tax.amount);
    }
    await ctx.insert("cash_closings", { id: `DEMO-CLOSE-${date}-${branch.id}`, no: `DEMO-CLOSE-${date}-${branch.id}`,
      date, cashier: `DEMO Cashier ${branch.name}`, branch: branch.name, shift: "DEMO Day Shift",
      cash_sales: cashSales, card_sales: cardSales, benefit_pay_sales: benefitSales, total_sales: totalSales,
      expected_cash: cashSales, closing_cash: cashSales, difference: 0, status: "Balanced",
      notes: "DEMO tender totals before separately documented customer refunds; zero cash variance.",
      payment_totals_snapshot: { cash: cashSales, cardAndOnline: cardSales, benefit: benefitSales },
      declared_payment_totals: [] });
  }
}
export async function invoiceMonth(ctx, date) {
  for (const branch of ctx.restaurants) {
    const map = ctx.maps[branch.id], id = `DEMO-INV-${date}-${branch.id}`;
    const net = 500, rate = ctx.tax.vat.vatRegistered ? ctx.tax.vat.vatRate : 0;
    const vat = money(net * rate / 100), total = money(net + vat), cost = 81;
    const invoice = await ctx.insert("back_office_invoices", { id, no: id, date,
      due_date: `${date.slice(0, 7)}-28`, customer_id: `DEMO-CUSTOMER-${branch.id}`,
      customer_name: `DEMO Catering Client ${branch.name}`, branch: branch.name, status: "Issued",
      notes: "DEMO corporate catering: 100 packaged meals; dispatch recognizes cost separately.",
      subtotal: net, vat, total, amount_due: total });
    const line = await ctx.insert("invoice_lines", { invoice_id: invoice.id, description: materials[5].name,
      qty: 100, unit: "pcs", unit_price: 5, total: net, inventory_item_id: itemId(branch, "pack") });
    await ctx.post("invoice", id, "issued", date, branch, [
      { accountId: map.accountsReceivable, debit: total, credit: 0 },
      { accountId: map.salesRevenue, debit: 0, credit: net },
      ...(vat > 0 ? [{ accountId: map.vatControl, debit: 0, credit: vat }] : []),
    ], { subtotal: net, vat, total, invoiceId: id, sourceType: "back_office" });
    const dispatchId = `DEMO-DISPATCH-${id}`;
    await ctx.insert("invoice_dispatches", { id: dispatchId, idempotency_key: dispatchId, invoice_id: id,
      branch: branch.name, date, total_cost: cost, status: "Posted", created_by: actor.name });
    await ctx.insert("invoice_dispatch_lines", { id: `${dispatchId}-LINE`, dispatch_id: dispatchId,
      invoice_line_id: line.id, inventory_item_id: itemId(branch, "pack"),
      quantity: 100, unit: "pcs", unit_cost: .81, total_cost: cost });
    await ctx.move("invoice_dispatch", dispatchId, "dispatched", date, branch, [{ key: "pack", qty: -100 }]);
    await ctx.post("invoice_dispatch", dispatchId, "dispatched", date, branch, [
      { accountId: map.costOfSales, debit: cost, credit: 0 },
      { accountId: map.inventoryAsset, debit: 0, credit: cost },
    ], { invoiceId: id, dispatchId, totalCost: cost, valuationVerified: true,
      items: [{ invoiceLineId: line.id, inventoryItemId: itemId(branch, "pack"), itemName: materials[5].name,
        quantity: 100, unit: "pcs", unitCost: .81, totalCost: cost }] });
    ctx.schedule(`${date.slice(0, 7)}-15`, async d => {
      const recent = date >= "2026-08-01", amount = money(total * (recent ? .75 : 1));
      const receiptId = `${id}-RECEIPT`;
      const payload = { sourceType: "back_office", invoiceId: id, paymentMethodId: "pm-2",
        amount, branch: branch.name, reference: receiptId };
      const proposal = await ctx.engine.buildInvoiceReceiptLines(ctx.client, payload);
      await ctx.post("invoice_receipt", receiptId, "received", d, branch, proposal.lines, payload);
      await ctx.client.query("UPDATE back_office_invoices SET amount_due=$1,status=$2 WHERE id=$3",
        [money(total - amount), recent ? "Partially Paid" : "Paid", id]);
      await ctx.client.query("UPDATE customers SET total_orders=total_orders+1,total_spend=total_spend+$1 WHERE id=$2",
        [total, `DEMO-CUSTOMER-${branch.id}`]);
    });
  }
}
