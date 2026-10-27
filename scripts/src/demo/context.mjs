import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { identifier } from "./database.mjs";
export const actor = { id: "DEMO-DATASET-ADMIN", name: "DEMO dataset administrator" };
export const money = n => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
export const openingDate = "2025-09-30";
export const startDate = "2025-10-01";
export const endDate = "2026-10-27";
export const materials = [
  { key: "rice", name: "DEMO Basmati Rice", unit: "kg", cost: 1, category: "Raw Materials" },
  { key: "chicken", name: "DEMO Chicken", unit: "kg", cost: 2, category: "Raw Materials" },
  { key: "oil", name: "DEMO Cooking Oil", unit: "l", cost: 2, category: "Raw Materials" },
  { key: "spice", name: "DEMO Spice Blend", unit: "kg", cost: 4, category: "Raw Materials" },
  { key: "base", name: "DEMO Cooked Rice Base", unit: "kg", cost: 1.3, category: "Semi-Finished" },
  { key: "pack", name: "DEMO Packaged Chicken Meal", unit: "pcs", cost: 0.81, category: "Finished Goods" },
];
export const dishes = [
  { key: "bukhari", name: "DEMO Chicken Bukhari", price: 4, ingredients: { chicken: .4, rice: .32, oil: .06, spice: .02 } },
  { key: "biryani", name: "DEMO Chicken Biryani", price: 5, ingredients: { chicken: .5, rice: .4, oil: .075, spice: .025 } },
  { key: "vegetable", name: "DEMO Vegetable Rice", price: 3, ingredients: { base: .6, oil: .05, spice: .03 } },
];
export const itemId = (branch, key) => `DEMO-ITEM-${branch.id}-${key}`;
export async function context(client, engine) {
  const schema = JSON.parse(await readFile("generated-artifacts/demo-reset/schema.json", "utf8"));
  const definitions = new Map(schema.columns.map(c => [`${c.table_name}.${c.column_name}`, c]));
  const ctx = { client, engine, maps: {}, bank: {}, counts: {}, materials, dishes };
  ctx.insert = async (table, row) => {
    const entries = Object.entries(row);
    for (const [column] of entries) assert(definitions.has(`${table}.${column}`), `Unknown ${table}.${column}`);
    const values = entries.map(([col, value]) => definitions.get(`${table}.${col}`).data_type === "jsonb" ? JSON.stringify(value) : value);
    const result = await client.query(`INSERT INTO ${identifier(table)} (${entries.map(([col]) => identifier(col)).join(",")})
      VALUES (${entries.map((_, i) => `$${i + 1}`).join(",")}) RETURNING *`, values);
    ctx.counts[table] = (ctx.counts[table] ?? 0) + 1;
    return result.rows[0];
  };
  ctx.post = async (type, sourceId, event, date, branch, lines, payload = {}) => {
    const result = await engine.createFinancePostingEvent(client, {
      sourceType: type, sourceId: String(sourceId), eventType: event, date, branch: branch.name,
      description: `DEMO ${type} ${sourceId} ${event}`, createdBy: actor.name,
      sourcePayload: { ...payload, isDemo: true, dataset: "RMS development demonstration", branch: branch.name },
      lines,
    }, actor);
    assert.equal(result.status, "Posted", `${type} ${sourceId}: ${result.reason}`);
    return result;
  };
  ctx.move = async (type, sourceId, event, date, branch, lines) => {
    const results = await engine.postInventoryMovement(client, {
      sourceType: type, sourceId: String(sourceId), eventType: event, branch: branch.name,
      createdBy: actor.name,
      lines: lines.map(line => {
        const material = materials.find(m => m.key === line.key);
        assert(material);
        return { itemName: material.name, inventoryItemId: itemId(branch, material.key),
          quantity: line.qty, unit: material.unit, unitCost: material.cost };
      }),
    });
    assert(results.length === lines.length && results.every(r => r.status === "Posted"), `Inventory review: ${JSON.stringify(results.filter(r => r.status !== "Posted"))}`);
    await client.query(`UPDATE inventory_transactions SET created_at=$1::date + interval '12 hours', updated_at=$1::date + interval '12 hours'
      WHERE source_type=$2 AND source_id=$3 AND event_type=$4`, [date, type, String(sourceId), event]);
    return results;
  };
  ctx.approve = async (type, row, branch, date, amount, path) => ctx.insert("approvals", {
    id: `DEMO-APR-${type}-${row.id}`, type: type.replaceAll("_", " "), submitted_by: "DEMO preparer",
    submitted_by_id: "DEMO-PREPARER", date, amount, description: `DEMO approved ${row.no ?? row.id} for ${branch.name}`,
    status: "Approved", comment: "Explicitly authorized, isolated demo dataset; not a live business approval.",
    source_type: type, source_id: String(row.id), source_no: row.no ?? String(row.id), source_path: path,
    decided_by_id: actor.id, decided_by: actor.name, decided_at: `${date}T09:00:00Z`,
    created_at: `${date}T08:00:00Z`, updated_at: `${date}T09:00:00Z`,
  });
  return ctx;
}
