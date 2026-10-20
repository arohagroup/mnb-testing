-- Add only the account controls needed for future finance automation.
-- This does not post or backfill any historical transactions.
DO $$
DECLARE
  stored_value TEXT;
  expected_value JSONB := '{
    "accountsReceivable":"acc-1005",
    "accountsPayable":"acc-2001",
    "cashOnHand":"acc-1001",
    "pettyCash":"acc-1010",
    "vatControl":"acc-2002",
    "salesRevenue":"acc-4006",
    "payrollExpense":"acc-6001",
    "fixedAssets":"acc-1015",
    "cashOverage":"acc-7002",
    "cashShortage":"acc-8002",
    "bankAccounts":{"ba-001":"acc-1002","ba-002":"acc-1003","ba-003":"acc-1004","ba-004":"acc-1010"},
    "paymentMethodAccounts":{"pm-1":"acc-1001","pm-2":"acc-1011","pm-3":"acc-1012","pm-4":"acc-1013","pm-5":"acc-1005"},
    "expenseCategoryAccounts":{"HR & Training":"acc-6011","Insurance":"acc-6008","Maintenance":"acc-6006","Marketing":"acc-6005","Office":"acc-6012","Utilities":"acc-6013"},
    "purchaseCategoryAccounts":{"Dairy":"acc-1006","Dry Goods":"acc-1006","Meat & Poultry":"acc-1006","Packaging":"acc-5003","Produce":"acc-1006","Seafood":"acc-1006"},
    "vatInputControl":"acc-1014"
  }'::jsonb;
BEGIN
  SELECT value INTO stored_value
  FROM company_settings
  WHERE key = 'finance_account_mappings'
  FOR UPDATE;

  IF stored_value IS NOT NULL AND BTRIM(stored_value) <> '' THEN
    IF stored_value::jsonb <> '{}'::jsonb AND stored_value::jsonb <> expected_value THEN
      RAISE EXCEPTION 'Finance account mappings already contain different values; refusing to overwrite them';
    END IF;
  END IF;
END $$;

UPDATE accounts
SET status = 'Active', updated_at = NOW()
WHERE id = 'acc-1001'
  AND code = '1001'
  AND name = 'Cash in Hand'
  AND type = 'Assets'
  AND status = 'Inactive';

INSERT INTO accounts (id, code, name, type, parent_id, branch, status, created_by, created_date, balance)
VALUES
  ('acc-1010', '1010', 'Petty Cash Fund', 'Assets', NULL, 'Head Office', 'Active', 'Finance automation', CURRENT_DATE, 0),
  ('acc-1011', '1011', 'Card Payment Clearing', 'Assets', NULL, 'Head Office', 'Active', 'Finance automation', CURRENT_DATE, 0),
  ('acc-1012', '1012', 'BenefitPay Clearing', 'Assets', NULL, 'Head Office', 'Active', 'Finance automation', CURRENT_DATE, 0),
  ('acc-1013', '1013', 'Online Payment Clearing', 'Assets', NULL, 'Head Office', 'Active', 'Finance automation', CURRENT_DATE, 0),
  ('acc-1014', '1014', 'VAT Recoverable / Input VAT', 'Assets', NULL, 'Head Office', 'Active', 'Finance automation', CURRENT_DATE, 0),
  ('acc-1015', '1015', 'Fixed Assets at Cost', 'Assets', NULL, 'Head Office', 'Active', 'Finance automation', CURRENT_DATE, 0),
  ('acc-4006', '4006', 'Back Office Invoice Revenue', 'Revenue', NULL, 'Head Office', 'Active', 'Finance automation', CURRENT_DATE, 0),
  ('acc-6011', '6011', 'Staff Training & Development', 'Expenses', NULL, 'Head Office', 'Active', 'Finance automation', CURRENT_DATE, 0),
  ('acc-6012', '6012', 'Office & Administrative', 'Expenses', NULL, 'Head Office', 'Active', 'Finance automation', CURRENT_DATE, 0),
  ('acc-6013', '6013', 'Utilities — General', 'Expenses', NULL, 'Head Office', 'Active', 'Finance automation', CURRENT_DATE, 0),
  ('acc-7002', '7002', 'Cash Overages', 'Other Income', NULL, 'Head Office', 'Active', 'Finance automation', CURRENT_DATE, 0),
  ('acc-8002', '8002', 'Cash Shortages', 'Other Expenses', NULL, 'Head Office', 'Active', 'Finance automation', CURRENT_DATE, 0)
ON CONFLICT (id) DO NOTHING;

INSERT INTO company_settings (key, value)
VALUES (
  'finance_account_mappings',
  '{
    "accountsReceivable":"acc-1005",
    "accountsPayable":"acc-2001",
    "cashOnHand":"acc-1001",
    "pettyCash":"acc-1010",
    "vatControl":"acc-2002",
    "salesRevenue":"acc-4006",
    "payrollExpense":"acc-6001",
    "fixedAssets":"acc-1015",
    "cashOverage":"acc-7002",
    "cashShortage":"acc-8002",
    "bankAccounts":{"ba-001":"acc-1002","ba-002":"acc-1003","ba-003":"acc-1004","ba-004":"acc-1010"},
    "paymentMethodAccounts":{"pm-1":"acc-1001","pm-2":"acc-1011","pm-3":"acc-1012","pm-4":"acc-1013","pm-5":"acc-1005"},
    "expenseCategoryAccounts":{"HR & Training":"acc-6011","Insurance":"acc-6008","Maintenance":"acc-6006","Marketing":"acc-6005","Office":"acc-6012","Utilities":"acc-6013"},
    "purchaseCategoryAccounts":{"Dairy":"acc-1006","Dry Goods":"acc-1006","Meat & Poultry":"acc-1006","Packaging":"acc-5003","Produce":"acc-1006","Seafood":"acc-1006"},
    "vatInputControl":"acc-1014"
  }'
)
ON CONFLICT (key) DO UPDATE
SET value = EXCLUDED.value
WHERE BTRIM(company_settings.value) IN ('', '{}')
   OR company_settings.value::jsonb = EXCLUDED.value::jsonb;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM accounts
    WHERE id IN ('acc-1010','acc-1011','acc-1012','acc-1013','acc-1014','acc-1015','acc-4006','acc-6011','acc-6012','acc-6013','acc-7002','acc-8002')
      AND status <> 'Active'
  ) OR (
    SELECT COUNT(*) FROM accounts
    WHERE id IN ('acc-1010','acc-1011','acc-1012','acc-1013','acc-1014','acc-1015','acc-4006','acc-6011','acc-6012','acc-6013','acc-7002','acc-8002')
  ) <> 12 THEN
    RAISE EXCEPTION 'Finance account setup verification failed';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM company_settings
    WHERE key = 'finance_account_mappings'
      AND value::jsonb ->> 'cashOnHand' = 'acc-1001'
      AND value::jsonb ->> 'salesRevenue' = 'acc-4006'
      AND value::jsonb ->> 'payrollExpense' = 'acc-6001'
  ) THEN
    RAISE EXCEPTION 'Finance account mapping verification failed';
  END IF;
END $$;