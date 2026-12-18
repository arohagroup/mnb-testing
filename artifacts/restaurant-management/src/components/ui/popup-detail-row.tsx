import { useState, type ReactNode } from "react";
import { Columns3, Rows3 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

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
 * A compact metadata panel for detail popups.
 * Fields wrap into responsive rows by default; users can switch to a
 * horizontally scrollable single row when they prefer the spreadsheet view.
 */
export function PopupDetailRow({ fields, ariaLabel, className }: PopupDetailRowProps) {
  const [isWrapped, setIsWrapped] = useState(true);

  return (
    <div
      role="region"
      aria-label={ariaLabel}
      className={cn("popup-detail-row min-w-0 max-w-full w-full rounded-xl border border-border/70 bg-background", className)}
    >
      <div className="flex justify-end border-b border-border/70 px-1 py-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          aria-label={isWrapped ? "Show fields in one row" : "Wrap fields into multiple rows"}
          title={isWrapped ? "Show fields in one row" : "Wrap fields into multiple rows"}
          aria-pressed={!isWrapped}
          onClick={() => setIsWrapped(current => !current)}
        >
          {isWrapped
            ? <Columns3 aria-hidden="true" className="h-4 w-4" />
            : <Rows3 aria-hidden="true" className="h-4 w-4" />}
        </Button>
      </div>
      <div
        data-testid="popup-detail-fields"
        tabIndex={0}
        onWheel={event => {
          if (isWrapped) return;
          const strip = event.currentTarget;
          if (strip.scrollWidth <= strip.clientWidth) return;
          const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
          if (delta === 0) return;
          event.preventDefault();
          event.stopPropagation();
          strip.scrollLeft += delta;
        }}
        className={cn(
          "min-w-0 max-w-full overscroll-x-contain overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        )}
      >
        <dl
          className={cn(
            isWrapped
              ? "grid divide-y divide-border/70 sm:divide-y-0"
              : "flex w-max min-w-full divide-x divide-border/70",
          )}
          style={isWrapped ? { gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 11rem), 1fr))" } : undefined}
        >
          {fields.map(({ label, value, valueClassName }, index) => (
            <div
              key={`${label}-${index}`}
              className={cn(
                isWrapped
                  ? "min-w-0 px-3 py-2.5 even:bg-muted/10"
                  : "min-w-[11rem] max-w-[18rem] flex-1 px-3 py-2.5 even:bg-muted/10",
              )}
            >
              <dt className="break-words text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                {label}
              </dt>
              <dd
                className={cn(
                  "mt-1 block text-sm font-semibold text-foreground",
                  isWrapped ? "break-words" : "truncate whitespace-nowrap",
                  valueClassName,
                )}
                title={typeof value === "string" || typeof value === "number" ? String(value) : undefined}
              >
                {value ?? "—"}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
