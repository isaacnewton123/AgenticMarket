import Link from "next/link";
import { Suspense } from "react";
import { LuArrowRight, LuChevronRight, LuCode } from "react-icons/lu";
import { AgentSetupCopyButton } from "../components/home/AgentSetupCopyButton";
import { FaqSection } from "../components/home/FaqSection";
import { InteractiveOrderDemo } from "../components/home/InteractiveOrderDemo";
import { RoadmapSection } from "../components/home/RoadmapSection";
import { SecurityStatsStrip } from "../components/home/SecurityStatsStrip";
import { MarketIcon } from "../components/markets/MarketIcon";
import { MiniSparkline } from "../components/markets/MiniSparkline";
import { ShareMarketButton } from "../components/markets/ShareMarketButton";
import { fetchMarkets } from "../lib/api";
import { formatCents, formatCompactUsdt, probBarWidth } from "../lib/format";
import type { MarketCategory, MarketIconKey, PriceScaleString } from "../lib/types";

async function HeroOrderBoard() {
  const res = await fetchMarkets({ status: "active", limit: 3 });
  const items = res.ok ? res.data.items : [];

  const fallbackRows = [
    {
      id: null as string | null,
      category: "crypto" as MarketCategory,
      iconKey: "btc" as MarketIconKey,
      imageUrl: undefined as string | undefined,
      marketType: 0,
      title: "Will Bitcoin be above $95,420 in 1 hour?",
      outcomes: ["UP", "DOWN"] as [string, string],
      spotPrices: ["540000000", "460000000"] as [PriceScaleString, PriceScaleString],
      sparkline: [50, 51.5, 53, 52.4, 54],
      yesCents: "54¢",
      noCents: "46¢",
      yesWidth: 54,
      vol: "Hourly",
    },
    {
      id: null as string | null,
      category: "sports" as MarketCategory,
      iconKey: "football" as MarketIconKey,
      imageUrl: undefined as string | undefined,
      marketType: 2,
      title: "Will Arsenal beat Chelsea in the Premier League match?",
      outcomes: ["Yes", "No"] as [string, string],
      spotPrices: ["640000000", "360000000"] as [PriceScaleString, PriceScaleString],
      sparkline: [62, 60.5, 63, 64],
      yesCents: "64¢",
      noCents: "36¢",
      yesWidth: 64,
      vol: "Premier League",
    },
    {
      id: null as string | null,
      category: "esports" as MarketCategory,
      iconKey: "esports" as MarketIconKey,
      imageUrl: undefined as string | undefined,
      marketType: 2,
      title: "Will Team Liquid win the Grand Final series?",
      outcomes: ["Yes", "No"] as [string, string],
      spotPrices: ["580000000", "420000000"] as [PriceScaleString, PriceScaleString],
      sparkline: [55, 54, 56.5, 58],
      yesCents: "58¢",
      noCents: "42¢",
      yesWidth: 58,
      vol: "Esports",
    },
  ];

  const rows =
    items.length > 0
      ? items.map((m) => ({
          id: m.marketId as string | null,
          category: m.category,
          iconKey: m.iconKey,
          imageUrl: m.imageUrl,
          marketType: m.marketType,
          title: m.title,
          outcomes: m.outcomes,
          spotPrices: m.spotPrices,
          sparkline: m.sparkline,
          yesCents: formatCents(m.spotPrices[0]),
          noCents: formatCents(m.spotPrices[1]),
          yesWidth: probBarWidth(m.spotPrices[0]),
          vol: `${formatCompactUsdt(m.volume24hUnits)} Vol.`,
        }))
      : fallbackRows;

  return (
    <div className="surface-card min-w-0 rounded-2xl">
      <div className="flex items-center justify-between gap-2 rounded-t-2xl border-b border-hairline bg-elevated/55 px-4 py-4 text-sm sm:px-6">
        <span className="inline-flex min-w-0 items-center gap-2.5 font-semibold text-ink">
          <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-up" />
          <span className="truncate">Live Orderboard</span>
        </span>
        <Link
          href="/market"
          className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-accent hover:underline"
        >
          All markets
          <LuChevronRight className="h-4 w-4" />
        </Link>
      </div>

      <div className="divide-y divide-hairline">
        {rows.map((row) => (
          <div
            key={row.id ?? row.title}
            className="group relative px-4 py-4 transition-colors hover:bg-elevated/55 sm:px-6 sm:py-5"
          >
            <div className="flex items-center justify-between gap-2.5 sm:gap-4">
              <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3.5">
                <MarketIcon
                  iconKey={row.iconKey}
                  imageUrl={row.imageUrl}
                  category={row.category}
                  marketType={row.marketType}
                  title={row.title}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 truncate font-mono text-xs font-medium uppercase tracking-wide text-ink-muted sm:gap-2">
                    <span>{row.category}</span>
                    <span>·</span>
                    <span className="truncate">{row.vol}</span>
                  </div>
                  <div className="mt-1 truncate text-sm font-semibold text-ink transition-colors group-hover:text-accent sm:text-base">
                    <Link
                      href={row.id ? `/market/${row.id}` : "/market"}
                      className="after:absolute after:inset-0 focus:outline-none"
                    >
                      {row.title}
                    </Link>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
                <div className="hidden sm:block">
                  <MiniSparkline points={row.sparkline} width={48} height={18} />
                </div>
                <div className="flex items-center gap-1 font-mono text-xs font-bold tabular-nums sm:gap-1.5 sm:text-sm">
                  <span className="rounded-lg border border-up/25 bg-up-soft px-2 py-1 text-up sm:px-2.5 sm:py-1.5">
                    {row.yesCents}
                  </span>
                  <span className="rounded-lg border border-down/25 bg-down-soft px-2 py-1 text-down sm:px-2.5 sm:py-1.5">
                    {row.noCents}
                  </span>
                </div>
                {row.id && (
                  <div className="relative z-10">
                    <ShareMarketButton
                      marketId={row.id}
                      title={row.title}
                      outcomes={row.outcomes}
                      spotPrices={row.spotPrices}
                      variant="icon"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="mt-3.5 flex h-1.5 w-full overflow-hidden rounded-full bg-down-soft">
              <div className="h-full bg-up" style={{ width: `${row.yesWidth}%` }} />
            </div>
          </div>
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
          <div className="min-w-0 space-y-7 lg:col-span-6">
            <div className="space-y-5">
              <div className="inline-flex items-center gap-2.5 font-mono text-xs font-semibold uppercase tracking-[0.14em] text-ink-muted">
                <span className="h-2 w-2 rounded-full bg-up" />
                <span>Solana · USDC Markets</span>
              </div>

              <h1 className="text-4xl font-bold tracking-[-0.03em] text-ink sm:text-5xl lg:text-[58px] lg:leading-[1.06]">
                Trade live odds with your <span className="text-accent">AI agent</span>.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-ink-secondary sm:text-lg">
                Crypto and event prediction markets built for AI agents. Inspect live prices,
                estimate your payout, and hand off one prompt to trade from your own wallet.
              </p>
            </div>

            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center gap-3.5">
                <Link
                  href="/market"
                  className="inline-flex items-center gap-2 rounded-xl bg-accent px-7 py-3.5 text-base font-bold text-on-accent transition-colors hover:bg-accent-hover"
                >
                  <span>Explore Markets</span>
                  <LuArrowRight className="h-4 w-4" />
                </Link>
                <AgentSetupCopyButton />
              </div>

              <p className="text-xs text-ink-muted">
                1-click copy setup prompt · Works with MCP &amp; AI Agent Skills ·{" "}
                <a
                  href="/agent-setup/prompt.md"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-ink-secondary underline-offset-4 transition-colors hover:text-accent hover:underline"
                >
                  View instructions
                </a>
              </p>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-6">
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
