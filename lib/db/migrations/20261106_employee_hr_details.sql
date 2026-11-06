-- Store the visible employee-master and salary-detail fields without changing
-- existing employee records or the basic-salary payroll calculation.
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS hr_details JSONB NOT NULL DEFAULT '{}'::jsonb;
