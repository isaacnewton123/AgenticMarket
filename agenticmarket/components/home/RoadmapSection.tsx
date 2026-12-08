import { BrutalStaggerGrid } from "../ui/BrutalMotion";
import { SectionHeading } from "./SectionHeading";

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
    <section
      id="roadmap"
      className="relative isolate scroll-mt-16 overflow-hidden border-b-4 border-border bg-background px-4 py-14 sm:px-5 sm:py-20 lg:py-24"
    >
      <div className="mx-auto w-full max-w-6xl">
        <SectionHeading
          eyebrow="Roadmap"
          title="Built in audited milestones."
          description="Every upgrade ships only after formal invariant fuzzing and independent security review."
        />

        <BrutalStaggerGrid className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {ROADMAP_PHASES.map((step) => (
            <div
              key={step.phase}
              className={`surface-card p-5 sm:p-6 ${step.active ? "ring-2 ring-main" : ""}`}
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
              <h3 className="mt-4 font-heading text-xl text-foreground">{step.title}</h3>
              <p className="mt-2 text-sm font-base leading-relaxed text-ink-secondary">
                {step.summary}
              </p>
            </div>
          ))}
        </BrutalStaggerGrid>
      </div>
    </section>
  );
}
