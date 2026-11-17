import { afterEach, describe, expect, it } from "vitest";
import {
  CHART_OF_ACCOUNTS_PATH,
  CHART_OF_ACCOUNTS_SECTION_KEYS,
  clearChartOfAccountsSectionState,
  isSectionExpanded,
  setSectionExpanded,
  shouldResetSectionState,
} from "./chart-of-accounts-section-state";

describe("Chart of Accounts section state", () => {
  afterEach(() => {
    clearChartOfAccountsSectionState();
  });

  it("starts minimized and retains an expanded choice in the current tab", () => {
    const key = CHART_OF_ACCOUNTS_SECTION_KEYS.mappings;
    expect(isSectionExpanded(key)).toBe(false);
    setSectionExpanded(key, true);
    expect(isSectionExpanded(key)).toBe(true);
    setSectionExpanded(key, false);
    expect(isSectionExpanded(key)).toBe(false);
  });

  it("resets expanded state only when navigating away from Chart of Accounts", () => {
    expect(shouldResetSectionState(CHART_OF_ACCOUNTS_PATH, "/finance/general-ledger")).toBe(true);
    expect(shouldResetSectionState(CHART_OF_ACCOUNTS_PATH, `${CHART_OF_ACCOUNTS_PATH}?tab=accounts`)).toBe(false);
    expect(shouldResetSectionState("/finance/general-ledger", CHART_OF_ACCOUNTS_PATH)).toBe(false);
  });
});
