-- Multi-level Chart of Accounts: stored hierarchy, new main-account codes,
-- account audit history and D365-style financial dimensions.
-- Additive only: existing account IDs, old codes, balances and journals stay unchanged.

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS new_code TEXT,
  ADD COLUMN IF NOT EXISTS hierarchy_level INTEGER,
  ADD COLUMN IF NOT EXISTS display_order INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- New main-account codes are unique across posting accounts. Group nodes carry
-- the workbook's reference code (for example 51 or 42), which may repeat.
CREATE UNIQUE INDEX IF NOT EXISTS accounts_new_code_posting_unique
  ON accounts (new_code)
  WHERE new_code IS NOT NULL AND is_group_account = false;

CREATE INDEX IF NOT EXISTS accounts_parent_id_idx ON accounts (parent_id);

CREATE TABLE IF NOT EXISTS account_audit_log (
  id          BIGSERIAL PRIMARY KEY,
  account_id  TEXT NOT NULL,
  action      TEXT NOT NULL,
  changes     JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_id    TEXT,
  actor_name  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS account_audit_log_account_idx ON account_audit_log (account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS financial_dimensions (
  id            TEXT PRIMARY KEY,
  code          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'Active',
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS financial_dimension_values (
  id            TEXT PRIMARY KEY,
  dimension_id  TEXT NOT NULL REFERENCES financial_dimensions(id),
  code          TEXT NOT NULL,
  name          TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'Active',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (dimension_id, code)
);

CREATE TABLE IF NOT EXISTS account_dimension_rules (
  account_id    TEXT NOT NULL,
  dimension_id  TEXT NOT NULL REFERENCES financial_dimensions(id),
  requirement   TEXT NOT NULL CHECK (requirement IN ('Required', 'Allowed', 'Not allowed')),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, dimension_id)
);

INSERT INTO financial_dimensions (id, code, name, display_order) VALUES
  ('dim-department', 'DEPARTMENT', 'Department', 1),
  ('dim-cost-center', 'COSTCENTER', 'Cost Center', 2),
  ('dim-business-unit', 'BUSINESSUNIT', 'Business Unit', 3),
  ('dim-purpose', 'PURPOSE', 'Purpose', 4)
ON CONFLICT (id) DO NOTHING;
