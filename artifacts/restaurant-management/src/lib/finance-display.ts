const internalCorrectionCreator = "Replit Agent (user-confirmed correction)";

export function formatFinanceCreator(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "—";
  return value.trim() === internalCorrectionCreator ? "System" : value;
}
