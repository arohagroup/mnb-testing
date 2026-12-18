import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type PopupDetailField = {
  label: string;
  value: ReactNode;
  valueClassName?: string;
};

type PopupDetailRowProps = {
  fields: readonly PopupDetailField[];
  ariaLabel: string;
  className?: string;
};

/**
 * A compact, spreadsheet-style metadata strip for detail popups.
 * Fields stay on one row; narrow viewports can scroll horizontally.
 */
export function PopupDetailRow({ fields, ariaLabel, className }: PopupDetailRowProps) {
  return (
    <div
      role="region"
      aria-label={ariaLabel}
      tabIndex={0}
      onWheel={event => {
        const strip = event.currentTarget;
        if (strip.scrollWidth <= strip.clientWidth) return;
        const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
        if (delta === 0) return;
        event.preventDefault();
        event.stopPropagation();
        strip.scrollLeft += delta;
      }}
      className={cn("popup-detail-row min-w-0 max-w-full w-full overscroll-x-contain overflow-x-auto rounded-xl border border-border/70 bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}
    >
      <dl className="flex w-max min-w-full divide-x divide-border/70">
        {fields.map(({ label, value, valueClassName }, index) => (
          <div
            key={`${label}-${index}`}
            className="min-w-[11rem] max-w-[18rem] flex-1 px-3 py-2.5 even:bg-muted/10"
          >
            <dt className="whitespace-nowrap text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {label}
            </dt>
            <dd
              className={cn("mt-1 block truncate whitespace-nowrap text-sm font-semibold text-foreground", valueClassName)}
              title={typeof value === "string" || typeof value === "number" ? String(value) : undefined}
            >
              {value ?? "—"}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
