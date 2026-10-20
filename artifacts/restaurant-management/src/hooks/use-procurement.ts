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

/** Invalidate every workspace view plus payable and vendor payment data. */
export function useInvalidateProcurement() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["/api/procurement/workspace"] }),
      qc.invalidateQueries({ queryKey: ["accounts-payable"] }),
      qc.invalidateQueries({ queryKey: ["vendor-payments"] }),
      qc.invalidateQueries({ queryKey: ["purchase-entries"] }),
      qc.invalidateQueries({ queryKey: ["purchase-orders"] }),
      qc.invalidateQueries({
        predicate: q => /payable|vendor-?payment|vendorpayment/i.test(JSON.stringify(q.queryKey)),
      }),
    ]);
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
