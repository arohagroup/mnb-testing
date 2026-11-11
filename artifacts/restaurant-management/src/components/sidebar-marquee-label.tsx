import { useEffect, useRef, useState, type CSSProperties } from "react";

export function SidebarMarqueeLabel({ label }: { label: string }) {
  const containerRef = useRef<HTMLSpanElement>(null);
  const fullLabelRef = useRef<HTMLSpanElement>(null);
  const [overflowDistance, setOverflowDistance] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    const fullLabel = fullLabelRef.current;
    if (!container || !fullLabel) return;

    let pendingFrame: number | null = null;
    const scheduleMeasurement = () => {
      if (pendingFrame !== null) return;
      // Do not change React/DOM state during ResizeObserver's delivery phase:
      // a layout change there can trigger a browser resize-observer loop error.
      pendingFrame = window.requestAnimationFrame(() => {
        pendingFrame = null;
        const nextDistance = Math.max(0, fullLabel.scrollWidth - container.clientWidth);
        setOverflowDistance(current => current === nextDistance ? current : nextDistance);
      });
    };

    scheduleMeasurement();
    const observer = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(scheduleMeasurement)
      : null;
    observer?.observe(container);
    observer?.observe(fullLabel);
    window.addEventListener("resize", scheduleMeasurement);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", scheduleMeasurement);
      if (pendingFrame !== null) window.cancelAnimationFrame(pendingFrame);
    };
  }, [label]);

  return (
    <span
      ref={containerRef}
      className="sidebar-marquee relative flex-1 min-w-0 overflow-hidden whitespace-nowrap text-xs"
      data-overflow={overflowDistance > 0 ? "true" : undefined}
      title={label}
      style={{ "--sidebar-marquee-distance": `${overflowDistance}px` } as CSSProperties}
    >
      <span className="sidebar-marquee-static block truncate">{label}</span>
      <span ref={fullLabelRef} aria-hidden="true" className="sidebar-marquee-content absolute left-0 top-0 w-max whitespace-nowrap">{label}</span>
    </span>
  );
}
