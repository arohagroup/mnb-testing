export const RESTAURANT_OUTLETS = [
  "Hoora",
  "Muharraq",
  "Juffair",
  "Isa Town",
  "Zallaq",
  "Riffa",
  "Nuwaidrat",
  "Budaiya",
] as const;

export type RestaurantOutlet = (typeof RESTAURANT_OUTLETS)[number];

/**
 * Some historic records predate the canonical outlet names used for staff
 * access. Only explicitly recognized aliases are included in an outlet scope.
 */
const OUTLET_RECORD_ALIASES: Record<string, readonly string[]> = {
  Hoora: ["Hoora"],
  Muharraq: ["Muharraq", "Muharraq Souq"],
  Juffair: ["Juffair", "Juffair Square"],
  "Isa Town": ["Isa Town"],
  Zallaq: ["Zallaq"],
  Riffa: ["Riffa", "Riffa Views"],
  Nuwaidrat: ["Nuwaidrat"],
  Budaiya: ["Budaiya"],
  // Existing staff assignments and historical records keep their original label;
  // it is not known to be an alias of Budaiya.
  "Mohammed Noor Bukhari Restaurant": ["Mohammed Noor Bukhari Restaurant"],
};

export function recordBranchesForOutlets(outlets: readonly string[]): string[] {
  return [...new Set(outlets.flatMap((outlet) => OUTLET_RECORD_ALIASES[outlet] ?? [outlet]))];
}

export function expenseBranchesForOutlets(outlets: readonly string[]): string[] {
  return recordBranchesForOutlets(outlets);
}