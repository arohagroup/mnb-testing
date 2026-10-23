import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";

const dir=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(dir,"../../..");
const {Client}=createRequire(path.join(root,"lib/db/package.json"))("pg");
if (!process.argv.includes("--temporary-tables")) throw Error("Only --temporary-tables testing is allowed");
const client=new Client({connectionString:process.env.DATABASE_URL});
const tmp=await mkdtemp(path.join(dir,".restaurant-flow-tests-"));
await client.connect();
try {
  const target=(await client.query("SELECT current_database() AS name,inet_server_addr()::text AS host")).rows[0];
  assert.equal(target.name,"heliumdb","Refusing non-development database");
  assert(!target.host || ["127.0.0.1","::1"].includes(target.host),"Refusing remote database");
  const tables=["accounts","journal_entries","finance_posting_events","company_settings","inventory_items","inventory_transactions",
    "restaurant_tables","menu_items","recipes","orders","order_payments","payment_methods","tax_settings",
    "sales_returns","sales_return_lines","back_office_invoices","purchase_entries","vendor_payments",
    "purchase_returns","purchase_orders","vendors","bank_accounts"];
  const fingerprint=async()=>{
    const values={};
    for (const table of tables) values[table]=(await client.query(
      `SELECT md5(COALESCE(string_agg(row_to_json(t)::text,'~' ORDER BY row_to_json(t)::text),'')) AS hash FROM public.${table} t`,
    )).rows[0].hash;
    return values;
  };
  const before=await fingerprint();
  await client.query("BEGIN");
  for(const table of tables) {
    await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES) ON COMMIT DROP`);
    assert((await client.query("SELECT $1::regclass::oid<>$2::regclass::oid AS isolated",[table,`public.${table}`])).rows[0].isolated);
    const sequences=(await client.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_default LIKE 'nextval(%'",[table],
    )).rows;
    for(const {column_name} of sequences) {
      const name=`test_${table}_${column_name}`;
      await client.query(`CREATE TEMP SEQUENCE ${name}`);
      await client.query(`ALTER TABLE ${table} ALTER COLUMN ${column_name} SET DEFAULT nextval('pg_temp.${name}')`);
      await client.query(`ALTER SEQUENCE pg_temp.${name} OWNED BY pg_temp.${table}.${column_name}`);
    }
  }
  // Shadow the new relations even when the development app has not yet run its migration.
  await client.query(`CREATE TEMP TABLE qr_order_requests(
    id text PRIMARY KEY,table_id text,table_number text,branch text,items jsonb,total numeric(12,3),
    status text DEFAULT 'Pending',order_id text,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now()
  ) ON COMMIT DROP`);
  await client.query(`CREATE TEMP TABLE sales_return_refunds(
    id text PRIMARY KEY,return_id text,amount numeric(12,3),payment_method_id text,reference text,date date,
    journal_id text,created_by text,created_at timestamptz DEFAULT now()
  ) ON COMMIT DROP`);
  await client.query(`ALTER TABLE sales_returns ADD COLUMN IF NOT EXISTS credited_amount numeric(12,3);
    ALTER TABLE sales_returns ADD COLUMN IF NOT EXISTS refundable_amount numeric(12,3);
    ALTER TABLE sales_returns ADD COLUMN IF NOT EXISTS credit_account_id text`);
  await client.query(`ALTER TABLE vendor_payments ADD COLUMN IF NOT EXISTS purchase_invoice_id integer`);
  const outfile=path.join(tmp,"restaurant-flow.mjs");
  await build({entryPoints:[path.join(dir,"finance/restaurant-flow-postgres.ts")],outfile,bundle:true,platform:"node",format:"esm",logLevel:"silent",
    alias:{"@workspace/db/schema":path.join(dir,"pos-payments/pos-payment-schema-test-db.ts"),"@workspace/db":path.join(dir,"finance/finance-test-db.ts")},
    external:["express","drizzle-orm"]});
  const pinned={query(sql,params){
    if(sql.trim()==="BEGIN")return client.query("SAVEPOINT restaurant_service");
    if(sql.trim()==="COMMIT")return client.query("RELEASE SAVEPOINT restaurant_service");
    if(sql.trim()==="ROLLBACK")return client.query("ROLLBACK TO SAVEPOINT restaurant_service");
    return client.query(sql,params);
  }};
  if (process.argv.includes("--configured-branches")) {
    const configuredOut=path.join(tmp,"configured-pos-branches.mjs");
    await build({entryPoints:[path.join(dir,"finance/configured-pos-branches-postgres.ts")],outfile:configuredOut,
      bundle:true,platform:"node",format:"esm",logLevel:"silent",
      alias:{"@workspace/db/schema":path.join(dir,"pos-payments/pos-payment-schema-test-db.ts"),
        "@workspace/db":path.join(dir,"finance/finance-test-db.ts")},external:["express","drizzle-orm"]});
    await(await import(pathToFileURL(configuredOut).href)).run(pinned);
  }
  await(await import(pathToFileURL(outfile).href)).run(pinned);
  const payableOut=path.join(tmp,"supplier-payables.mjs");
  await build({entryPoints:[path.join(dir,"finance/supplier-payables-postgres.ts")],outfile:payableOut,bundle:true,platform:"node",format:"esm",logLevel:"silent",
    alias:{"@workspace/db/schema":path.join(dir,"pos-payments/pos-payment-schema-test-db.ts"),"@workspace/db":path.join(dir,"finance/finance-test-db.ts")},
    external:["express","drizzle-orm"]});
  await(await import(pathToFileURL(payableOut).href)).run(pinned);
  await client.query("ROLLBACK");
  assert.deepEqual(await fingerprint(),before,"Persistent records changed during isolated tests");
  console.log("PASS: Restaurant flows verified against PostgreSQL; persistent records and sequences were not test targets.");
}finally{
  await client.query("ROLLBACK").catch(()=>{});
  await client.end();await rm(tmp,{recursive:true,force:true});
}
