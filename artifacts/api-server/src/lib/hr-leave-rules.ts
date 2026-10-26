export function validHrIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function unpackHrShiftAssignment(value: any) {
  if (Array.isArray(value)) return { branch: null, workDate: null, employees: value };
  if (value && typeof value === "object") {
    return {
      branch: typeof value.__hrBranch === "string" ? value.__hrBranch : null,
      workDate: typeof value.__hrDate === "string" ? value.__hrDate : null,
      employees: Array.isArray(value.employees) ? value.employees : [],
    };
  }
  return { branch: null, workDate: null, employees: [] };
}

function timeMinutes(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{2}:\d{2}$/.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

export function shiftOverlapsHrLeave(shift: any, leave: any): boolean {
  const { workDate, employees } = unpackHrShiftAssignment(shift.assigned_employees);
  if (!validHrIsoDate(workDate) || !validHrIsoDate(leave.start_date) ||
      !validHrIsoDate(leave.end_date) || !Array.isArray(employees)) return false;

  const startTime = timeMinutes(shift.start_time);
  const endTime = timeMinutes(shift.end_time);
  if (startTime === null || endTime === null || startTime === endTime) return false;

  const employeeIds = [leave.employee_record_id, leave.employee_id]
    .map(value => String(value ?? "").trim().toLowerCase())
    .filter(Boolean);
  const matchesEmployee = employees.some((assigned: any) => {
    const assignedId = String(assigned?.id ?? "").trim().toLowerCase();
    if (employeeIds.length) return employeeIds.includes(assignedId);
    return String(assigned?.name ?? "").trim().toLowerCase() === String(leave.employee ?? "").trim().toLowerCase();
  });
  if (!matchesEmployee) return false;

  const shiftStart = Date.parse(`${workDate}T00:00:00.000Z`) / 60_000 + startTime;
  const shiftEnd = Date.parse(`${workDate}T00:00:00.000Z`) / 60_000 +
    endTime + (endTime <= startTime ? 1_440 : 0);
  const leaveStart = Date.parse(`${leave.start_date}T00:00:00.000Z`) / 60_000;
  const leaveEnd = Date.parse(`${leave.end_date}T00:00:00.000Z`) / 60_000 + 1_440;
  return shiftStart < leaveEnd && leaveStart < shiftEnd;
}
