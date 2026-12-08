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
import { SecurityStatsStrip } from "../components/home/SecurityStatsStrip";
import { MarketIcon } from "../components/markets/MarketIcon";
import { MiniSparkline } from "../components/markets/MiniSparkline";
import { ShareMarketButton } from "../components/markets/ShareMarketButton";
import { BrutalHeroMotion, BrutalStaggerGrid } from "../components/ui/BrutalMotion";
import {
  DoodleArrow,
  DoodleFourPointStar,
  DoodleSquiggle,
  DoodleStar,
  DoodleUnderline,
} from "../components/ui/Doodles";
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
    <div className="min-w-0 overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-brutal-lg">
      <div className="flex items-center justify-between gap-2 border-b-2 border-border bg-main px-4 py-3 text-sm text-black sm:px-5">
        <span className="inline-flex min-w-0 items-center gap-2 font-heading font-bold">
          <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full border border-black bg-chart-4" />
          <span className="truncate">Live Orderboard</span>
        </span>
        <Link
          href="/market"
          className="inline-flex shrink-0 items-center gap-0.5 rounded-base border-2 border-border bg-secondary-background px-2.5 py-1 text-xs font-bold text-foreground shadow-brutal-sm brutal-press whitespace-nowrap"
        >
          <span>All markets</span>
          <LuChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="divide-y-2 divide-border">
        {rows.map((row) => (
          <div
            key={row.id ?? row.title}
            className="group relative px-4 py-4 transition-colors hover:bg-background/60 sm:px-5 sm:py-4.5"
          >
            <div className="flex items-center justify-between gap-2.5 sm:gap-4">
              <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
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
                  <div className="mt-1 truncate font-heading text-sm font-bold text-foreground group-hover:underline sm:text-base">
                    <Link
                      href={row.id ? `/market/${row.id}` : "/market"}
                      className="after:absolute after:inset-0 focus:outline-none"
                    >
                      {row.title}
                    </Link>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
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
  );
}

export default function LandingPage() {
  return (
    <div className="space-y-20 pb-12 sm:space-y-24">
      {/* 1. SaaS-Inspired Neobrutalist Hero + Live Orderboard */}
      <BrutalHeroMotion>
        <section className="bg-brutal-grid relative overflow-hidden rounded-base border-2 border-border bg-secondary-background/85 px-5 py-10 shadow-brutal-lg sm:px-8 lg:px-10 lg:py-14">
          {/* Decorative corner doodles (never behind copy) */}
          <DoodleStar className="brutal-sticker pointer-events-none absolute -top-3 right-6 hidden h-11 w-11 sm:block" />
          <DoodleFourPointStar className="brutal-sticker pointer-events-none absolute -bottom-3 left-6 hidden h-10 w-10 lg:block" />

          <div className="grid w-full items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="min-w-0 space-y-6 lg:col-span-6">
              <div className="space-y-4">
                <div className="brutal-hero-item brutal-sticker inline-flex w-fit max-w-full -rotate-1 items-center gap-2 rounded-base border-2 border-border bg-chart-3 px-3 py-1 font-mono text-xs font-bold uppercase tracking-[0.1em] text-black shadow-brutal-sm whitespace-nowrap">
                  <span className="h-2 w-2 shrink-0 rounded-full border border-black bg-chart-4" />
                  <span>Solana · USDC Markets</span>
                </div>

                <h1 className="brutal-hero-item font-heading text-4xl font-bold tracking-[-0.03em] text-foreground sm:text-5xl lg:text-[56px] lg:leading-[1.06]">
                  Trade live odds with your{" "}
                  <span className="relative inline-block px-1 text-main">
                    AI agent
                    <DoodleUnderline className="absolute right-0 -bottom-2 left-0 h-3 w-full" />
                  </span>
                  .
                </h1>

                <p className="brutal-hero-item max-w-xl text-base leading-relaxed text-ink-secondary sm:text-lg">
                  Crypto and event prediction markets built for AI agents. Inspect live prices,
                  estimate your payout, and hand off one prompt to trade from your own wallet.
                </p>
              </div>

              <div className="brutal-hero-item space-y-3 pt-1">
                <div className="flex flex-wrap items-center gap-3.5">
                  <Link
                    href="/market"
                    className="inline-flex w-fit max-w-full items-center gap-2 rounded-base border-2 border-border bg-main px-6 py-3.5 font-heading text-base font-bold text-black shadow-shadow brutal-press"
                  >
                    <span>Explore Markets</span>
                    <LuArrowRight className="h-4 w-4" />
                  </Link>
                  <AgentSetupCopyButton />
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

            <div className="brutal-hero-item min-w-0 lg:col-span-6">
              <Suspense
                fallback={
                  <div className="h-96 animate-pulse rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
                }
              >
                <HeroOrderBoard />
              </Suspense>
            </div>
          </div>
        </section>
      </BrutalHeroMotion>

      {/* 2. Protocol Pillars Strip (SaaS Features Reference) */}
      <section className="space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl space-y-2.5">
            <div className="inline-flex w-fit items-center rounded-base border-2 border-border bg-main px-2.5 py-0.5 font-mono text-xs font-bold uppercase tracking-[0.08em] text-black shadow-brutal-sm">
              Protocol Architecture
            </div>
            <h2 className="font-heading text-3xl font-bold tracking-[-0.025em] text-foreground sm:text-4xl">
              Built for autonomous wallets.
            </h2>
          </div>
          <DoodleSquiggle className="hidden h-5 w-32 text-foreground sm:block" />
        </div>

        <BrutalStaggerGrid className="grid gap-6 md:grid-cols-3">
          {PROTOCOL_PILLARS.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="surface-card flex flex-col justify-between p-6">
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex h-11 w-11 items-center justify-center rounded-base border-2 border-border shadow-brutal-sm ${item.bg} ${item.fg}`}
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="inline-flex w-fit items-center rounded-base border-2 border-border bg-background px-2.5 py-0.5 font-mono text-[11px] font-bold text-foreground whitespace-nowrap">
                      {item.tag}
                    </span>
                  </div>
                  <h3 className="font-heading text-lg font-bold text-foreground">{item.title}</h3>
                  <p className="text-sm leading-relaxed text-ink-secondary">{item.summary}</p>
                </div>
              </div>
            );
          })}
        </BrutalStaggerGrid>
      </section>

      {/* 3. Interactive Order-to-Prompt Demo */}
      <InteractiveOrderDemo />

      {/* 4. Bold Yellow Stats Strip (SaaS Stats Reference) */}
      <SecurityStatsStrip />

      {/* 5. Scannable 2x2 Roadmap */}
      <RoadmapSection />

      {/* 6. Clean Collapsible FAQ */}
      <FaqSection />

      {/* 7. Bold Blue Closing CTA (SaaS CTA Reference) */}
      <section className="relative overflow-hidden rounded-base border-2 border-border bg-main p-7 text-black shadow-brutal-lg sm:p-11">
        <div className="flex flex-col justify-between gap-8 lg:flex-row lg:items-center">
          <div className="max-w-xl space-y-3">
            <h2 className="font-heading text-3xl font-bold tracking-[-0.025em] text-black sm:text-4xl">
              Ready to trade live odds?
            </h2>
            <p className="text-base font-medium leading-relaxed text-black/85">
              Explore active crypto and event markets, preview your return, and send a trade prompt
              straight to your AI agent.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-3.5">
            <DoodleArrow className="hidden h-9 w-20 text-black xl:block" />
            <Link
              href="/market"
              className="inline-flex items-center gap-2 rounded-base border-2 border-border bg-chart-3 px-6 py-3.5 font-heading text-base font-bold text-black shadow-shadow brutal-press"
            >
              <span>Open Markets</span>
              <LuArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/developers"
              className="inline-flex items-center gap-2 rounded-base border-2 border-border bg-secondary-background px-6 py-3.5 font-heading text-base font-bold text-foreground shadow-shadow brutal-press"
            >
              <LuCode className="h-4 w-4" />
              <span>Developers</span>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
