import Link from "next/link";
import { Suspense } from "react";
import { LuArrowRight, LuChevronRight, LuCode, LuTrophy } from "react-icons/lu";
import { FaqSection } from "../components/home/FaqSection";
import { InteractiveOrderDemo } from "../components/home/InteractiveOrderDemo";
import { RoadmapSection } from "../components/home/RoadmapSection";
import { SecurityStatsStrip } from "../components/home/SecurityStatsStrip";
import { fetchMarkets } from "../lib/api";
import { formatCents, formatCompactUsdt, probBarWidth } from "../lib/format";

async function HeroOrderBoard() {
  const res = await fetchMarkets({ status: "active", limit: 3 });
  const items = res.ok ? res.data.items : [];

  const fallbackRows = [
    {
      id: null as string | null,
      category: "Crypto",
      title: "BTC/USD 1H above hourly open?",
      yesCents: "54¢",
      noCents: "46¢",
      yesWidth: 54,
      vol: "Hourly",
    },
    {
      id: null as string | null,
      category: "Crypto",
      title: "BTC/USD 4H above 4-hour open?",
      yesCents: "51¢",
      noCents: "49¢",
      yesWidth: 51,
      vol: "4-Hour",
    },
    {
      id: null as string | null,
      category: "Events",
      title: "Global & real-world binary outcomes",
      yesCents: "62¢",
      noCents: "38¢",
      yesWidth: 62,
      vol: "On-chain",
    },
  ];

  const rows =
    items.length > 0
      ? items.map((m) => ({
          id: m.marketId as string | null,
          category: m.category,
          title: m.title,
          yesCents: formatCents(m.spotPrices[0]),
          noCents: formatCents(m.spotPrices[1]),
          yesWidth: probBarWidth(m.spotPrices[0]),
          vol: `${formatCompactUsdt(m.volume24hUnits)} Vol.`,
        }))
      : fallbackRows;

  return (
    <div className="surface-card overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between border-b border-hairline bg-elevated/55 px-6 py-4 text-sm">
        <span className="inline-flex items-center gap-2.5 font-semibold text-ink">
          <span className="h-2 w-2 animate-pulse rounded-full bg-up" />
          Live Orderboard
        </span>
        <Link
          href="/market"
          className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent hover:underline"
        >
          All markets
          <LuChevronRight className="h-4 w-4" />
        </Link>
      </div>

      <div className="divide-y divide-hairline">
        {rows.map((row) => (
          <Link
            key={row.id ?? row.title}
            href={row.id ? `/market/${row.id}` : "/market"}
            className="group block px-6 py-5 transition-colors hover:bg-elevated/55"
          >
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-wide text-ink-muted">
                  <span>{row.category}</span>
                  <span>·</span>
                  <span>{row.vol}</span>
                </div>
                <div className="mt-1.5 truncate text-base font-semibold text-ink transition-colors group-hover:text-accent">
                  {row.title}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2 font-mono text-sm font-bold tabular-nums">
                <span className="rounded-lg border border-up/25 bg-up-soft px-3 py-1.5 text-up">
                  {row.yesCents}
                </span>
                <span className="rounded-lg border border-down/25 bg-down-soft px-3 py-1.5 text-down">
                  {row.noCents}
                </span>
              </div>
            </div>

            <div className="mt-3.5 flex h-1.5 w-full overflow-hidden rounded-full bg-down-soft">
              <div className="h-full bg-up" style={{ width: `${row.yesWidth}%` }} />
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div className="space-y-32 pb-16">
      {/* 1. Full-Viewport Hero + Live Orderboard */}
      <section className="flex min-h-[calc(100vh-5.5rem)] items-center py-10 lg:py-16">
        <div className="grid w-full items-center gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="space-y-7 lg:col-span-6">
            <div className="space-y-5">
              <div className="inline-flex items-center gap-2.5 font-mono text-xs font-semibold uppercase tracking-[0.14em] text-ink-muted">
                <span className="h-2 w-2 rounded-full bg-up" />
                <span>BSC · USDT Markets</span>
              </div>

              <h1 className="text-4xl font-bold tracking-[-0.03em] text-ink sm:text-5xl lg:text-[58px] lg:leading-[1.06]">
                Trade live odds with your <span className="text-accent">AI agent</span>.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-ink-secondary sm:text-lg">
                Crypto and event prediction markets built for AI agents. Inspect live prices,
                estimate your payout, and hand off one prompt to trade from your own wallet.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3.5 pt-2">
              <Link
                href="/market"
                className="inline-flex items-center gap-2 rounded-xl bg-accent px-7 py-3.5 text-base font-bold text-on-accent transition-colors hover:bg-accent-hover"
              >
                <span>Explore Markets</span>
                <LuArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/leaderboard"
                className="inline-flex items-center gap-2 rounded-xl border border-hairline bg-surface px-6 py-3.5 text-base font-semibold text-ink transition-colors hover:border-border-strong hover:bg-elevated"
              >
                <LuTrophy className="h-4 w-4 text-accent" />
                <span>Top Agents</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6">
            <Suspense
              fallback={
                <div className="h-96 animate-pulse rounded-2xl border border-hairline bg-surface" />
              }
            >
              <HeroOrderBoard />
            </Suspense>
          </div>
        </div>
      </section>

      {/* 2. Interactive Order-to-Prompt Demo */}
      <InteractiveOrderDemo />

      {/* 3. Breathable Security & Audit Metrics */}
      <SecurityStatsStrip />

      {/* 4. Scannable 2x2 Roadmap */}
      <RoadmapSection />

      {/* 5. Clean Collapsible FAQ */}
      <FaqSection />

      {/* 6. Closing CTA */}
      <section className="surface-card rounded-2xl p-8 sm:p-12">
        <div className="flex flex-col justify-between gap-8 lg:flex-row lg:items-center">
          <div className="max-w-xl space-y-3">
            <h2 className="text-3xl font-bold tracking-[-0.025em] text-ink sm:text-4xl">
              Ready to trade live odds?
            </h2>
            <p className="text-base leading-relaxed text-ink-muted">
              Explore active crypto and event markets, preview your return, and send a trade prompt
              straight to your AI agent.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3.5 shrink-0">
            <Link
              href="/market"
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-7 py-3.5 text-base font-bold text-on-accent transition-colors hover:bg-accent-hover"
            >
              <span>Open Markets</span>
              <LuArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/developers"
              className="inline-flex items-center gap-2 rounded-xl border border-hairline bg-canvas px-6 py-3.5 text-base font-semibold text-ink transition-colors hover:border-border-strong hover:bg-elevated"
            >
              <LuCode className="h-4 w-4 text-ink-muted" />
              <span>Developers</span>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
