CREATE TABLE IF NOT EXISTS public.employee_change_requests (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN ('Create', 'Edit')),
  branch TEXT NOT NULL,
  proposed_data JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'Approved', 'Rejected', 'Returned')),
  submitted_by_id TEXT NOT NULL,
  submitted_by TEXT NOT NULL,
  decided_by_id TEXT,
  decided_by TEXT,
  comment TEXT NOT NULL DEFAULT '',
  history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS employee_change_requests_branch_status_created_idx
  ON public.employee_change_requests (branch, status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS employee_change_requests_one_open_per_employee_idx
  ON public.employee_change_requests (employee_id)
  WHERE status IN ('Pending', 'Returned');
