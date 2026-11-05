BEGIN;

ALTER TABLE public.cashier_adjustments
  ADD COLUMN IF NOT EXISTS debit_account_id text,
  ADD COLUMN IF NOT EXISTS credit_account_id text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'cashier_adjustments_debit_account_id_accounts_id_fk'
      AND conrelid = 'public.cashier_adjustments'::regclass
  ) THEN
    ALTER TABLE public.cashier_adjustments
      ADD CONSTRAINT cashier_adjustments_debit_account_id_accounts_id_fk
      FOREIGN KEY (debit_account_id) REFERENCES public.accounts(id) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'cashier_adjustments_credit_account_id_accounts_id_fk'
      AND conrelid = 'public.cashier_adjustments'::regclass
  ) THEN
    ALTER TABLE public.cashier_adjustments
      ADD CONSTRAINT cashier_adjustments_credit_account_id_accounts_id_fk
      FOREIGN KEY (credit_account_id) REFERENCES public.accounts(id) ON DELETE RESTRICT;
  END IF;
END $$;

COMMIT;
