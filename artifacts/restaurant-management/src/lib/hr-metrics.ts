export function averageEmployeeSalary(
  employees: ReadonlyArray<{ basicSalary?: unknown }>,
): number | null {
  const salaries = employees.flatMap(({ basicSalary }) => {
    if (basicSalary === null || basicSalary === undefined || basicSalary === "") return [];
    const amount = Number(basicSalary);
    return Number.isFinite(amount) ? [amount] : [];
  });

  return salaries.length
    ? salaries.reduce((total, amount) => total + amount, 0) / salaries.length
    : null;
}
