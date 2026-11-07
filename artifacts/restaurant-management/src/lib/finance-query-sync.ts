import type { QueryClient } from "@tanstack/react-query";

const FINANCE_POSTING_QUERY_KEYS = [
  ["accounts"],
  ["accounts-receivable"],
  ["accounts-payable"],
  ["/api/finance/opening-balances"],
  ["invoice-receipts"],
  ["invoices"],
  ["finance-posting-events"],
  ["journal-entries"],
  ["journal-register"],
  ["general-ledger"],
  ["trial-balance"],
  ["balance-sheet"],
  ["pnl"],
] as const;

const CHANNEL_NAME = "restaurant-finance-posting-updates";
const POSTING_UPDATED_MESSAGE = "posting-updated";
let financePostingChannel: BroadcastChannel | null = null;

function getFinancePostingChannel() {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  financePostingChannel ??= new BroadcastChannel(CHANNEL_NAME);
  return financePostingChannel;
}

export async function refreshFinancePostingQueries(queryClient: QueryClient) {
  await Promise.all(
    FINANCE_POSTING_QUERY_KEYS.map(queryKey =>
      queryClient.invalidateQueries({ queryKey, refetchType: "all" }),
    ),
  );
}

export function broadcastFinancePostingUpdate() {
  getFinancePostingChannel()?.postMessage({ type: POSTING_UPDATED_MESSAGE });
}

export function listenForFinancePostingUpdates(
  onPostingUpdate: () => void,
) {
  const channel = getFinancePostingChannel();
  if (!channel) return () => undefined;

  const handleMessage = (event: MessageEvent<{ type?: unknown }>) => {
    if (event.data?.type === POSTING_UPDATED_MESSAGE) onPostingUpdate();
  };
  channel.addEventListener("message", handleMessage);
  return () => channel.removeEventListener("message", handleMessage);
}
