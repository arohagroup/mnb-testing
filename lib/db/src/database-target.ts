export function databaseTarget(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (!url.hostname || !url.pathname || url.pathname === "/") return undefined;
    return [
      url.hostname.toLowerCase(),
      url.port || "5432",
      decodeURIComponent(url.pathname),
    ].join(":");
  } catch {
    return undefined;
  }
}

export function assertIsolatedDatabaseTarget(
  testUrl: string | undefined,
  comparisonUrls: Array<string | undefined>,
): void {
  const testTarget = databaseTarget(testUrl);
  if (!testTarget) {
    throw new Error("API test mode requires a valid isolated database target.");
  }

  const comparableTargets = comparisonUrls
    .map(databaseTarget)
    .filter((target): target is string => Boolean(target));
  if (comparableTargets.length === 0) {
    throw new Error("Cannot verify that the API test database is isolated from the app database.");
  }
  if (comparableTargets.includes(testTarget)) {
    throw new Error("API test database matches an app, production, or backup database; write testing is blocked.");
  }
}

export function isIsolatedDatabaseTarget(
  testUrl: string | undefined,
  comparisonUrls: Array<string | undefined>,
): boolean {
  try {
    assertIsolatedDatabaseTarget(testUrl, comparisonUrls);
    return true;
  } catch {
    return false;
  }
}
