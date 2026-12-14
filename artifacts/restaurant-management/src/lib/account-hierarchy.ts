// Shared helpers for the stored four-level Chart of Accounts:
// Level 1 class → Level 2 group → Level 3 account head → Level 4 posting account.

export const MAX_ACCOUNT_LEVEL = 4;
export const LEVEL_NAMES: Record<number, string> = { 1: "Class", 2: "Group", 3: "Account Head", 4: "Posting" };

/** Digits each level shares with its parent: 1xxxxx → 11xxxx → 1101xx → 110101. */
const LEVEL_PREFIX_LENGTH: Record<number, number> = { 1: 1, 2: 2, 3: 4, 4: 6 };

/** Six-digit code rule for a level, mirroring the API: parent prefix, own digits, trailing zeros. */
export function accountCodeProblem(code: string, level: number, parentCode?: string | null): string | null {
  if (!/^\d{6}$/.test(code)) return "Codes must have exactly 6 digits.";
  const significant = LEVEL_PREFIX_LENGTH[level];
  if (!significant) return "Accounts can only be placed on levels 1 to 4.";
  const own = code.slice(level === 1 ? 0 : LEVEL_PREFIX_LENGTH[level - 1], significant);
  if (!/[1-9]/.test(own) || !/^0*$/.test(code.slice(significant))) {
    return level < 4
      ? `Level ${level} codes end in ${"0".repeat(6 - significant)} (for example ${level === 1 ? "100000" : level === 2 ? "110000" : "110100"}).`
      : "Level 4 codes must not end in 00 (for example 110101).";
  }
  if (parentCode && level > 1) {
    const prefix = parentCode.slice(0, LEVEL_PREFIX_LENGTH[level - 1]);
    if (!code.startsWith(prefix)) return `Codes under ${parentCode} must start with ${prefix}.`;
  }
  return null;
}

export type AccountNode = {
  account: any;
  children: AccountNode[];
  /** Number of posting accounts below this node (all levels). */
  postingCount: number;
};

export const accountParentId = (account: any): string | null =>
  (account?.parentId ?? account?.parent_id ?? null) ? String(account.parentId ?? account.parent_id) : null;

export const isGroupNode = (account: any) => Boolean(account?.is_group_account ?? account?.isGroupAccount);

/** Group nodes have generated internal codes; show only the stored legacy code for posting accounts. */
export const existingCodeLabel = (account: any) => isGroupNode(account) ? "" : String(account?.code ?? "");

export const newCodeLabel = (account: any) => String(account?.new_code ?? account?.newCode ?? "");

/** "110000 — Cash In Hand" once migrated; falls back to the legacy code. */
export function accountDisplayLabel(account: any) {
  const code = newCodeLabel(account) || String(account?.code ?? "");
  return code ? `${code} — ${account?.name ?? ""}` : String(account?.name ?? "");
}

const sortValue = (account: any) => {
  const order = Number(account?.display_order ?? account?.displayOrder);
  return Number.isFinite(order) && order > 0 ? order : Number.MAX_SAFE_INTEGER;
};

export function compareAccounts(a: any, b: any) {
  return sortValue(a) - sortValue(b) ||
    (newCodeLabel(a) || String(a.code ?? "")).localeCompare(newCodeLabel(b) || String(b.code ?? "")) ||
    String(a.name ?? "").localeCompare(String(b.name ?? ""));
}

/** Build the stored parent/child tree. Accounts whose parent is missing become roots. */
export function buildAccountTree(accounts: any[]): AccountNode[] {
  const ids = new Set(accounts.map(account => String(account.id)));
  const childrenOf = new Map<string, any[]>();
  const roots: any[] = [];
  for (const account of accounts) {
    const parentId = accountParentId(account);
    if (parentId && ids.has(parentId) && parentId !== String(account.id)) {
      childrenOf.set(parentId, [...(childrenOf.get(parentId) ?? []), account]);
    } else {
      roots.push(account);
    }
  }
  const visit = (account: any, seen: Set<string>): AccountNode => {
    const id = String(account.id);
    const nextSeen = new Set(seen).add(id);
    const children = (childrenOf.get(id) ?? [])
      .filter(child => !nextSeen.has(String(child.id)))
      .sort(compareAccounts)
      .map(child => visit(child, nextSeen));
    const postingCount = children.reduce((sum, child) => sum + child.postingCount, 0) + (isGroupNode(account) ? 0 : 1);
    return { account, children, postingCount };
  };
  return roots.sort(compareAccounts).map(root => visit(root, new Set()));
}

/**
 * Keep the hierarchy while filtering: a node stays when it matches or any
 * descendant matches. Matching groups keep all their children.
 */
export function filterAccountTree(nodes: AccountNode[], matches: (account: any) => boolean): AccountNode[] {
  const result: AccountNode[] = [];
  for (const node of nodes) {
    if (matches(node.account)) {
      result.push(node);
      continue;
    }
    const children = filterAccountTree(node.children, matches);
    if (children.length) {
      result.push({ ...node, children, postingCount: children.reduce((sum, child) => sum + child.postingCount, 0) });
    }
  }
  return result;
}

export function flattenTree(nodes: AccountNode[]): any[] {
  return nodes.flatMap(node => [node.account, ...flattenTree(node.children)]);
}

/** Group report rows (posting accounts) into Category → Classification. */
export type ReportGroup<T> = {
  key: string;
  name: string;
  code: string;
  classifications: Array<{ key: string; name: string; code: string; rows: T[] }>;
  rows: T[];
};

export function groupReportRows<T extends Record<string, any>>(rows: T[], typeOrder: string[] = []): ReportGroup<T>[] {
  const categories = new Map<string, ReportGroup<T> & { order: number }>();
  for (const row of rows) {
    const categoryName = String(row.category_name ?? row.type ?? "Unassigned");
    // Calculated rows (e.g. unclosed P&L) carry only a category name; attach them to the stored group.
    const namedMatch = row.category_id ? undefined
      : rows.find(other => other.category_id && String(other.category_name) === categoryName)?.category_id;
    const categoryKey = String(row.category_id ?? namedMatch ?? `type:${categoryName}`);
    const typeIndex = typeOrder.indexOf(String(row.type ?? categoryName));
    const order = Number(row.category_order ?? (typeIndex >= 0 ? typeIndex + 1 : 99));
    if (!categories.has(categoryKey)) {
      categories.set(categoryKey, {
        key: categoryKey, name: categoryName, code: String(row.category_code ?? ""),
        classifications: [], rows: [], order,
      });
    }
    const category = categories.get(categoryKey)!;
    category.rows.push(row);
    const classificationName = String(row.classification_group_name ?? row.classification ?? "Unclassified");
    const classificationKey = String(row.classification_group_id ?? `${categoryKey}:${classificationName}`);
    let classification = category.classifications.find(item => item.key === classificationKey);
    if (!classification) {
      classification = { key: classificationKey, name: classificationName, code: String(row.classification_group_code ?? ""), rows: [] };
      (classification as any).order = Number(row.classification_order ?? 99);
      category.classifications.push(classification);
    }
    classification.rows.push(row);
  }
  return [...categories.values()]
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
    .map(category => ({
      ...category,
      classifications: category.classifications
        .sort((a: any, b: any) => a.order - b.order || a.name.localeCompare(b.name))
        .map(item => ({ ...item, rows: [...item.rows].sort(compareAccounts) })),
    }));
}
