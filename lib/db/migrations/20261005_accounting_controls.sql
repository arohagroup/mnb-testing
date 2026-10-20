-- Additive migration only. No historic accounts, journals, or balances are replaced.
CREATE TABLE IF NOT EXISTS account_classifications (
  account_type text NOT NULL,
  name text NOT NULL,
  PRIMARY KEY (account_type, name)
);
INSERT INTO account_classifications(account_type,name) VALUES
('Assets','Fixed Assets'),('Assets','Current Assets'),('Assets','Other Assets'),
('Liabilities','Current Liabilities'),('Liabilities','Long Term Liabilities'),
('Liabilities','Non Current Liabilities'),('Liabilities','Investments'),
('Equity','Equity / Capital'),('Revenue','Income'),('Revenue','Other Income'),
('Expenses','Cost of Sales'),('Expenses','Expenses'),
('Cost of Goods Sold','Cost of Sales'),('Other Income','Other Income'),('Other Expenses','Expenses')
ON CONFLICT DO NOTHING;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS classification text;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS is_group_account boolean NOT NULL DEFAULT false;
UPDATE accounts a SET is_group_account=true
WHERE EXISTS (SELECT 1 FROM accounts child WHERE child.parent_id=a.id)
  AND NOT is_group_account;
-- Unclassified legacy accounts remain unclassified for explicit business review.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='accounts_classification_type_fk') THEN
    ALTER TABLE accounts ADD CONSTRAINT accounts_classification_type_fk
      FOREIGN KEY (type,classification) REFERENCES account_classifications(account_type,name) NOT VALID;
  END IF;
END $$;
ALTER TABLE accounts VALIDATE CONSTRAINT accounts_classification_type_fk;
