-- Reuse the same chart account code and name across outlets; branch remains the
-- discriminator. Preserve the existing account rows, IDs, balances, and links.
BEGIN;

LOCK TABLE public.accounts, public.journal_entries IN SHARE ROW EXCLUSIVE MODE;

CREATE UNIQUE INDEX IF NOT EXISTS accounts_code_branch_unique
  ON public.accounts (code, branch);

DO $$
DECLARE
  old_rows integer;
  normalized_rows integer;
  updated_rows integer;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.journal_entries je
    CROSS JOIN LATERAL jsonb_array_elements(
      COALESCE(je.lines::jsonb, '[]'::jsonb)
    ) AS line(value)
    JOIN public.accounts a
      ON a.id = COALESCE(line.value->>'accountId', line.value->>'account_id')
    JOIN (VALUES
      ('Budaiya', '12000-BUDAIYA-PC', 'Petty Cash — Budaiya', '12000', 'Petty Cash'),
      ('Hoora', '12000-HOORA-PC', 'Petty Cash — Hoora', '12000', 'Petty Cash'),
      ('Budaiya', '12080-BUDAIYA', 'Accounts Receivable — Budaiya', '12080', 'Accounts Receivable'),
      ('Hoora', '12080-HOORA', 'Accounts Receivable — Hoora', '12080', 'Accounts Receivable'),
      ('Isa Town', '12080-ISA-TOWN', 'Accounts Receivable — Isa Town', '12080', 'Accounts Receivable'),
      ('Juffair', '12080-JUFFAIR', 'Accounts Receivable — Juffair', '12080', 'Accounts Receivable'),
      ('Muharraq', '12080-MUHARRAQ', 'Accounts Receivable — Muharraq', '12080', 'Accounts Receivable'),
      ('Nuwaidrat', '12080-NUWAIDRAT', 'Accounts Receivable — Nuwaidrat', '12080', 'Accounts Receivable'),
      ('Riffa', '12080-RIFFA', 'Accounts Receivable — Riffa', '12080', 'Accounts Receivable'),
      ('Zallaq', '12080-ZALLAQ', 'Accounts Receivable — Zallaq', '12080', 'Accounts Receivable')
    ) AS target(branch, old_code, old_name, new_code, new_name)
      ON target.branch = a.branch
     AND target.old_code = a.code
     AND target.old_name = a.name
  ) THEN
    RAISE EXCEPTION 'Refusing account normalization because a target account is referenced by journal history.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.accounts a
    JOIN (VALUES
      ('Budaiya', '12000-BUDAIYA-PC', 'Petty Cash — Budaiya'),
      ('Hoora', '12000-HOORA-PC', 'Petty Cash — Hoora'),
      ('Budaiya', '12080-BUDAIYA', 'Accounts Receivable — Budaiya'),
      ('Hoora', '12080-HOORA', 'Accounts Receivable — Hoora'),
      ('Isa Town', '12080-ISA-TOWN', 'Accounts Receivable — Isa Town'),
      ('Juffair', '12080-JUFFAIR', 'Accounts Receivable — Juffair'),
      ('Muharraq', '12080-MUHARRAQ', 'Accounts Receivable — Muharraq'),
      ('Nuwaidrat', '12080-NUWAIDRAT', 'Accounts Receivable — Nuwaidrat'),
      ('Riffa', '12080-RIFFA', 'Accounts Receivable — Riffa'),
      ('Zallaq', '12080-ZALLAQ', 'Accounts Receivable — Zallaq')
    ) AS target(branch, old_code, old_name)
      ON target.branch = a.branch
     AND target.old_code = a.code
     AND target.old_name = a.name
    WHERE COALESCE(a.balance::numeric, 0) <> 0
  ) THEN
    RAISE EXCEPTION 'Refusing account normalization because a target account has a non-zero balance.';
  END IF;

  SELECT count(*) INTO old_rows
  FROM public.accounts a
  JOIN (VALUES
    ('Budaiya', '12000-BUDAIYA-PC', 'Petty Cash — Budaiya', '12000', 'Petty Cash'),
    ('Hoora', '12000-HOORA-PC', 'Petty Cash — Hoora', '12000', 'Petty Cash'),
    ('Budaiya', '12080-BUDAIYA', 'Accounts Receivable — Budaiya', '12080', 'Accounts Receivable'),
    ('Hoora', '12080-HOORA', 'Accounts Receivable — Hoora', '12080', 'Accounts Receivable'),
    ('Isa Town', '12080-ISA-TOWN', 'Accounts Receivable — Isa Town', '12080', 'Accounts Receivable'),
    ('Juffair', '12080-JUFFAIR', 'Accounts Receivable — Juffair', '12080', 'Accounts Receivable'),
    ('Muharraq', '12080-MUHARRAQ', 'Accounts Receivable — Muharraq', '12080', 'Accounts Receivable'),
    ('Nuwaidrat', '12080-NUWAIDRAT', 'Accounts Receivable — Nuwaidrat', '12080', 'Accounts Receivable'),
    ('Riffa', '12080-RIFFA', 'Accounts Receivable — Riffa', '12080', 'Accounts Receivable'),
    ('Zallaq', '12080-ZALLAQ', 'Accounts Receivable — Zallaq', '12080', 'Accounts Receivable')
  ) AS target(branch, old_code, old_name, new_code, new_name)
    ON target.branch = a.branch
   AND target.old_code = a.code
   AND target.old_name = a.name;

  SELECT count(*) INTO normalized_rows
  FROM public.accounts a
  JOIN (VALUES
    ('Budaiya', '12000-BUDAIYA-PC', 'Petty Cash — Budaiya', '12000', 'Petty Cash'),
    ('Hoora', '12000-HOORA-PC', 'Petty Cash — Hoora', '12000', 'Petty Cash'),
    ('Budaiya', '12080-BUDAIYA', 'Accounts Receivable — Budaiya', '12080', 'Accounts Receivable'),
    ('Hoora', '12080-HOORA', 'Accounts Receivable — Hoora', '12080', 'Accounts Receivable'),
    ('Isa Town', '12080-ISA-TOWN', 'Accounts Receivable — Isa Town', '12080', 'Accounts Receivable'),
    ('Juffair', '12080-JUFFAIR', 'Accounts Receivable — Juffair', '12080', 'Accounts Receivable'),
    ('Muharraq', '12080-MUHARRAQ', 'Accounts Receivable — Muharraq', '12080', 'Accounts Receivable'),
    ('Nuwaidrat', '12080-NUWAIDRAT', 'Accounts Receivable — Nuwaidrat', '12080', 'Accounts Receivable'),
    ('Riffa', '12080-RIFFA', 'Accounts Receivable — Riffa', '12080', 'Accounts Receivable'),
    ('Zallaq', '12080-ZALLAQ', 'Accounts Receivable — Zallaq', '12080', 'Accounts Receivable')
  ) AS target(branch, old_code, old_name, new_code, new_name)
    ON target.branch = a.branch
   AND target.new_code = a.code
   AND target.new_name = a.name;

  IF old_rows = 10 AND normalized_rows = 0 THEN
    UPDATE public.accounts a
    SET code = target.new_code,
        name = target.new_name,
        updated_at = now()
    FROM (VALUES
      ('Budaiya', '12000-BUDAIYA-PC', 'Petty Cash — Budaiya', '12000', 'Petty Cash'),
      ('Hoora', '12000-HOORA-PC', 'Petty Cash — Hoora', '12000', 'Petty Cash'),
      ('Budaiya', '12080-BUDAIYA', 'Accounts Receivable — Budaiya', '12080', 'Accounts Receivable'),
      ('Hoora', '12080-HOORA', 'Accounts Receivable — Hoora', '12080', 'Accounts Receivable'),
      ('Isa Town', '12080-ISA-TOWN', 'Accounts Receivable — Isa Town', '12080', 'Accounts Receivable'),
      ('Juffair', '12080-JUFFAIR', 'Accounts Receivable — Juffair', '12080', 'Accounts Receivable'),
      ('Muharraq', '12080-MUHARRAQ', 'Accounts Receivable — Muharraq', '12080', 'Accounts Receivable'),
      ('Nuwaidrat', '12080-NUWAIDRAT', 'Accounts Receivable — Nuwaidrat', '12080', 'Accounts Receivable'),
      ('Riffa', '12080-RIFFA', 'Accounts Receivable — Riffa', '12080', 'Accounts Receivable'),
      ('Zallaq', '12080-ZALLAQ', 'Accounts Receivable — Zallaq', '12080', 'Accounts Receivable')
    ) AS target(branch, old_code, old_name, new_code, new_name)
    WHERE target.branch = a.branch
      AND target.old_code = a.code
      AND target.old_name = a.name;
    GET DIAGNOSTICS updated_rows = ROW_COUNT;
    IF updated_rows <> 10 THEN
      RAISE EXCEPTION 'Expected to normalize exactly 10 accounts; updated %.', updated_rows;
    END IF;
  ELSIF old_rows = 0 AND normalized_rows = 10 THEN
    NULL;
  ELSE
    RAISE EXCEPTION 'Expected either all 10 audited accounts in old form or all 10 normalized; found old %, normalized %.',
      old_rows, normalized_rows;
  END IF;
END $$;

COMMIT;
