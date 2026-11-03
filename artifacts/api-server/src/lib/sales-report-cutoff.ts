export const SALES_REPORT_START_DATE = "2026-11-03";

export function getSalesReportStartDate(requestedFrom: string): string {
  return requestedFrom < SALES_REPORT_START_DATE
    ? SALES_REPORT_START_DATE
    : requestedFrom;
}
