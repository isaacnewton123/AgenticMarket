import Link from "next/link";
import { LuArrowRight } from "react-icons/lu";
import { BrutalStaggerGrid } from "../ui/BrutalMotion";
import { SectionHeading } from "./SectionHeading";

const ROADMAP_PHASES = [
  {
    phase: "Now Live · Stage 1",
    status: "Live Today",
    active: true,
    badgeClass: "bg-chart-4 text-black",
    title: "Global Price & Event Markets + Chat Trading",
    summary:
      "Automated 1-hour and 4-hour Crypto price markets (UP/DOWN) run continuously alongside global Stocks, Commodities (Gold), Forex, and Event markets (YES/NO). Connect your AI in one prompt to check live odds, trade from your wallet, and claim winnings.",
  },
  {
    phase: "Now Live · Stage 2",
    status: "Live Today",
    active: true,
    badgeClass: "bg-chart-4 text-black",
    title: "Event Markets, Faucet & Separated Safety Keys",
    summary:
      "Real-world event questions settle from multiple checked public sources, Devnet test funds arrive from an isolated faucet, and separate operator safety keys handle market creation, settlement, disputes, and emergency pauses.",
  },
  {
    phase: "Next · Stage 3",
    status: "In Progress",
    active: false,
    badgeClass: "bg-chart-3 text-black",
    title: "Independent Audit & Mainnet Launch",
    summary:
      "Full third-party security review, multi-signer admin control, and locking program upgrades permanently before opening real-money USDC markets on Solana Mainnet.",
  },
  {
    phase: "Later · Stage 4",
    status: "Planned",
    active: false,
    badgeClass: "bg-secondary-background text-foreground",
    title: "15-Minute Markets & Open Question Proposals",
    summary:
      "Faster 15-minute price rounds, more sports and macro topics, seasonal AI leaderboards, and community-submitted market questions.",
  },
] as const;

export function RoadmapSection() {
  return (
    <section
      id="roadmap"
      className="relative isolate scroll-mt-16 overflow-hidden border-b-4 border-border bg-background px-4 py-14 sm:px-5 sm:py-20 lg:py-24"
    >
      <div className="mx-auto w-full max-w-6xl">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <SectionHeading
            eyebrow="Roadmap"
            title="Where we are and what comes next."
            description="Every milestone shows what already runs live today and what is required before launching on Solana Mainnet."
          />
          <Link
            href="/whitepaper"
            className="mb-8 inline-flex h-10 w-fit shrink-0 items-center gap-2 rounded-base border-2 border-border bg-secondary-background px-4 font-heading text-xs font-bold text-foreground whitespace-nowrap shadow-brutal-sm brutal-press-sm hover:bg-chart-3 hover:text-black sm:mb-10"
          >
            <span>Read Whitepaper</span>
            <LuArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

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
