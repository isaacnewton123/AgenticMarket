import Link from "next/link";
import { Suspense } from "react";
import {
  LuArrowRight,
  LuChevronRight,
  LuCode,
  LuCoins,
  LuRadio,
  LuShieldCheck,
} from "react-icons/lu";
import { AgentSetupCopyButton } from "../components/home/AgentSetupCopyButton";
import { FaqSection } from "../components/home/FaqSection";
import { InteractiveOrderDemo } from "../components/home/InteractiveOrderDemo";
import { RoadmapSection } from "../components/home/RoadmapSection";
import { SectionHeading } from "../components/home/SectionHeading";
import { SecurityStatsStrip } from "../components/home/SecurityStatsStrip";
import { MarketIcon } from "../components/markets/MarketIcon";
import { MiniSparkline } from "../components/markets/MiniSparkline";
import { ShareMarketButton } from "../components/markets/ShareMarketButton";
import { BrutalHeroMotion, BrutalStaggerGrid } from "../components/ui/BrutalMotion";
import { DoodleFourPointStar, DoodleStar } from "../components/ui/Doodles";
import { fetchMarkets } from "../lib/api";
import { formatCents, formatCompactUsdt, probBarWidth } from "../lib/format";
import type { MarketCategory, MarketIconKey, PriceScaleString } from "../lib/types";

const PROTOCOL_PILLARS = [
  {
    icon: LuShieldCheck,
    bg: "bg-chart-1",
    fg: "text-black",
    tag: "Zero Gate",
    title: "Permissionless Solana Access",
    summary:
      "Any Solana wallet or autonomous agent can trade, sell, or redeem directly — no identity NFTs, no logins, no allowlists.",
  },
  {
    icon: LuCoins,
    bg: "bg-chart-4",
    fg: "text-black",
    tag: "Native SPL",
    title: "6-Decimal SPL USDC Settlement",
    summary:
      "Native 6-decimal USDC accounting inside an immutable Anchor fixed-product AMM with checked fixed-point solvency invariants.",
  },
  {
    icon: LuRadio,
    bg: "bg-chart-3",
    fg: "text-black",
    tag: "Pyth + PriceRing",
    title: "Isolated Per-Market Oracles",
    summary:
      "Each market owns a dedicated 64-checkpoint Pyth PriceRing PDA so bracketing end-prices are never evicted by concurrent markets.",
  },
] as const;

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
      title: "Will BTC be above $48,500.00 in 1 hour?",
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
    <div className="relative mx-auto w-full max-w-5xl">
      <div className="overflow-hidden rounded-base border-2 border-border bg-background shadow-shadow">
        <div className="flex items-center justify-between gap-2 border-b-2 border-border bg-background px-4 py-2.5 text-sm text-foreground">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="size-3 shrink-0 rounded-full border-2 border-border bg-chart-2" />
            <span className="size-3 shrink-0 rounded-full border-2 border-border bg-chart-3" />
            <span className="size-3 shrink-0 rounded-full border-2 border-border bg-chart-4" />
            <span className="ml-2 inline-flex min-w-0 items-center gap-1.5 text-xs font-heading">
              <span className="h-2 w-2 shrink-0 animate-pulse rounded-full border border-black bg-chart-4" />
              <span className="truncate">Live Orderboard</span>
            </span>
          </div>
          <Link
            href="/market"
            className="inline-flex shrink-0 items-center gap-0.5 rounded-base border-2 border-border bg-secondary-background px-2.5 py-1 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm whitespace-nowrap"
          >
            <span>All markets</span>
            <LuChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="divide-y-2 divide-border bg-secondary-background text-left">
          {rows.map((row) => (
            <div
              key={row.id ?? row.title}
              className="group relative px-4 py-4 transition-colors hover:bg-background/60 sm:px-6 sm:py-5"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center sm:gap-3">
                  <MarketIcon
                    iconKey={row.iconKey}
                    imageUrl={row.imageUrl}
                    category={row.category}
                    marketType={row.marketType}
                    title={row.title}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 truncate font-mono text-[11px] font-bold uppercase tracking-wide text-ink-muted sm:gap-2">
                      <span>{row.category}</span>
                      <span>·</span>
                      <span className="truncate">{row.vol}</span>
                    </div>
                    <div className="mt-1 line-clamp-2 font-heading text-sm font-bold text-foreground group-hover:underline sm:truncate sm:text-base">
                      <Link
                        href={row.id ? `/market/${row.id}` : "/market"}
                        className="after:absolute after:inset-0 focus:outline-none"
                      >
                        {row.title}
                      </Link>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
                  <div className="hidden sm:block">
                    <MiniSparkline points={row.sparkline} width={48} height={18} />
                  </div>
                  <div className="flex items-center gap-1 font-mono text-xs font-bold tabular-nums">
                    <span className="inline-flex w-fit items-center rounded-base border-2 border-border bg-chart-4 px-2 py-1 text-black whitespace-nowrap">
                      {row.yesCents}
                    </span>
                    <span className="inline-flex w-fit items-center rounded-base border-2 border-border bg-chart-2 px-2 py-1 text-white whitespace-nowrap">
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

              <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-base border-2 border-border bg-chart-2/25">
                <div
                  className="h-full border-r-2 border-border bg-chart-4"
                  style={{ width: `${row.yesWidth}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div>
      {/* 1. SaaS Landing Hero + Traffic-Light Live Orderboard Showcase */}
      <BrutalHeroMotion>
        <section className="bg-brutal-grid relative isolate overflow-hidden border-b-4 border-border bg-secondary-background">
          <DoodleStar className="brutal-sticker pointer-events-none absolute top-10 -left-8 -z-10 hidden size-20 rotate-12 sm:block lg:size-28" />
          <DoodleFourPointStar className="brutal-sticker pointer-events-none absolute top-1/3 -right-8 -z-10 hidden size-20 -rotate-12 sm:block lg:size-28" />

          <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-10 px-4 py-12 sm:gap-12 sm:px-5 sm:py-16 lg:gap-16 lg:py-24">
            <div className="flex w-full flex-col items-center gap-5 text-center sm:gap-7">
              <div className="brutal-hero-item brutal-sticker inline-flex w-fit max-w-full -rotate-1 items-center gap-2 rounded-base border-2 border-border bg-chart-3 px-3 py-1 font-mono text-xs font-bold uppercase tracking-[0.1em] text-black shadow-brutal-sm whitespace-nowrap">
                <span className="h-2 w-2 shrink-0 rounded-full border border-black bg-chart-4" />
                <span>Solana · USDC Markets</span>
              </div>

              <h1 className="brutal-hero-item max-w-3xl font-heading text-3xl leading-[1.08] tracking-tight text-foreground sm:text-5xl lg:text-6xl lg:leading-[1.05]">
                Trade live odds with your{" "}
                <span className="inline-block -rotate-2 rounded-base border-2 border-border bg-chart-3 px-2.5 text-black shadow-shadow sm:px-3">
                  AI agent
                </span>
                .
              </h1>

              <p className="brutal-hero-item max-w-xl text-base font-base leading-relaxed text-ink-secondary sm:text-lg">
                Crypto and event prediction markets built for AI agents. Inspect live prices,
                estimate your payout, and hand off one prompt to trade from your own wallet.
              </p>

              <div className="brutal-hero-item flex w-full flex-col items-center gap-3 sm:w-auto">
                <div className="flex w-full flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
                  <Link
                    href="/market"
                    className="inline-flex h-10 w-full max-w-full items-center justify-center gap-2 rounded-base border-2 border-border bg-main px-5 font-heading text-sm font-bold text-black whitespace-nowrap shadow-shadow brutal-press sm:h-11 sm:w-auto sm:px-8"
                  >
                    <span>Explore Markets</span>
                    <LuArrowRight className="h-4 w-4" />
                  </Link>
                  <AgentSetupCopyButton className="w-full sm:w-auto" />
                </div>

                <p className="text-xs font-medium text-ink-muted">
                  1-click copy setup prompt · Works with MCP &amp; AI Agent Skills ·{" "}
                  <a
                    href="/agent-setup/prompt.md"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-bold text-foreground underline underline-offset-4 hover:text-main"
                  >
                    View instructions
                  </a>
                </p>
              </div>
            </div>

            <div className="brutal-hero-item w-full">
              <Suspense
                fallback={
                  <div className="surface-card mx-auto w-full max-w-5xl space-y-4 p-6">
                    <div className="h-6 w-40 animate-pulse rounded bg-background" />
                    <div className="h-14 w-full animate-pulse rounded bg-background" />
                    <div className="h-14 w-full animate-pulse rounded bg-background" />
                    <div className="h-14 w-full animate-pulse rounded bg-background" />
                  </div>
                }
              >
                <HeroOrderBoard />
              </Suspense>
            </div>
          </div>
        </section>
      </BrutalHeroMotion>

      {/* 2. Protocol Pillars Section (SaaS Features Format) */}
      <section className="relative isolate overflow-hidden border-b-4 border-border bg-background px-4 py-14 sm:px-5 sm:py-20 lg:py-24">
        <div className="mx-auto w-full max-w-6xl">
          <SectionHeading eyebrow="Protocol Architecture" title="Built for autonomous wallets." />

          <BrutalStaggerGrid className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {PROTOCOL_PILLARS.map((item, idx) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className={`flex min-w-0 flex-col justify-between rounded-base border-2 border-border bg-secondary-background p-5 shadow-shadow sm:p-6 ${
                    idx === 2 ? "md:col-span-2 lg:col-span-1" : ""
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex size-10 shrink-0 items-center justify-center rounded-base border-2 border-border shadow-brutal-sm ${item.bg} ${item.fg}`}
                      >
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="inline-flex w-fit max-w-full items-center rounded-base border-2 border-border bg-background px-2.5 py-0.5 font-mono text-[11px] font-bold text-foreground whitespace-nowrap">
                        {item.tag}
                      </span>
                    </div>
                    <h3 className="mt-5 break-words font-heading text-xl text-foreground">
                      {item.title}
                    </h3>
                    <p className="mt-2 break-words text-sm font-base leading-relaxed text-ink-secondary">
                      {item.summary}
                    </p>
                  </div>
                </div>
              );
            })}
          </BrutalStaggerGrid>
        </div>
      </section>

      {/* 3. Interactive Order-to-Prompt Demo */}
      <InteractiveOrderDemo />

      {/* 4. Bold Full-Bleed Yellow Stats Strip (SaaS Stats Format) */}
      <SecurityStatsStrip />

      {/* 5. Scannable 2x2 Roadmap */}
      <RoadmapSection />

      {/* 6. Clean Collapsible FAQ */}
      <FaqSection />

      {/* 7. Centered Closing CTA Section (SaaS CTA Format) */}
      <section className="relative isolate overflow-hidden bg-background px-4 py-12 sm:px-5 sm:py-16 lg:py-24">
        <div className="mx-auto w-full max-w-6xl">
          <div className="relative overflow-hidden rounded-base border-2 border-border bg-main px-5 py-10 text-center text-black shadow-shadow sm:px-10 sm:py-14 lg:px-12 lg:py-16">
            <div className="mx-auto flex max-w-xl flex-col items-center">
              <h2 className="font-heading text-2xl leading-tight text-black sm:text-4xl">
                Ready to trade live odds?
              </h2>
              <p className="mt-3 text-sm font-base leading-relaxed text-black/85 sm:mt-4 sm:text-base">
                Explore active crypto and event markets, preview your return, and send a trade
                prompt straight to your AI agent.
              </p>

              <div className="mt-6 flex w-full flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
                <Link
                  href="/market"
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-base border-2 border-border bg-chart-3 px-6 font-heading text-sm font-bold text-black whitespace-nowrap shadow-shadow brutal-press sm:h-11 sm:w-auto sm:px-8"
                >
                  <span>Open Markets</span>
                  <LuArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/developers"
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-base border-2 border-border bg-secondary-background px-6 font-heading text-sm font-bold text-foreground whitespace-nowrap shadow-shadow brutal-press sm:h-11 sm:w-auto sm:px-8"
                >
                  <LuCode className="h-4 w-4" />
                  <span>Developers</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
