import assert from "node:assert/strict";
import { connect, identifier } from "./database.mjs";

const branches = ["Hoora", "Muharraq", "Juffair", "Isa Town", "Zallaq", "Riffa", "Nuwaidrat", "Budaiya"];
const staff = [
  { full_name: "DEMO Noor Hassan", branch: "Hoora", department: "Store Operations", job_title: "Store Manager", nationality: "Bahraini", basic_salary: 950, status: "Active" },
  { full_name: "DEMO Ravi Nair", branch: "Hoora", department: "Store Operations", job_title: "Chef", nationality: "Indian", basic_salary: 520, status: "Active" },
  { full_name: "DEMO Dina Rahman", branch: "Hoora", department: "Warehouse", job_title: "Stock Controller", nationality: "Bangladeshi", basic_salary: 370, status: "Active" },
  { full_name: "DEMO Aisha Khalid", branch: "Muharraq", department: "Store Operations", job_title: "Shift Supervisor", nationality: "Bahraini", basic_salary: 780, status: "Active" },
  { full_name: "DEMO Farhan Ali", branch: "Muharraq", department: "Store Operations", job_title: "Cook", nationality: "Pakistani", basic_salary: 500, status: "Active" },
  { full_name: "DEMO Maria Santos", branch: "Muharraq", department: "Warehouse", job_title: "Stock Associate", nationality: "Filipino", basic_salary: 380, status: "Active" },
  { full_name: "DEMO Priya Das", branch: "Juffair", department: "Store Operations", job_title: "Head Chef", nationality: "Indian", basic_salary: 650, status: "Active" },
  { full_name: "DEMO Joseph Reyes", branch: "Juffair", department: "Store Operations", job_title: "Server", nationality: "Filipino", basic_salary: 350, status: "Active" },
  { full_name: "DEMO Layla Jaffar", branch: "Juffair", department: "Office", job_title: "HR Coordinator", nationality: "Bahraini", basic_salary: 700, status: "On Leave" },
  { full_name: "DEMO Dana Yusuf", branch: "Isa Town", department: "Store Operations", job_title: "Store Supervisor", nationality: "Bahraini", basic_salary: 760, status: "Active" },
  { full_name: "DEMO Kamal Gurung", branch: "Isa Town", department: "Store Operations", job_title: "Cook", nationality: "Nepalese", basic_salary: 450, status: "Active" },
  { full_name: "DEMO Anil Kumar", branch: "Isa Town", department: "Warehouse", job_title: "Inventory Clerk", nationality: "Indian", basic_salary: 390, status: "Active" },
  { full_name: "DEMO Nimal Perera", branch: "Zallaq", department: "Store Operations", job_title: "Server", nationality: "Sri Lankan", basic_salary: 340, status: "Active" },
  { full_name: "DEMO Salman Akhtar", branch: "Zallaq", department: "Store Operations", job_title: "Kitchen Assistant", nationality: "Pakistani", basic_salary: 400, status: "Active" },
  { full_name: "DEMO Omar Farooq", branch: "Riffa", department: "Store Operations", job_title: "Store Manager", nationality: "Bahraini", basic_salary: 900, status: "Active" },
  { full_name: "DEMO Imran Chowdhury", branch: "Riffa", department: "Warehouse", job_title: "Warehouse Associate", nationality: "Bangladeshi", basic_salary: 390, status: "Active" },
  { full_name: "DEMO Shalini Perera", branch: "Nuwaidrat", department: "Store Operations", job_title: "Chef", nationality: "Sri Lankan", basic_salary: 430, status: "Active" },
  { full_name: "DEMO Evelyn Dizon", branch: "Nuwaidrat", department: "Office", job_title: "Office Coordinator", nationality: "Filipino", basic_salary: 600, status: "Active" },
  { full_name: "DEMO Tariq Aziz", branch: "Budaiya", department: "Store Operations", job_title: "Store Supervisor", nationality: "Bahraini", basic_salary: 740, status: "Active" },
  { full_name: "DEMO Rehan Qureshi", branch: "Budaiya", department: "Office", job_title: "Office Administrator", nationality: "Pakistani", basic_salary: 550, status: "Inactive" },
].map((row, index) => ({
  ...row,
  id: `DEMO-WF-EMP-${String(index + 1).padStart(3, "0")}`,
  emp_id: `DEMO-WF-EMP-${String(index + 1).padStart(3, "0")}`,
  cpr_number: "DEMO-NOT-A-REAL-CPR",
  passport_number: null,
  visa_number: null,
  manager: "DEMO Sample Manager",
  date_of_joining: "2025-01-15",
  employment_type: "Full-time",
  phone: "DEMO-NOT-A-REAL-PHONE",
  email: `demo-wf-${String(index + 1).padStart(3, "0")}@example.invalid`,
}));

function bahrainDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bahrain",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  return `${parts.find(part => part.type === "year")?.value}-${parts.find(part => part.type === "month")?.value}-${parts.find(part => part.type === "day")?.value}`;
}

function shiftDate(date, days) {
  const result = new Date(`${date}T12:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function inclusiveDays(from, to) {
  return Math.floor((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

async function insert(client, table, row) {
  const entries = Object.entries(row);
  const sql = `INSERT INTO ${identifier(table)} (${entries.map(([key]) => identifier(key)).join(",")})
    VALUES (${entries.map((_, index) => `$${index + 1}`).join(",")}) ON CONFLICT DO NOTHING`;
  return client.query(sql, entries.map(([, value]) => value));
}

assert(process.argv.includes("--development-only"), "Use the explicit --development-only flag.");
assert.deepEqual([...new Set(staff.map(row => row.branch))].sort(), [...branches].sort(), "Sample employees must use only the eight confirmed restaurant branches.");
assert.equal(staff.length, 20);

const { client } = await connect();
try {
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout='5s'");

  const today = bahrainDate();
  const yesterday = shiftDate(today, -1);
  const weekAgo = shiftDate(today, -7);
  const leaveStart = shiftDate(today, -1);
  const leaveEnd = shiftDate(today, 3);
  const nextMonthStart = shiftDate(today, 10);
  const nextMonthEnd = shiftDate(today, 11);
  const payrollMonths = [-2, -1, 0].map(offset => {
    const first = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
    first.setUTCMonth(first.getUTCMonth() + offset);
    return first.toISOString().slice(0, 7);
  });
  const quarter = `Q${Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1} ${today.slice(0, 4)}`;

  for (const employee of staff) await insert(client, "employees", employee);

  const activeStaff = staff.filter(employee => employee.status === "Active");
  const attendanceByEmployeeAndDate = new Map();
  const workDates = [];
  for (let offset = 89; offset >= 0; offset -= 1) {
    const date = shiftDate(today, -offset);
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (weekday === 5 || weekday === 6) continue;
    workDates.push({ date, offset, weekday });
  }
  for (const { date, offset } of workDates) {
    for (const [index, employee] of activeStaff.entries()) {
      const pattern = (index * 3 + offset) % 29;
      const status = pattern === 0 ? "Absent" : pattern % 8 === 0 ? "Late" : "Present";
      const row = {
        id: `DEMO-WF-ATT-${date}-${employee.id}`,
        employee_id: employee.id,
        employee: employee.full_name,
        department: employee.department,
        branch: employee.branch,
        date,
        check_in: status === "Absent" ? null : status === "Late" ? "08:30" : "08:00",
        check_out: status === "Absent" ? null : "16:00",
        total_hours: status === "Absent" ? 0 : status === "Late" ? 7.5 : 8,
        status,
        notes: "DEMO sample attendance; does not change fixed monthly salary.",
      };
      attendanceByEmployeeAndDate.set(`${employee.id}:${date}`, row);
      await insert(client, "hr_attendance", row);
    }
  }

  for (const employee of activeStaff) {
    const employeeBranchStaff = activeStaff.filter(candidate => candidate.branch === employee.branch);
    if (employee !== employeeBranchStaff[0]) continue;
    const assigned = employeeBranchStaff.map(candidate => ({
      id: candidate.id,
      name: candidate.full_name,
      role: candidate.job_title,
    }));
    await insert(client, "shifts", {
      id: `DEMO-WF-SHIFT-${employee.branch.replaceAll(" ", "-").toUpperCase()}-${today}`,
      name: `DEMO Day Shift — ${employee.branch}`,
      start_time: "08:00",
      end_time: "16:00",
      assigned_employees: { __hrBranch: employee.branch, __hrDate: today, employees: assigned },
    });
  }

  const weeklyShiftDates = workDates.filter(({ date, weekday }) => weekday === 1 && date !== today);
  for (const { date } of weeklyShiftDates) {
    for (const branch of branches) {
      const assigned = activeStaff.filter(employee => employee.branch === branch).map(employee => ({
        id: employee.id,
        name: employee.full_name,
        role: employee.job_title,
      }));
      await insert(client, "shifts", {
        id: `DEMO-WF-SHIFT-${date}-${branch.replaceAll(" ", "-").toUpperCase()}`,
        name: `DEMO Weekly Shift — ${branch}`,
        start_time: "08:00",
        end_time: "16:00",
        assigned_employees: { __hrBranch: branch, __hrDate: date, employees: assigned },
      });
    }
  }

  const leaveEmployee = staff[8];
  const leaves = [
    { employee: leaveEmployee, start_date: leaveStart, end_date: leaveEnd, leave_type: "Annual Leave", reason: "DEMO sample approved vacation", status: "Approved", approved_by: "DEMO HR Reviewer" },
    { employee: staff[1], start_date: nextMonthStart, end_date: nextMonthEnd, leave_type: "Annual Leave", reason: "DEMO sample request awaiting review", status: "Pending", approved_by: "" },
    { employee: staff[4], start_date: shiftDate(weekAgo, 1), end_date: shiftDate(weekAgo, 2), leave_type: "Sick Leave", reason: "DEMO historical approved leave", status: "Approved", approved_by: "DEMO HR Reviewer" },
    { employee: staff[12], start_date: shiftDate(today, 5), end_date: shiftDate(today, 5), leave_type: "Personal Leave", reason: "DEMO sample declined request", status: "Rejected", approved_by: "DEMO HR Reviewer" },
  ];
  for (const [index, leave] of leaves.entries()) {
    await insert(client, "hr_leaves", {
      id: `DEMO-WF-LEAVE-${String(index + 1).padStart(3, "0")}`,
      employee: leave.employee.full_name,
      employee_id: leave.employee.id,
      department: leave.employee.department,
      branch: leave.employee.branch,
      leave_type: leave.leave_type,
      start_date: leave.start_date,
      end_date: leave.end_date,
      days: inclusiveDays(leave.start_date, leave.end_date),
      reason: leave.reason,
      status: leave.status,
      approved_by: leave.approved_by,
      notes: "DEMO sample record; not a real leave request.",
    });
  }

  const timesheetIds = new Set();
  const addTimesheet = async (employee, date, index, weekIndex = 0) => {
    const attendance = attendanceByEmployeeAndDate.get(`${employee.id}:${date}`);
    if (!attendance || attendance.status === "Absent") return;
    const id = `DEMO-WF-TS-${date}-${employee.id}`;
    timesheetIds.add(id);
    await insert(client, "timesheets", {
      id,
      employee: employee.full_name,
      role: employee.job_title,
      department: employee.department,
      date,
      project: `DEMO ${employee.branch} shift`,
      description: "DEMO hours for workflow review; no automatic payroll adjustment.",
      start_time: attendance.check_in,
      end_time: attendance.check_out,
      total_hours: attendance.total_hours,
      status: (index + weekIndex) % 10 === 0 ? "Draft" : (index + weekIndex) % 5 === 0 ? "Submitted" : "Approved",
    });
  };
  for (const [index, employee] of activeStaff.entries()) await addTimesheet(employee, yesterday, index);
  const weeklyTimesheetDates = workDates.filter(({ weekday }) => weekday === 1);
  for (const [weekIndex, { date }] of weeklyTimesheetDates.entries()) {
    for (const [index, employee] of activeStaff.entries()) await addTimesheet(employee, date, index, weekIndex);
  }

  for (const [index, employee] of staff.entries()) {
    const rating = 3 + ((index * 7) % 3);
    await insert(client, "hr_performance", {
      id: `DEMO-WF-PERF-${employee.id}-${quarter.replace(" ", "-")}`,
      employee: employee.full_name,
      employee_id: employee.id,
      department: employee.department,
      branch: employee.branch,
      period: quarter,
      reviewer: "DEMO HR Reviewer",
      punctuality: Math.min(5, rating + (index % 2)),
      quality: rating,
      teamwork: Math.min(5, rating + (index % 3 === 0 ? 1 : 0)),
      customer_service: rating,
      productivity: Math.min(5, rating + (index % 4 === 0 ? 1 : 0)),
      overall_rating: rating,
      kpi_score: Math.round(rating * 20),
      strengths: "DEMO sample review: teamwork and service consistency.",
      areas_to_improve: "DEMO sample review: continue role-specific training.",
      goals: "DEMO sample goal: complete next-quarter training plan.",
      status: index % 6 === 0 ? "Draft" : index % 5 === 0 ? "Submitted" : "Reviewed",
    });
  }

  for (const month of payrollMonths) {
    for (const employee of staff.filter(row => row.status !== "Inactive")) {
      const id = `DEMO-WF-PAYROLL-${month}-${employee.id}`;
      await insert(client, "payroll_entries", {
        id,
        employee_id: employee.id,
        name: employee.full_name,
        department: employee.department,
        branch: employee.branch,
        period: month,
        basic_salary: employee.basic_salary,
        allowances: 0,
        overtime: 0,
        deductions: 0,
        social_insurance: 0,
        status: "Draft",
      });
    }
  }

  const counts = {};
  for (const [table, prefix] of [
    ["employees", "DEMO-WF-EMP-%"],
    ["hr_attendance", "DEMO-WF-ATT-%"],
    ["timesheets", "DEMO-WF-TS-%"],
    ["shifts", "DEMO-WF-SHIFT-%"],
    ["hr_leaves", "DEMO-WF-LEAVE-%"],
    ["hr_performance", "DEMO-WF-PERF-%"],
    ["payroll_entries", "DEMO-WF-PAYROLL-%"],
  ]) {
    const { rows: [row] } = await client.query(
      `SELECT COUNT(*)::int AS count FROM ${identifier(table)} WHERE id LIKE $1`,
      [prefix],
    );
    counts[table] = row.count;
  }
  assert.equal(counts.employees, 20, "Expected exactly 20 synthetic employees.");
  assert(counts.hr_attendance >= workDates.length * activeStaff.length, "Expected three months of attendance for active employees.");
  assert(counts.timesheets >= timesheetIds.size, "Expected recent and weekly timesheet samples.");
  assert(counts.shifts >= branches.length + weeklyShiftDates.length * branches.length, "Expected current and weekly branch shift assignments.");
  assert.equal(counts.hr_leaves, 4);
  assert.equal(counts.hr_performance, 20);
  assert(counts.payroll_entries >= 19 * payrollMonths.length, "Expected three months of draft payroll rows for active and on-leave employees.");
  const { rows: [finance] } = await client.query(
    `SELECT COUNT(*)::int AS count FROM finance_posting_events WHERE source_type='payroll' AND source_id LIKE 'DEMO-WF-PAYROLL-%'`,
  );
  assert.equal(finance.count, 0, "Sample payroll must not post to Finance.");

  await client.query("COMMIT");
  console.log(JSON.stringify({ status: "seeded development HR demo records", counts, payrollFinancePostings: 0 }, null, 2));
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
