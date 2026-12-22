import { ChevronRight } from "lucide-react";

interface NavigationContextBreadcrumbProps {
  destination: string;
  testId?: string;
}

export function NavigationContextBreadcrumb({
  destination,
  testId = "navigation-context-breadcrumb",
}: NavigationContextBreadcrumbProps) {
  const origin = new URLSearchParams(window.location.search).get("from");
  const mainModule = origin === "account-activity" || origin === "receipt-voucher"
    ? "Accounts & Finance"
    : origin === "all-vendors"
      ? "Purchase"
      : null;

  if (!mainModule) return null;

  return (
    <nav
      aria-label="Navigation path"
      data-testid={testId}
      className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
    >
      <span>{mainModule}</span>
      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
      <span aria-current="page" className="text-foreground">{destination}</span>
    </nav>
  );
}
