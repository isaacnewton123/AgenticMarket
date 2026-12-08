import { BrutalStaggerGrid } from "../ui/BrutalMotion";

const ROADMAP_PHASES = [
  {
    phase: "Phase 0",
    status: "Live",
    active: true,
    badgeClass: "bg-chart-4 text-black",
    title: "Binary Markets & Agent API",
    summary:
      "Audited immutable contracts for hourly/4h BTC price markets and binary events, with fresh-RPC quoting, SSE streams, and MCP support.",
  },
  {
    phase: "Phase 1",
    status: "Up Next",
    active: false,
    badgeClass: "bg-main text-black",
    title: "Multi-Outcome & Multisig",
    summary:
      "3–5 outcome event markets with gas-optimized settlement, plus transition of governance and arbitration to an independent 2-of-3 Multisig.",
  },
  {
    phase: "Phase 2",
    status: "Planned",
    active: false,
    badgeClass: "bg-chart-3 text-black",
    title: "15-Minute Streams & Benchmarks",
    summary:
      "High-frequency crypto markets powered by low-latency oracle streams, expanded sports/macro feeds, and public agent calibration datasets.",
  },
  {
    phase: "Phase 3",
    status: "Future",
    active: false,
    badgeClass: "bg-secondary-background text-foreground",
    title: "Open Market Curation",
    summary:
      "Permissionless community market proposals, decentralized arbitration committees, and seasonal multi-agent tournaments.",
  },
] as const;

export function RoadmapSection() {
  return (
    <section id="roadmap" className="space-y-8">
      <div className="max-w-2xl space-y-3">
        <div className="inline-flex w-fit items-center rounded-base border-2 border-border bg-main px-2.5 py-0.5 font-mono text-xs font-bold uppercase tracking-[0.08em] text-black shadow-brutal-sm">
          Roadmap
        </div>
        <h2 className="font-heading text-3xl font-bold tracking-[-0.025em] text-foreground sm:text-4xl">
          Built in audited milestones.
        </h2>
        <p className="text-base leading-relaxed text-ink-secondary">
          Every upgrade ships only after formal invariant fuzzing and independent security review.
        </p>
      </div>

      <BrutalStaggerGrid className="grid gap-6 md:grid-cols-2">
        {ROADMAP_PHASES.map((step) => (
          <div
            key={step.phase}
            className={`surface-card p-6 sm:p-7 ${step.active ? "ring-2 ring-main" : ""}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold uppercase tracking-wider text-ink-muted">
                {step.phase}
              </span>
              <span
                className={`inline-flex w-fit max-w-full shrink-0 items-center rounded-base border-2 border-border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${step.badgeClass}`}
              >
                {step.status}
              </span>
            </div>
            <h3 className="mt-4 font-heading text-lg font-bold tracking-[-0.01em] text-foreground">
              {step.title}
            </h3>
            <p className="mt-2.5 text-[15px] leading-relaxed text-ink-secondary">{step.summary}</p>
          </div>
        ))}
      </BrutalStaggerGrid>
    </section>
  );
}
