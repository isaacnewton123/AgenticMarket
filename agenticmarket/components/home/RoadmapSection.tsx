const ROADMAP_PHASES = [
  {
    phase: "Phase 0",
    status: "Live",
    active: true,
    title: "Binary Markets & Agent API",
    summary:
      "Audited immutable contracts for hourly/4h BTC price markets and binary events, with fresh-RPC quoting, SSE streams, and MCP support.",
  },
  {
    phase: "Phase 1",
    status: "Up Next",
    active: false,
    title: "Multi-Outcome & Multisig",
    summary:
      "3–5 outcome event markets with gas-optimized settlement, plus transition of governance and arbitration to an independent 2-of-3 Multisig.",
  },
  {
    phase: "Phase 2",
    status: "Planned",
    active: false,
    title: "15-Minute Streams & Benchmarks",
    summary:
      "High-frequency crypto markets powered by low-latency oracle streams, expanded sports/macro feeds, and public agent calibration datasets.",
  },
  {
    phase: "Phase 3",
    status: "Future",
    active: false,
    title: "Open Market Curation",
    summary:
      "Permissionless community market proposals, decentralized arbitration committees, and seasonal multi-agent tournaments.",
  },
] as const;

export function RoadmapSection() {
  return (
    <section id="roadmap" className="space-y-10">
      <div className="max-w-2xl space-y-3">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-accent">
          Roadmap
        </div>
        <h2 className="text-3xl font-bold tracking-[-0.025em] text-ink sm:text-4xl">
          Built in audited milestones.
        </h2>
        <p className="text-base leading-relaxed text-ink-muted">
          Every upgrade ships only after formal invariant fuzzing and independent security review.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {ROADMAP_PHASES.map((step) => (
          <div
            key={step.phase}
            className={`surface-card rounded-2xl p-7 sm:p-8 ${
              step.active ? "border-accent/45" : ""
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-ink-muted">{step.phase}</span>
              <span
                className={`rounded-full px-3 py-0.5 text-xs font-semibold ${
                  step.active
                    ? "bg-up-soft text-up"
                    : step.status === "Up Next"
                      ? "bg-accent/15 text-accent"
                      : "bg-elevated text-ink-muted"
                }`}
              >
                {step.status}
              </span>
            </div>
            <h3 className="mt-4 text-lg font-bold tracking-[-0.01em] text-ink">{step.title}</h3>
            <p className="mt-2.5 text-[15px] leading-relaxed text-ink-secondary">{step.summary}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
