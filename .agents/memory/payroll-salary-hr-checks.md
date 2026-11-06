---
name: Payroll salary and HR checks
description: The approved monthly salary rule and the role of attendance and approved timesheets in payroll.
---

Monthly payroll uses the employee master’s basic salary as a fixed amount. Attendance and approved timesheets are review checks only. Do not infer deductions or overtime from these records, or add attendance hours and timesheet hours together.

**Why:** The user explicitly selected fixed monthly salary with attendance and approved timesheets used as checks.

Salary-detail components stored on the employee master are reference data only unless a separate payroll policy is approved. Current payroll continues to use Basic Salary and must not automatically apply the stored allowances, deductions, percentages, or internal cost.

**Why:** The user approved adding employee-master salary fields while keeping the existing payroll calculations unchanged.

**How to apply:** Do not map new salary-detail components into payroll generation or journal posting without explicit policy approval.

New shifts must have an explicit work date and outlet. Keep legacy undated shifts as templates until a manager assigns a date; never infer dates for historical rows. Reject overlapping shifts for the same employee. Approved leave excuses a scheduled day during payroll attendance review, but must not create a synthetic attendance record or change fixed salary. Attendance recorded as present/late during approved leave is a review conflict.

**Why:** The user selected fixed monthly salary and finance-after-approval posting. Keeping leave separate from attendance preserves the audit trail, and explicit dates prevent old roster templates from being mistaken for current schedules.

**How to apply:** Surface period-specific shift, approved-leave, attendance, and timesheet exceptions before payroll approval. Keep the master basic-salary amount unchanged. Do not mark payroll approved until its mapped branch expense/payable journal posts; missing mappings must be corrected before retrying. Require an explicit policy before implementing any pay adjustment.

Payroll accounting uses branch-specific Payroll Expense and Payroll Payable accounts. Keep payroll payable separate from shared Accounts Payable; do not fall back to supplier/AP mappings. Approval debits payroll expense and credits payroll payable, and payment clears that payroll payable.

**Why:** The user chose dedicated payroll payables so payroll activity cannot alter supplier, invoice, or GRNI balances.

**How to apply:** Configure both accounts for each approved outlet. Existing Draft payroll stays unchanged; only a separately reviewed and explicitly approved payroll may affect Net Profit.
