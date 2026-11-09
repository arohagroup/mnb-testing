CREATE TABLE IF NOT EXISTS inventory_catalog (
  id text PRIMARY KEY,
  name_key text NOT NULL UNIQUE,
  item text NOT NULL CHECK(length(btrim(item))>0),
  category text NOT NULL CHECK(length(btrim(category))>0),
  unit text NOT NULL CHECK(length(btrim(unit))>0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS catalog_id text REFERENCES inventory_catalog(id) ON DELETE RESTRICT;
ALTER TABLE purchase_order_lines ADD COLUMN IF NOT EXISTS catalog_id text REFERENCES inventory_catalog(id) ON DELETE RESTRICT;

-- No balance, valuation, document, movement or journal is rewritten.
-- Different units/categories and duplicate rows in one branch require review.
WITH safe AS (
  SELECT lower(regexp_replace(btrim(item),'[[:space:]]+',' ','g')) AS name_key,
    min(btrim(item)) AS item, min(btrim(category)) AS category, min(btrim(unit)) AS unit
  FROM inventory_items
  WHERE length(btrim(item))>0
  GROUP BY lower(regexp_replace(btrim(item),'[[:space:]]+',' ','g'))
  HAVING count(*)=count(DISTINCT lower(btrim(location)))
    AND count(DISTINCT lower(btrim(category)))=1
    AND count(DISTINCT lower(btrim(unit)))=1
    AND min(length(btrim(category)))>0 AND min(length(btrim(unit)))>0
)
INSERT INTO inventory_catalog(id,name_key,item,category,unit)
SELECT 'CAT-legacy-'||md5(name_key),name_key,item,category,unit FROM safe
ON CONFLICT(name_key) DO NOTHING;

UPDATE inventory_items i SET catalog_id=c.id
FROM inventory_catalog c
WHERE i.catalog_id IS NULL
  AND c.name_key=lower(regexp_replace(btrim(i.item),'[[:space:]]+',' ','g'))
  AND lower(btrim(i.category))=lower(btrim(c.category))
  AND lower(btrim(i.unit))=lower(btrim(c.unit))
  AND NOT EXISTS (
    SELECT 1 FROM inventory_items other
    WHERE lower(regexp_replace(btrim(other.item),'[[:space:]]+',' ','g'))=c.name_key
    AND (lower(btrim(other.category))<>lower(btrim(c.category))
      OR lower(btrim(other.unit))<>lower(btrim(c.unit))
      OR (other.id<>i.id AND lower(btrim(other.location))=lower(btrim(i.location))))
  );
CREATE UNIQUE INDEX IF NOT EXISTS inventory_catalog_branch_unique
  ON inventory_items(catalog_id,lower(btrim(location))) WHERE catalog_id IS NOT NULL;
