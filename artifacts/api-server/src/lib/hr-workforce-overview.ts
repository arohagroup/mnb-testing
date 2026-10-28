import { isSyntheticHrRecord } from "./hr-demo-records";

export interface WorkforceSourceRow {
  id: string | null;
  emp_id: string | null;
  branch: string | null;
  department: string | null;
  status: string | null;
  nationality: string | null;
  approved_leave_today: boolean | string | null;
}

type WorkforceState = "active" | "onVacation" | "inactive";
type WorkforceArea = "store" | "warehouse" | "office";

const HOTEL_BRANCH_ORDER = [
  "Hoora",
  "Muharraq",
  "Juffair",
  "Isa Town",
  "Zallaq",
  "Riffa",
  "Nuwaidrat",
  "Budaiya",
];

function areaFor(department: string | null): WorkforceArea {
  const value = (department ?? "").trim().toLowerCase();
  if (value.includes("warehouse") || value.includes("inventory")) return "warehouse";
  if (["office", "admin", "finance", "hr", "procurement", "management"].some(term => value.includes(term))) return "office";
  return "store";
}

function stateFor(row: WorkforceSourceRow): WorkforceState {
  const status = (row.status ?? "").trim().toLowerCase();
  if (["inactive", "terminated", "separated", "resigned"].some(term => status.includes(term))) return "inactive";
  if (status.includes("leave") || status.includes("vacation") || row.approved_leave_today === true || row.approved_leave_today === "true") {
    return "onVacation";
  }
  return "active";
}

function emptyCounts() {
  return { totalStaff: 0, storeStaff: 0, warehouseStaff: 0, officeStaff: 0, activeStaff: 0, onVacationStaff: 0, inactiveStaff: 0 };
}

export function buildWorkforceOverview(rows: WorkforceSourceRow[], asOf: string) {
  const branches = new Map<string, ReturnType<typeof emptyCounts>>();
  const nationalities = new Map<string, number>();
  let totalStaff = 0;
  let activeStaff = 0;
  let onVacationStaff = 0;
  let inactiveStaff = 0;
  let syntheticStaff = 0;
  let storeStaff = 0;
  let warehouseStaff = 0;
  let officeStaff = 0;

  for (const row of rows) {
    totalStaff += 1;
    if (isSyntheticHrRecord(row as unknown as Record<string, unknown>)) syntheticStaff += 1;

    const area = areaFor(row.department);
    if (area === "warehouse") warehouseStaff += 1;
    else if (area === "office") officeStaff += 1;
    else storeStaff += 1;

    const state = stateFor(row);
    if (state === "inactive") inactiveStaff += 1;
    else if (state === "onVacation") onVacationStaff += 1;
    else activeStaff += 1;

    const branch = (row.branch ?? "").trim() || "Unassigned";
    const branchCounts = branches.get(branch) ?? emptyCounts();
    branchCounts.totalStaff += 1;
    if (area === "store") branchCounts.storeStaff += 1;
    else if (area === "warehouse") branchCounts.warehouseStaff += 1;
    else branchCounts.officeStaff += 1;
    if (state === "active") branchCounts.activeStaff += 1;
    else if (state === "onVacation") branchCounts.onVacationStaff += 1;
    else branchCounts.inactiveStaff += 1;
    branches.set(branch, branchCounts);

    const nationality = (row.nationality ?? "").trim() || "Not specified";
    nationalities.set(nationality, (nationalities.get(nationality) ?? 0) + 1);
  }

  const branchOrder = new Map(HOTEL_BRANCH_ORDER.map((name, index) => [name.toLowerCase(), index]));
  return {
    asOf,
    totalStaff,
    activeStaff,
    onVacationStaff,
    inactiveStaff,
    syntheticStaff,
    storeStaff,
    warehouseStaff,
    officeStaff,
    branches: [...branches.entries()]
      .sort(([a], [b]) => {
        const ai = branchOrder.get(a.toLowerCase()) ?? HOTEL_BRANCH_ORDER.length;
        const bi = branchOrder.get(b.toLowerCase()) ?? HOTEL_BRANCH_ORDER.length;
        return ai - bi || a.localeCompare(b);
      })
      .map(([name, counts]) => ({ name, ...counts })),
    nationalities: [...nationalities.entries()]
      .map(([nationality, count]) => ({ nationality, count }))
      .sort((a, b) => b.count - a.count || a.nationality.localeCompare(b.nationality)),
  };
}
