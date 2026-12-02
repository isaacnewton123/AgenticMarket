import type { MarketStatus } from "../../lib/types";

const STATUS_STYLE: Record<
  MarketStatus,
  { label: string; cls: string; dot: string; pulse?: boolean }
> = {
  active: {
    label: "Live",
    cls: "bg-up-soft text-up border-up/30",
    dot: "bg-up",
    pulse: true,
  },
  closed: {
    label: "Closed",
    cls: "bg-elevated text-ink-secondary border-hairline",
    dot: "bg-ink-muted",
  },
  paused: {
    label: "Paused",
    cls: "bg-accent/15 text-accent border-accent/30",
    dot: "bg-accent",
  },
  proposed: {
    label: "Resolving",
    cls: "bg-info/15 text-info border-info/30",
    dot: "bg-info",
  },
  disputed: {
    label: "Under Review",
    cls: "bg-down-soft text-down border-down/30",
    dot: "bg-down",
  },
  final: {
    label: "Settled",
    cls: "bg-up-soft text-up border-up/30",
    dot: "bg-up",
  },
  void: {
    label: "Refunded",
    cls: "bg-elevated text-ink-secondary border-hairline",
    dot: "bg-ink-muted",
  },
};

export function StatusBadge({ status }: { status: MarketStatus }) {
  const cfg = STATUS_STYLE[status] ?? STATUS_STYLE.closed;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cfg.cls}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot} ${cfg.pulse ? "animate-pulse" : ""}`} />
      {cfg.label}
    </span>
  );
}
