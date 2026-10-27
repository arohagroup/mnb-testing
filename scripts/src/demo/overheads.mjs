import { money, actor } from "./context.mjs";
export async function overheadMonth(ctx, monthStart) {
  const month = monthStart.slice(0, 7);
  ctx.schedule(`${month}-20`, async date => {
    for (const branch of ctx.branches) {
      const map = ctx.maps[branch.id];
      const categories = branch.type === "Restaurant" ? [["Rent", 1600], ["Utilities", 500]]
        : branch.type === "Warehouse" ? [["Rent", 1200], ["Maintenance", 800]]
        : [["Rent", 2500], ["Maintenance", 500]];
      for (const [category, net] of categories) {
        const id = `DEMO-EXP-${month}-${branch.id}-${category}`;
        const rate = ctx.tax.vat.vatRegistered ? ctx.tax.vat.vatRate : 0;
        const vat = money(net * rate / 100), total = money(net + vat);
        const expense = await ctx.insert("expenses", { id, no: id, date, branch: branch.name,
          category, description: `DEMO ${category} for ${month}; net BHD ${net}, VAT BHD ${vat}`,
          amount: total, method: "Bank Transfer", supplier: `DEMO ${category} Provider`,
          reference: id, approval_status: "Approved" });
        await ctx.approve("expense", expense, branch, date, total, "/finance/expenses");
        await ctx.post("expense", id, "approved", date, branch, [
          { accountId: map.expenseCategoryAccounts[category], debit: net, credit: 0 },
          ...(vat ? [{ accountId: map.vatInputControl, debit: vat, credit: 0 }] : []),
          { accountId: map.accountsPayable, debit: 0, credit: total },
        ], { category, amount: total, net, vat, vatRate: rate, demoTaxInvoice: id, manualReviewOnly: true });
        await ctx.post("expense", id, "paid", date, branch, [
          { accountId: map.accountsPayable, debit: total, credit: 0 },
          { accountId: map.bankLedger, debit: 0, credit: total },
        ], { amount: total, bankAccountId: ctx.bank[branch.id].id, reference: `${id}-PAYMENT` });
      }
      const net = 20, vat = ctx.tax.vat.vatRegistered ? money(net * ctx.tax.vat.vatRate / 100) : 0;
      const id = `DEMO-PC-${month}-${branch.id}`;
      const row = await ctx.insert("petty_cash_vouchers", { id, no: id, date, category: "Maintenance",
        amount: net + vat, description: "DEMO small cleaning supplies", branch: branch.name, payee: "DEMO Supplies",
        status: "Posted", reference: id, petty_cash_account_id: map.pettyCash,
        narration: "DEMO approved petty cash expense", net_amount: net, vat_amount: vat });
      const detail = await ctx.insert("petty_cash_voucher_lines", { id: `${id}-LINE`, voucher_id: id, line_no: 1,
        date, expense_account_id: map.operatingExpense, description: "DEMO cleaning supplies", reference: id,
        outlet: branch.name, vat_code: vat ? "STANDARD" : "ZERO", vat_rate: vat ? ctx.tax.vat.vatRate : 0,
        amount: net, vat_amount: vat, total: net + vat });
      await ctx.approve("petty_cash_voucher", row, branch, date, net + vat, "/finance/petty-cash");
      await ctx.post("petty_cash", id, "paid", date, branch, [
        { accountId: map.operatingExpense, debit: net, credit: 0 },
        ...(vat ? [{ accountId: map.vatInputControl, debit: vat, credit: 0 }] : []),
        { accountId: map.pettyCash, debit: 0, credit: net + vat },
      ], { amount: net + vat, vatAmount: vat, pettyCashAccountId: map.pettyCash,
        pettyCashLines: [{ expenseAccountId: detail.expense_account_id, amount: net, vatAmount: vat }],
        approvalId: `DEMO-APR-petty_cash_voucher-${id}` });
    }
  });
  ctx.schedule(`${month}-25`, async date => {
    for (const branch of ctx.branches) {
      const map = ctx.maps[branch.id];
      const staff = (await ctx.client.query("SELECT * FROM employees WHERE branch=$1 ORDER BY id", [branch.name])).rows;
      for (const employee of staff) {
        const id = `DEMO-PAYROLL-${month}-${employee.id}`, amount = Number(employee.basic_salary);
        await ctx.insert("payroll_entries", { id, employee_id: employee.id, name: employee.full_name,
          department: employee.department, branch: branch.name, period: month,
          basic_salary: amount, allowances: 0, overtime: 0, deductions: 0, social_insurance: 0,
          status: "Paid", created_at: `${date}T09:00:00Z` });
        await ctx.post("payroll", id, "approved", date, branch, [
          { accountId: map.payrollExpense, debit: amount, credit: 0 },
          { accountId: map.accountsPayable, debit: 0, credit: amount },
        ], { basic_salary: amount, allowances: 0, overtime: 0, deductions: 0, social_insurance: 0,
          hr_review_confirmed: true, includeDemo: true, syntheticPayrollAdministratorOptIn: true,
          policy: "DEMO fixed master salary; no inferred adjustments. No social-insurance deductions in this fixture." });
        await ctx.post("payroll", id, "paid", date, branch, [
          { accountId: map.accountsPayable, debit: amount, credit: 0 },
          { accountId: map.bankLedger, debit: 0, credit: amount },
        ], { amount, bankAccountId: ctx.bank[branch.id].id, paymentReference: `${id}-BANK`, includeDemo: true });
      }
    }
  });
}
export async function attendance(ctx, date) {
  const employees = ctx.employees;
  if (["Fri"].includes(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${date}T12:00:00Z`).getUTCDay()])) return;
  for (const employee of employees) {
    await ctx.insert("hr_attendance", { id: `DEMO-ATT-${date}-${employee.id}`, employee_id: employee.id,
      employee: employee.full_name, department: employee.department, branch: employee.branch, date,
      check_in: "08:00", check_out: "16:00", total_hours: 8, status: "Present",
      notes: "DEMO scheduled attendance; no automatic payroll changes" });
    if (Number(date.slice(-2)) === 24) await ctx.insert("timesheets", {
      id: `DEMO-TS-${date}-${employee.id}`, employee: employee.full_name, role: employee.job_title,
      department: employee.department, date, project: `DEMO ${employee.branch}`,
      description: "DEMO monthly payroll review reference", start_time: "08:00", end_time: "16:00",
      total_hours: 8, status: "Approved",
    });
  }
}
