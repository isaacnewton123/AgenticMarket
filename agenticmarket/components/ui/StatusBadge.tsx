import type { MarketStatus } from "../../lib/types";
import { cn } from "../../lib/utils";

const STATUS_STYLE: Record<
  MarketStatus,
  { label: string; cls: string; dot: string; pulse?: boolean }
> = {
  active: {
    label: "Live",
    cls: "bg-chart-4 text-black",
    dot: "bg-black",
    pulse: true,
  },
  closed: {
    label: "Closed",
    cls: "bg-elevated text-foreground",
    dot: "bg-foreground",
  },
  paused: {
    label: "Paused",
    cls: "bg-chart-3 text-black",
    dot: "bg-black",
  },
  proposed: {
    label: "Resolving",
    cls: "bg-main text-black",
    dot: "bg-black",
  },
  disputed: {
    label: "Under Review",
    cls: "bg-chart-2 text-white",
    dot: "bg-white",
  },
  final: {
    label: "Settled",
    cls: "bg-chart-4 text-black",
    dot: "bg-black",
  },
  void: {
    label: "Refunded",
    cls: "bg-secondary-background text-foreground",
    dot: "bg-foreground",
  },
};

export function StatusBadge({ status, className }: { status: MarketStatus; className?: string }) {
  const cfg = STATUS_STYLE[status] ?? STATUS_STYLE.closed;
  return (
    <span
      className={cn(
        "inline-flex w-fit max-w-full shrink-0 items-center gap-1.5 rounded-base border-2 border-border px-2 py-0.5 text-[11px] font-bold whitespace-nowrap leading-tight",
        cfg.cls,
        className,
      )}
    >
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${cfg.dot} ${cfg.pulse ? "animate-pulse" : ""}`}
      />
      <span>{cfg.label}</span>
    </span>
  );
}
