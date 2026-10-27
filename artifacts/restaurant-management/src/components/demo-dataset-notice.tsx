import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useStaffAuth } from "@/context/auth-context";

/** Reads the explicit dataset marker; never infers "demo" from development mode. */
export function DemoDatasetNotice() {
  const { staff } = useStaffAuth();
  const { data, isError } = useQuery({
    queryKey: ["demo-dataset-label", staff?.id],
    queryFn: () => api.config.demoDataset(),
    enabled: Boolean(staff),
    staleTime: 60_000,
  });
  if (isError && !data) return (
    <div role="alert" className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-xs text-amber-950">
      Dataset identification could not be checked. Please reload before presenting financial results.
    </div>
  );
  if (!data?.isDemo) return null;
  const label = data.label ?? "DEMO DATA — NOT REAL BUSINESS PERFORMANCE";
  return (
    <div role="note" className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-xs font-semibold text-amber-950">
      {label}
      {data.from && data.to && <span className="ml-2 font-normal">History: {data.from} to {data.to}</span>}
    </div>
  );
}
