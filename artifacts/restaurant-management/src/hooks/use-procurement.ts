import { useQueryClient } from "@tanstack/react-query";
import {
  getGetProcurementWorkspaceQueryKey,
  useChangePurchaseCreditStatus,
  useCreatePurchaseCredit,
  useGetProcurementWorkspace,
  useUpdatePurchaseCredit,
  type GetProcurementWorkspaceView,
} from "@workspace/api-client-react";

export function useWorkspace(view: GetProcurementWorkspaceView) {
  return useGetProcurementWorkspace(
    { view },
    { query: { queryKey: getGetProcurementWorkspaceQueryKey({ view }), refetchInterval: 30_000, refetchOnWindowFocus: true } },
  );
}

/** Credits can affect invoices, stock review, AP, journals and every finance report. */
export function useInvalidateProcurement() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

export function useCreditMutations() {
  const invalidate = useInvalidateProcurement();
  const opts = { mutation: { onSuccess: () => invalidate() } };
  return {
    create: useCreatePurchaseCredit(opts),
    update: useUpdatePurchaseCredit(opts),
    changeStatus: useChangePurchaseCreditStatus(opts),
  };
}
