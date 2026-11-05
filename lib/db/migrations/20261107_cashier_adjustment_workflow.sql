BEGIN;

ALTER TABLE public.cashier_adjustments
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'Legacy',
  ADD COLUMN IF NOT EXISTS submitted_by_id text,
  ADD COLUMN IF NOT EXISTS posted_journal_id text,
  ADD COLUMN IF NOT EXISTS reversal_journal_id text,
  ADD COLUMN IF NOT EXISTS reversal_reason text,
  ADD COLUMN IF NOT EXISTS approval_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT NOW();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'cashier_adjustments_posted_journal_id_journal_entries_id_fk'
      AND conrelid = 'public.cashier_adjustments'::regclass
  ) THEN
    ALTER TABLE public.cashier_adjustments
      ADD CONSTRAINT cashier_adjustments_posted_journal_id_journal_entries_id_fk
      FOREIGN KEY (posted_journal_id) REFERENCES public.journal_entries(id) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'cashier_adjustments_reversal_journal_id_journal_entries_id_fk'
      AND conrelid = 'public.cashier_adjustments'::regclass
  ) THEN
    ALTER TABLE public.cashier_adjustments
      ADD CONSTRAINT cashier_adjustments_reversal_journal_id_journal_entries_id_fk
      FOREIGN KEY (reversal_journal_id) REFERENCES public.journal_entries(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS cashier_adjustments_status_date_idx
  ON public.cashier_adjustments(status, date DESC);

COMMIT;
