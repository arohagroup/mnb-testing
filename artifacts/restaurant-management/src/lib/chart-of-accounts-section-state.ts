export const CHART_OF_ACCOUNTS_PATH = "/finance/chart-of-accounts";

export const CHART_OF_ACCOUNTS_SECTION_KEYS = {
  posReadiness: "chart-of-accounts:pos-readiness",
  mappings: "chart-of-accounts:finance-mappings",
  postingReview: "chart-of-accounts:posting-review",
} as const;

export function isSectionExpanded(key: string): boolean {
  try {
    return typeof window !== "undefined" && window.sessionStorage.getItem(key) === "expanded";
  } catch {
    return false;
  }
}

export function setSectionExpanded(key: string, expanded: boolean): void {
  try {
    if (typeof window === "undefined") return;
    if (expanded) window.sessionStorage.setItem(key, "expanded");
    else window.sessionStorage.removeItem(key);
  } catch {
    // Keep the current in-memory toggle usable when storage is unavailable.
  }
}

export function shouldResetSectionState(previousPath: string, nextPath: string): boolean {
  const normalizePath = (path: string) => path.split("?")[0].replace(/\/$/, "") || "/";
  return normalizePath(previousPath) === CHART_OF_ACCOUNTS_PATH &&
    normalizePath(nextPath) !== CHART_OF_ACCOUNTS_PATH;
}

export function clearChartOfAccountsSectionState(): void {
  for (const key of Object.values(CHART_OF_ACCOUNTS_SECTION_KEYS)) {
    try {
      if (typeof window !== "undefined") window.sessionStorage.removeItem(key);
    } catch {
      // Leaving the page should not fail if browser storage is unavailable.
    }
  }
}
