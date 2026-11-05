import { convertQuantity } from "./inventory-posting";

type QueryClient = {
  query: (text: string, values?: any[]) => Promise<{ rows: any[] }>;
};

const norm = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const isPackageUnit = (unit: unknown) => ["car", "carton", "cartons"].includes(norm(unit));
const isLiterUnit = (unit: unknown) => ["l", "liter", "liters", "litre", "litres"].includes(norm(unit));

async function litersPerPackage(client: QueryClient, itemName: string, packageUnit: string, branch: string) {
  const { rows } = await client.query(
    `SELECT inventory_unit,receiving_unit,factor FROM inventory_item_unit_conversions
     WHERE item_key=$1 AND branch_key=$2 AND is_active=TRUE
       AND (
         (inventory_unit_key=$3 AND receiving_unit_key=ANY($4::text[]))
         OR (receiving_unit_key=$3 AND inventory_unit_key=ANY($4::text[]))
       )
     ORDER BY updated_at DESC LIMIT 1`,
    [norm(itemName), norm(branch), norm(packageUnit), ["l", "liter", "liters", "litre", "litres"]],
  );
  const factor = Number(rows[0]?.factor);
  if (!Number.isFinite(factor) || factor <= 0) return undefined;
  const inventoryIsPackage = norm(rows[0].inventory_unit) === norm(packageUnit);
  return inventoryIsPackage ? 1 / factor : factor;
}

/** Converts a sending branch's stock-unit quantity into the receiving branch's stock unit. */
export async function resolveStockUnitFactor(
  client: QueryClient,
  itemName: string,
  inventoryUnit: string,
  sourceUnit: string,
  sourceBranch: string,
  destinationBranch: string,
) {
  const sourceIsPackage = isPackageUnit(sourceUnit);
  const destinationIsPackage = isPackageUnit(inventoryUnit);
  if (sourceIsPackage || destinationIsPackage) {
    const sourceLiters = sourceIsPackage
      ? await litersPerPackage(client, itemName, sourceUnit, sourceBranch)
      : undefined;
    const destinationLiters = destinationIsPackage
      ? await litersPerPackage(client, itemName, inventoryUnit, destinationBranch)
      : undefined;
    if (sourceIsPackage && destinationIsPackage && sourceLiters && destinationLiters) {
      return { factor: sourceLiters / destinationLiters, mappingId: undefined };
    }
    if (sourceIsPackage && isLiterUnit(inventoryUnit) && sourceLiters) {
      return { factor: sourceLiters, mappingId: undefined };
    }
    if (isLiterUnit(sourceUnit) && destinationIsPackage && destinationLiters) {
      return { factor: 1 / destinationLiters, mappingId: undefined };
    }
    return undefined;
  }
  const standardFactor = convertQuantity(1, sourceUnit, inventoryUnit);
  if (standardFactor !== undefined) return { factor: standardFactor, mappingId: undefined };
  const { rows } = await client.query(
    `SELECT id,factor FROM inventory_item_unit_conversions
     WHERE item_key=$1 AND inventory_unit_key=$2 AND receiving_unit_key=$3
       AND branch_key=$4 AND is_active=TRUE`,
    [norm(itemName), norm(inventoryUnit), norm(sourceUnit), norm(destinationBranch)],
  );
  const factor = Number(rows[0]?.factor);
  if (!Number.isFinite(factor) || factor <= 0) return undefined;
  return { factor, mappingId: String(rows[0].id) };
}
