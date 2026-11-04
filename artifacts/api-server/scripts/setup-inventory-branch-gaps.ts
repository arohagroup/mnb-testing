import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { validateAccount } from "../src/lib/accounting-rules";
import { resolveFinanceMappings } from "../src/lib/finance-account-mappings";
import { RESTAURANT_OUTLETS } from "../src/lib/outlets";
import { validateAccountMappings } from "../src/routes/finance";

const APPLY = process.argv.includes("--apply");
const TARGETS = new Map([
  ["Wheat", { unit: "kg", unitCost: 0.5 }],
  ["Ghee", { unit: "kg", unitCost: 4 }],
  ["Cinnamon", { unit: "kg", unitCost: 6 }],
]);
const MIN_STOCK = 4;
const OPENING_QTY = 15;
const DRAFT_REASON = "Recipe ingredient opening stock — 15 kg per item; verify physical count and provisional recipe costs before approval.";
const normalize = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const safeError = (error: unknown) => error instanceof Error
  ? error.message.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[redacted]")
  : "Unknown setup error";

async function main() {
  if (process.env.NODE_ENV !== "production" || process.env.USE_PRODUCTION_DATABASE !== "true") {
    throw new Error("This one-time setup only runs with the explicitly selected production Neon connection.");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL statement_timeout='30s'");
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["inventory-eight-branch-standard-setup"]);
    const postingCountsSql = `SELECT
      (SELECT COUNT(*) FROM journal_entries)::text AS journals,
      (SELECT COUNT(*) FROM finance_posting_events)::text AS finance_events,
      (SELECT COUNT(*) FROM inventory_transactions)::text AS inventory_events`;
    const beforePostingCounts = (await client.query(postingCountsSql)).rows[0];

    const branches = (await client.query(
      "SELECT name FROM branches WHERE status='Active' AND name=ANY($1::text[]) ORDER BY name",
      [[...RESTAURANT_OUTLETS]],
    )).rows.map(row => row.name);
    if (branches.length !== RESTAURANT_OUTLETS.length ||
        RESTAURANT_OUTLETS.some(branch => !branches.includes(branch))) {
      throw new Error("The active branch list differs from the expected eight; no changes made.");
    }

    const recipeRows = (await client.query("SELECT ingredients FROM recipes")).rows;
    const recipeDefinitions = new Map<string, Array<{ unit: string; unitCost: number }>>();
    for (const row of recipeRows) {
      const ingredients = typeof row.ingredients === "string" ? JSON.parse(row.ingredients) : row.ingredients;
      for (const ingredient of Array.isArray(ingredients) ? ingredients : []) {
        const wanted = [...TARGETS.keys()].find(name => normalize(name) === normalize(ingredient.name));
        if (!wanted) continue;
        const rows = recipeDefinitions.get(wanted) ?? [];
        rows.push({ unit: String(ingredient.unit ?? ""), unitCost: Number(ingredient.unitCost ?? ingredient.unit_cost) });
        recipeDefinitions.set(wanted, rows);
      }
    }
    for (const [name, expected] of TARGETS) {
      const definitions = recipeDefinitions.get(name) ?? [];
      if (!definitions.length || definitions.some(definition =>
        definition.unit.toLowerCase() !== expected.unit ||
        !Number.isFinite(definition.unitCost) || Math.abs(definition.unitCost - expected.unitCost) > 0.0005)) {
        throw new Error(`${name} no longer matches the previously reviewed recipe unit/cost; no changes made.`);
      }
    }

    const { rows: settingsRows } = await client.query(
      "SELECT value FROM company_settings WHERE key=$1 FOR UPDATE", ["finance_account_mappings"],
    );
    if (!settingsRows[0]?.value) throw new Error("Finance account mappings are missing; no changes made.");
    const stored = typeof settingsRows[0].value === "string"
      ? JSON.parse(settingsRows[0].value) : settingsRows[0].value;
    if (!stored || typeof stored !== "object" || Array.isArray(stored) ||
        !stored.branchMappings || typeof stored.branchMappings !== "object") {
      throw new Error("Finance branch mappings are invalid; no changes made.");
    }
    const accounts = (await client.query(
      "SELECT id,code,name,type,parent_id,branch,status,is_group_account,balance FROM accounts FOR UPDATE",
    )).rows;
    const hasChildren = new Set(accounts.map(account => account.parent_id).filter(Boolean).map(String));
    const accountCreates: Array<{ branch: string; field: string; code: string; name: string; type: string; classification: string }> = [];
    const availableAccounts = [...accounts];
    let draftAdjustmentsPrepared = 0;
    let existingSetupAdjustments = 0;

    for (const branch of RESTAURANT_OUTLETS) {
      const branchMap = { ...(stored.branchMappings[branch] ?? {}) };
      for (const [field, specification] of [
        ["interbranchReceivable", {
          type: "Assets", classification: "Current Assets",
          name: `Interbranch Receivable - ${branch}`, prefix: "IBAR",
        }],
        ["interbranchPayable", {
          type: "Liabilities", classification: "Current Liabilities",
          name: `Interbranch Payable - ${branch}`, prefix: "IBAP",
        }],
      ] as const) {
        const mappedId = branchMap[field];
        if (mappedId) {
          const mapped = availableAccounts.find(account => String(account.id) === String(mappedId));
          if (!mapped || mapped.status !== "Active" || mapped.type !== specification.type ||
              mapped.branch !== branch || mapped.is_group_account || hasChildren.has(String(mapped.id))) {
            throw new Error(`${field} is already mapped incorrectly for ${branch}; no changes made.`);
          }
          continue;
        }
        const roleName = field === "interbranchReceivable"
          ? /inter[-\s]*branch.*receivable|due\s+from.*branches/i
          : /inter[-\s]*branch.*payable|due\s+to.*branches/i;
        const candidates = availableAccounts.filter(account =>
          account.branch === branch && roleName.test(String(account.name)));
        if (candidates.length > 1) throw new Error(`Duplicate transfer accounts found for ${branch}; no changes made.`);
        let selected = candidates[0];
        if (selected && (selected.status !== "Active" || selected.type !== specification.type ||
            selected.is_group_account || hasChildren.has(String(selected.id)))) {
          throw new Error(`An existing transfer account is not a valid posting account for ${branch}; no changes made.`);
        }
        if (!selected) {
          let code = `${specification.prefix}-${branch.toUpperCase().replace(/[^A-Z0-9]+/g, "-")}`;
          let suffix = 2;
          while (availableAccounts.some(account => account.code === code)) code = `${specification.prefix}-${branch.toUpperCase().replace(/[^A-Z0-9]+/g, "-")}-${suffix++}`;
          const input = {
            code, name: specification.name, type: specification.type, classification: specification.classification,
            branch, status: "Active", isGroupAccount: false, parentId: null,
          };
          validateAccount(input, availableAccounts, ["All Branches", ...RESTAURANT_OUTLETS]);
          const id = randomUUID();
          if (APPLY) {
            await client.query(
              `INSERT INTO accounts(id,code,name,type,parent_id,branch,status,classification,is_group_account,created_by,created_date,balance)
               VALUES($1,$2,$3,$4,NULL,$5,'Active',$6,FALSE,$7,$8,0)`,
              [id, code, specification.name, specification.type, branch, specification.classification,
                "Inventory branch setup", new Date().toISOString().slice(0, 10)],
            );
          }
          selected = {
            id, ...input, parent_id: null, is_group_account: false, created_by: "Inventory branch setup",
          };
          availableAccounts.push(selected);
          accountCreates.push({ branch, field, code, name: specification.name, type: specification.type, classification: specification.classification });
        }
        branchMap[field] = String(selected.id);
        stored.branchMappings[branch] = branchMap;
      }
    }

    const itemRows = (await client.query(
      "SELECT id,item,category,current_stock,min_stock,unit,location,status,unit_cost FROM inventory_items WHERE location=ANY($1::text[]) FOR UPDATE",
      [[...RESTAURANT_OUTLETS]],
    )).rows;
    const inventoryCreates: Array<{ branch: string; name: string; id: string; unit: string; unitCost: number }> = [];
    const existingForOpening: Array<{ branch: string; item: string; id: string; currentQty: number; unit: string; unitCost: number }> = [];
    const date = new Date().toISOString().slice(0, 10);
    const year = date.slice(0, 4);
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["stock_adjustment_number"]);
    let nextAdjustment = Number((await client.query(
      `SELECT COALESCE(MAX(substring(no FROM 'SA-[0-9]{4}-([0-9]{4})')::integer),0)+1 AS next
       FROM stock_adjustments WHERE no ~ $1`,
      [`^SA-${year}-[0-9]{4}$`],
    )).rows[0].next);
    for (const branch of RESTAURANT_OUTLETS) {
      const newLines: Array<{ itemId: string; item: string; systemQty: number; actualQty: number; unit: string; unitCost: number; accountingWorkflowVersion: 1 }> = [];
      for (const [name, specification] of TARGETS) {
        const matches = itemRows.filter(row => row.location === branch && normalize(row.item) === normalize(name));
        if (matches.length > 1) throw new Error(`Multiple ${name} rows exist at ${branch}; no changes made.`);
        let item = matches[0];
        if (item && String(item.unit).toLowerCase() !== specification.unit) {
          throw new Error(`${name} uses a different unit at ${branch}; no changes made.`);
        }
        if (!item) {
          const id = randomUUID();
          if (APPLY) {
            await client.query(
              `INSERT INTO inventory_items(id,item,category,current_stock,min_stock,unit,location,status,unit_cost)
               VALUES($1,$2,'Food Ingredients','0',$3,$4,$5,'Critical',$6)`,
              [id, name, String(MIN_STOCK), specification.unit, branch, specification.unitCost.toFixed(3)],
            );
          }
          item = {
            id, item: name, category: "Food Ingredients", current_stock: "0", min_stock: String(MIN_STOCK),
            unit: specification.unit, location: branch, status: "Critical", unit_cost: specification.unitCost.toFixed(3),
          };
          itemRows.push(item);
          inventoryCreates.push({ branch, name, id, unit: specification.unit, unitCost: specification.unitCost });
        }
        const currentQty = Number(item.current_stock);
        const unitCost = Number(item.unit_cost);
        if (!Number.isFinite(currentQty) || currentQty < 0 || !Number.isFinite(unitCost) || unitCost <= 0) {
          throw new Error(`${name} has invalid stock or cost at ${branch}; no changes made.`);
        }
        existingForOpening.push({ branch, item: name, id: String(item.id), currentQty, unit: String(item.unit), unitCost });
        if (currentQty === 0) {
          newLines.push({
            itemId: String(item.id), item: name, systemQty: 0, actualQty: OPENING_QTY,
            unit: String(item.unit), unitCost, accountingWorkflowVersion: 1,
          });
        }
      }

      const matchingDraft = (await client.query(
        "SELECT no,status,lines FROM stock_adjustments WHERE branch=$1 AND type='Opening Stock' AND reason=$2 ORDER BY created_at DESC LIMIT 1",
        [branch, DRAFT_REASON],
      )).rows[0];
      if (matchingDraft) {
        existingSetupAdjustments++;
        const lines = typeof matchingDraft.lines === "string" ? JSON.parse(matchingDraft.lines) : matchingDraft.lines;
        if (!Array.isArray(lines) || lines.length !== TARGETS.size ||
            [...TARGETS.keys()].some(name => !lines.some(line =>
              normalize(line.item) === normalize(name) && Number(line.actualQty) === OPENING_QTY))) {
          throw new Error(`An existing setup adjustment for ${branch} has unexpected lines; no changes made.`);
        }
      } else if (newLines.length) {
        if (newLines.length !== TARGETS.size) {
          throw new Error(`Only some of the expected ingredients have zero stock at ${branch}; no draft created.`);
        }
        const amount = newLines.reduce((sum, line) => sum + (line.actualQty - line.systemQty) * line.unitCost, 0);
        const no = `SA-${year}-${String(nextAdjustment++).padStart(4, "0")}`;
        if (APPLY) {
          await client.query(
            `INSERT INTO stock_adjustments(no,date,branch,type,status,reason,lines)
             VALUES($1,$2,$3,'Opening Stock','Draft',$4,$5::jsonb)`,
            [no, date, branch, DRAFT_REASON, JSON.stringify(newLines)],
          );
        }
        draftAdjustmentsPrepared++;
        process.stdout.write(`Planned ${no} ${branch}: 3 items, BHD ${amount.toFixed(3)}; status Draft.\n`);
      }
    }

    const bankAccounts = (await client.query("SELECT id FROM bank_accounts")).rows;
    const rootValidation = validateAccountMappings(stored, availableAccounts, bankAccounts);
    if (!rootValidation.ok) throw new Error(`Updated finance mappings failed validation: ${rootValidation.error}`);
    const inventoryControls = {
      inventoryAsset: "Assets", costOfSales: "Cost of Goods Sold", openingBalanceEquity: "Equity",
      inventoryAdjustmentGain: "Other Income", inventoryAdjustmentLoss: "Other Expenses",
      grniClearing: "Liabilities", interbranchReceivable: "Assets", interbranchPayable: "Liabilities",
    };
    for (const branch of RESTAURANT_OUTLETS) {
      const resolved = resolveFinanceMappings(stored, branch);
      const relevant: Record<string, string> = {};
      for (const [field, type] of Object.entries(inventoryControls)) {
        const account = availableAccounts.find(row => String(row.id) === String(resolved[field] ?? ""));
        const correctBranch = account?.branch === branch || (field === "grniClearing" && account?.branch === "All Branches");
        if (!account || !correctBranch || account.status !== "Active" || account.type !== type ||
            account.is_group_account || hasChildren.has(String(account.id))) {
          throw new Error(`${branch} has an invalid ${field} control; no changes made.`);
        }
        relevant[field] = String(account.id);
      }
      // Unrelated inherited module controls are deliberately left unchanged.
      const validation = validateAccountMappings(relevant, availableAccounts, bankAccounts, branch);
      if (!validation.ok) throw new Error(`${branch} finance mapping failed validation: ${validation.error}`);
    }

    if (APPLY) {
      await client.query(
        "UPDATE company_settings SET value=$1 WHERE key=$2",
        [JSON.stringify(stored), "finance_account_mappings"],
      );
      const afterPostingCounts = (await client.query(postingCountsSql)).rows[0];
      if (JSON.stringify(beforePostingCounts) !== JSON.stringify(afterPostingCounts)) {
        throw new Error("Posting records changed during setup; rolling back rather than assuming they are unrelated.");
      }
      const originalBalances = (await client.query(
        "SELECT id,balance FROM accounts WHERE id=ANY($1::text[])", [accounts.map(account => String(account.id))],
      )).rows;
      if (accounts.some(account =>
        Number(originalBalances.find(row => String(row.id) === String(account.id))?.balance) !== Number(account.balance))) {
        throw new Error("An existing account balance changed during setup; rolling back.");
      }
      const originalStock = (await client.query(
        "SELECT id,current_stock FROM inventory_items WHERE id=ANY($1::text[])",
        [itemRows.filter(row => !inventoryCreates.some(created => created.id === String(row.id))).map(row => String(row.id))],
      )).rows;
      if (originalStock.some(row =>
        Number(itemRows.find(item => String(item.id) === String(row.id))?.current_stock) !== Number(row.current_stock))) {
        throw new Error("Existing on-hand stock changed during setup; rolling back.");
      }
      await client.query("COMMIT");
    } else {
      await client.query("ROLLBACK");
    }
    process.stdout.write(JSON.stringify({
      mode: APPLY ? "applied" : "dry-run; rolled back",
      accountsCreated: accountCreates.length,
      inventoryRowsCreated: inventoryCreates.length,
      draftAdjustmentsPrepared,
      existingSetupAdjustments,
      ingredients: [...TARGETS.keys()],
      minimumStock: MIN_STOCK,
      requestedOpeningQuantityPerIngredient: OPENING_QTY,
      existingIngredientRowsChecked: existingForOpening.length,
      existingSharedGrniPreserved: true,
      historicalEntriesModified: 0,
      liveStockOrLedgerPosted: 0,
    }, null, 2) + "\n");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    process.stderr.write(`Inventory branch setup failed safely: ${safeError(error)}\n`);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

void main().catch(async error => {
  process.stderr.write(`Inventory branch setup could not start safely: ${safeError(error)}\n`);
  process.exitCode = 1;
  await pool.end().catch(() => undefined);
});
