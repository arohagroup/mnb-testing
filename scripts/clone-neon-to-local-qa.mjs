// Read-only snapshot clone from NEON_DATABASE_URL into the isolated local DATABASE_URL (heliumdb) for QA testing.
import { createRequire } from "node:module";

const { Client } = createRequire("/home/runner/workspace/lib/db/package.json")("pg");

const srcUrl = process.env.NEON_DATABASE_URL;
const dstUrl = process.env.DATABASE_URL;

if (!srcUrl || !dstUrl) throw new Error("Both NEON_DATABASE_URL and DATABASE_URL must be set.");
if (new URL(srcUrl).hostname === new URL(dstUrl).hostname) {
  throw new Error("Refusing to clone: source and destination share the same host.");
}

const src = new Client({ connectionString: srcUrl });
const dst = new Client({ connectionString: dstUrl });
await src.connect();
await dst.connect();

// Ensure source session is strictly read-only
await src.query("SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY");

// Reset destination public schema
await dst.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");

// 1. Copy enums in public schema
const { rows: enums } = await src.query(`
  SELECT t.typname, array_agg(e.enumlabel ORDER BY e.enumsortorder) AS labels
  FROM pg_type t
  JOIN pg_enum e ON t.oid = e.enumtypid
  JOIN pg_namespace n ON n.oid = t.typnamespace
  WHERE n.nspname = 'public'
  GROUP BY t.typname
`);
for (const en of enums) {
  const vals = en.labels.map(l => `'${l.replace(/'/g, "''")}'`).join(", ");
  await dst.query(`CREATE TYPE "${en.typname}" AS ENUM (${vals})`);
}

// 2. Copy sequences
const { rows: seqs } = await src.query(`
  SELECT sequencename, start_value, min_value, max_value, increment_by, last_value
  FROM pg_sequences WHERE schemaname = 'public'
`);
for (const s of seqs) {
  await dst.query(`CREATE SEQUENCE "${s.sequencename}" INCREMENT BY ${s.increment_by} MINVALUE ${s.min_value} MAXVALUE ${s.max_value} START WITH ${s.start_value}`);
}

// 3. Copy tables (columns + defaults + NOT NULL)
const { rows: tables } = await src.query(`
  SELECT tablename FROM pg_tables
  WHERE schemaname = 'public' AND tablename NOT LIKE 'accounts_backup_%'
  ORDER BY tablename
`);

let totalRows = 0;
for (const { tablename } of tables) {
  const { rows: cols } = await src.query(`
    SELECT a.attname AS col,
           pg_catalog.format_type(a.atttypid, a.atttypmod) AS typ,
           a.attnotnull AS not_null,
           pg_get_expr(d.adbin, d.adrelid) AS def
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE n.nspname = 'public' AND c.relname = $1 AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY a.attnum
  `, [tablename]);

  const colDefs = cols.map(c => {
    let def = `"${c.col}" ${c.typ}`;
    if (c.def !== null) def += ` DEFAULT ${c.def}`;
    if (c.not_null) def += " NOT NULL";
    return def;
  }).join(", ");
  await dst.query(`CREATE TABLE "${tablename}" (${colDefs})`);

  // Copy rows
  const colNames = cols.map(c => c.col);
  const { rows: data } = await src.query(`SELECT * FROM "${tablename}"`);
  if (data.length > 0) {
    const batchSize = 100;
    for (let i = 0; i < data.length; i += batchSize) {
      const batch = data.slice(i, i + batchSize);
      const values = [];
      const placeholders = batch.map((row, rIdx) => {
        const ph = colNames.map((col, cIdx) => {
          const val = row[col];
          // Stringify JSON/JSONB objects cleanly
          const colTyp = cols[cIdx].typ;
          if (val !== null && val !== undefined && (colTyp === "json" || colTyp === "jsonb")) {
            values.push(JSON.stringify(val));
          } else {
            values.push(val);
          }
          return `$${rIdx * colNames.length + cIdx + 1}`;
        });
        return `(${ph.join(", ")})`;
      });
      await dst.query(
        `INSERT INTO "${tablename}" (${colNames.map(c => `"${c}"`).join(", ")}) VALUES ${placeholders.join(", ")}`,
        values,
      );
    }
    totalRows += data.length;
  }
}

// 4. Copy primary keys and unique constraints
const { rows: constraints } = await src.query(`
  SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def
  FROM pg_constraint
  WHERE connamespace = 'public'::regnamespace AND contype IN ('p', 'u')
`);
for (const con of constraints) {
  const tbl = con.tbl.replace(/^public\./, "").replace(/"/g, "");
  if (tbl.startsWith("accounts_backup_")) continue;
  try {
    await dst.query(`ALTER TABLE "${tbl}" ADD CONSTRAINT "${con.conname}" ${con.def}`);
  } catch (e) {
    console.warn(`Constraint skipped on ${tbl}.${con.conname}: ${e.message}`);
  }
}

// 5. Copy non-constraint indexes
const { rows: indexes } = await src.query(`
  SELECT indexname, tablename, indexdef
  FROM pg_indexes
  WHERE schemaname = 'public' AND tablename NOT LIKE 'accounts_backup_%'
`);
for (const idx of indexes) {
  if (constraints.some(c => c.conname === idx.indexname)) continue;
  try {
    await dst.query(idx.indexdef);
  } catch (e) {
    // Ignore duplicate index errors
  }
}

// 6. Advance sequences to match source last_value
for (const s of seqs) {
  if (s.last_value !== null) {
    await dst.query(`SELECT setval($1, $2, true)`, [s.sequencename, s.last_value]);
  }
}

console.log(JSON.stringify({ tablesCloned: tables.length, totalRows, enums: enums.length, sequences: seqs.length }));
await src.end();
await dst.end();
