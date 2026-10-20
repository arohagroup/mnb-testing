import {build} from "esbuild";
import {createRequire} from "node:module";
import {mkdtemp,rm} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import assert from "node:assert/strict";

const dir=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(dir,"../../..");
const {Client}=createRequire(path.join(root,"lib/db/package.json"))("pg");
// Explicitly opt in: persistent tables are NEVER test targets.
if(!process.argv.includes("--temporary-tables")) throw Error("Pass --temporary-tables to run isolated PostgreSQL tests");
const connectionString=process.env.PRODUCTION_NEON_DATABASE_URL;
if(!connectionString) throw Error("Database connection not configured");
process.env.NODE_ENV="production"; // Disable startup schema creation/seeding.
const c=new Client({connectionString});
const tmp=await mkdtemp(path.join(dir,".pg-tests-"));
await c.connect();
try {
  const snapshot=async()=> (await c.query(`SELECT
    (SELECT md5(COALESCE(string_agg(row_to_json(a)::text,'~' ORDER BY id),'')) FROM public.accounts a) a,
    (SELECT md5(COALESCE(string_agg(row_to_json(j)::text,'~' ORDER BY id),'')) FROM public.journal_entries j) j,
    (SELECT md5(COALESCE(string_agg(row_to_json(p)::text,'~' ORDER BY id),'')) FROM public.approvals p) p`)).rows[0];
  const before=await snapshot();
  // Pin a single backend on transaction-pooling connections. Service
  // transactions become savepoints; temporary tables never survive this test.
  await c.query("BEGIN");
  for(const table of ["accounts","journal_entries","approvals","branches"]) {
    await c.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS INCLUDING CONSTRAINTS) ON COMMIT DROP`);
    const resolved=(await c.query("SELECT $1::regclass::oid != $2::regclass::oid AS isolated",[table,`public.${table}`])).rows[0];
    assert.equal(resolved.isolated,true);
  }
  await c.query(`INSERT INTO accounts(id,code,name,type,branch,status,balance,created_by,created_date)
    VALUES ('bank','1001','Test Bank','Assets','Head Office','Active',0,'Test','2026-10-05'),
    ('cash','1002','Test Cash','Assets','Head Office','Active',0,'Test','2026-10-05')`);
  const outfile=path.join(tmp,"test.mjs");
  await build({entryPoints:[path.join(dir,"finance/journal-postgres.ts")],outfile,bundle:true,
    platform:"node",format:"esm",alias:{"@workspace/db":path.join(dir,"finance/finance-test-db.ts")},
    external:["express","drizzle-orm"],logLevel:"silent"});
  const transactionalClient = {
    async query(sql,params) {
      if(sql.trim()==="BEGIN") return c.query("SAVEPOINT service_transaction");
      if(sql.trim()==="COMMIT") return c.query("RELEASE SAVEPOINT service_transaction");
      if(sql.trim()==="ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT service_transaction");
      return c.query(sql,params);
    },
  };
  await (await import(pathToFileURL(outfile).href)).run(transactionalClient);
  assert.deepEqual(await snapshot(),before,"Persistent data changed during test; investigate concurrent activity");
  await c.query("ROLLBACK");
  console.log("PASS: persistent accounts, journals and approvals fingerprints unchanged.");
} finally {await c.query("ROLLBACK").catch(()=>{});await c.end();await rm(tmp,{recursive:true,force:true});}
