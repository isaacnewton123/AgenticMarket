import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LuArrowLeft, LuClock, LuLayers, LuTrendingUp } from "react-icons/lu";
import { DashboardShell } from "../../../components/layout/DashboardShell";
import { MarketChartsDynamic } from "../../../components/markets/MarketChartsDynamic";
import { MarketIcon } from "../../../components/markets/MarketIcon";
import {
  ResolutionRulesCard,
  TechnicalProofDrawer,
} from "../../../components/markets/MarketKeyInspector";
import { MobileTradeBar } from "../../../components/markets/MobileTradeBar";
import { QuoteAndPromptPanel } from "../../../components/markets/QuoteAndPromptPanel";
import { RecentActivity } from "../../../components/markets/RecentActivity";
import { ShareMarketButton } from "../../../components/markets/ShareMarketButton";
import { WatchlistButton } from "../../../components/markets/WatchlistButton";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { fetchMarketDetail, fetchMarketHistory, fetchMarketPriceFeed } from "../../../lib/api";
import {
  formatCompactUsdc,
  formatOraclePrice8,
  formatProbPercent,
  formatUtcDateTime,
} from "../../../lib/format";

const CATEGORY_LABEL: Record<string, string> = {
  crypto: "Crypto",
  sports: "Sports",
  esports: "Esports",
  culture: "Culture",
  macro: "Macro",
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const res = await fetchMarketDetail(id);
  if (!res.ok) {
    return {
      title: "Prediction Market",
      description: "Inspect live odds, payout estimates, and resolution rules on Agentic Market.",
    };
  }
  const market = res.data;
  const p0 = formatProbPercent(market.spotPrices[0]);
  const p1 = formatProbPercent(market.spotPrices[1]);
  const summary = `Live odds: ${market.outcomes[0]} ${p0} / ${market.outcomes[1]} ${p1} • ${formatCompactUsdc(market.volume24hUnits)} volume on Agentic Market.`;
  return {
    title: market.title,
    description: summary,
    openGraph: {
      title: market.title,
      description: summary,
      type: "website",
    },
    twitter: {
      card: "summary",
      title: market.title,
      description: summary,
    },
  };
}

async function MarketDetailContent({ paramsPromise }: { paramsPromise: Promise<{ id: string }> }) {
  const { id } = await paramsPromise;
  const res = await fetchMarketDetail(id);

  if (!res.ok) {
    return (
      <DashboardShell>
        <div className="surface-card p-10 text-center">
          <LuTrendingUp className="mx-auto mb-3 h-7 w-7 text-main" />
          <h2 className="font-heading text-sm font-bold text-foreground">Market Unavailable</h2>
          <p className="mt-1 text-xs text-ink-secondary">{res.message}</p>
          <Link
            href="/market"
            className="mt-4 inline-flex items-center gap-1.5 rounded-base border-2 border-border bg-main px-4 py-2 text-xs font-bold text-black shadow-brutal-sm brutal-press-sm"
          >
            <LuArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Markets</span>
          </Link>
        </div>
      </DashboardShell>
    );
  }

  const market = res.data;
  const categoryLabel = CATEGORY_LABEL[market.category] ?? "Market";
  const hasTargetPrice = market.marketKey.startPrice !== "0";

  // Parallel server fetches for initial chart history & live OHLC price feed (zero waterfalls)
  const [historyRes, priceFeedRes] = await Promise.all([
    fetchMarketHistory(market.marketId, { timeframe: "all", limit: 50 }),
    hasTargetPrice
      ? fetchMarketPriceFeed(market.marketId, { interval: "1m", limit: 60 })
      : Promise.resolve(null),
  ]);

  const initialHistory = historyRes.ok ? historyRes.data : null;
  const initialPriceFeed = priceFeedRes?.ok ? priceFeedRes.data : null;

  return (
    <div>
      {/* Dashboard Top Toolbar: Breadcrumb, Status, Watch & Share */}
      <div className="border-b-2 border-border bg-secondary-background">
        <div className="mx-auto flex min-h-16 w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <nav
            className="flex items-center gap-1.5 rounded-base border-2 border-border bg-background px-3 py-1 text-xs font-bold text-foreground"
            aria-label="Breadcrumb"
          >
            <Link href="/market" className="hover:text-main hover:underline">
              Markets
            </Link>
            <span>/</span>
            <span className="text-ink-muted">{categoryLabel}</span>
          </nav>

          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={market.status} />
            <WatchlistButton marketId={market.marketId} variant="button" />
            <ShareMarketButton
              marketId={market.marketId}
              title={market.title}
              outcomes={market.outcomes}
              spotPrices={market.spotPrices}
              variant="button"
            />
          </div>
        </div>
      </div>

      <DashboardShell className="pb-24 lg:pb-20">
        {/* Responsive 2-Column Dashboard Grid: chart -> trade panel -> activity on mobile/tablet; 2-col sticky sidebar on lg+ */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:items-start">
          {/* 1. Header + KPI Stat Row + Interactive Charts */}
          <div className="flex min-w-0 flex-col gap-5 lg:col-span-7 xl:col-span-8">
            <section className="surface-card space-y-5 p-4 sm:p-6">
              <div className="flex items-start gap-3 sm:gap-4">
                <MarketIcon
                  iconKey={market.iconKey}
                  imageUrl={market.imageUrl}
                  category={market.category}
                  marketType={market.marketType}
                  title={market.title}
                  size="lg"
                />
                <div className="min-w-0 flex-1">
                  <h1 className="font-heading text-lg font-bold tracking-tight text-foreground sm:text-2xl">
                    {market.title}
                  </h1>
                </div>
              </div>

              {/* Dashboard Key Stats Strip */}
              <div
                className={`grid grid-cols-2 gap-3 border-t-2 border-border pt-4 text-xs tabular-nums sm:pt-5 ${
                  hasTargetPrice ? "md:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4" : "md:grid-cols-3"
                }`}
              >
                <div className="min-w-0 rounded-base border-2 border-border bg-background p-3">
                  <div className="inline-flex items-center gap-1 text-[11px] font-bold uppercase text-ink-muted">
                    <LuTrendingUp className="h-3.5 w-3.5" />
                    <span>Volume</span>
                  </div>
                  <div className="mt-1 truncate font-mono text-sm font-bold text-foreground">
                    {formatCompactUsdc(market.volume24hUnits)}
                  </div>
                </div>
                <div className="min-w-0 rounded-base border-2 border-border bg-background p-3">
                  <div className="inline-flex items-center gap-1 text-[11px] font-bold uppercase text-ink-muted">
                    <LuLayers className="h-3.5 w-3.5" />
                    <span>Liquidity</span>
                  </div>
                  <div className="mt-1 truncate font-mono text-sm font-bold text-foreground">
                    {formatCompactUsdc(market.collateralUnits)}
                  </div>
                </div>
                <div className="min-w-0 rounded-base border-2 border-border bg-background p-3">
                  <div className="inline-flex items-center gap-1 text-[11px] font-bold uppercase text-ink-muted">
                    <LuClock className="h-3.5 w-3.5" />
                    <span>{market.status === "active" ? "Closes" : "Closed"}</span>
                  </div>
                  <div className="mt-1 break-words font-mono text-xs font-bold text-foreground sm:text-sm">
                    {formatUtcDateTime(market.cutoffTime)}
                  </div>
                </div>
                {hasTargetPrice && (
                  <div className="min-w-0 rounded-base border-2 border-border bg-chart-3/40 p-3">
                    <div className="text-[11px] font-bold uppercase text-foreground">Target</div>
                    <div className="mt-1 truncate font-mono text-sm font-bold text-foreground">
                      {formatOraclePrice8(market.marketKey.startPrice)}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Trading-Grade Interactive Charts (Live BTC/USD + Market Odds) */}
            <MarketChartsDynamic
              market={market}
              initialHistory={initialHistory}
              initialPriceFeed={initialPriceFeed}
            />
          </div>

          {/* 2. Trade Preview & Agent Prompt Handoff (appears directly under charts on <lg, sticky right column on lg+) */}
          <div
            id="trade-panel"
            className="min-w-0 scroll-mt-20 lg:sticky lg:top-20 lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1 xl:col-span-4 xl:col-start-9"
          >
            <QuoteAndPromptPanel market={market} />
          </div>

          {/* 3. Live Recent Activity + Resolution Rules + On-Chain Proof */}
          <div className="flex min-w-0 flex-col gap-5 lg:col-span-7 xl:col-span-8">
            <RecentActivity
              marketId={market.marketId}
              outcomes={market.outcomes}
              initialTrades={initialHistory?.recentTrades ?? []}
            />

            <ResolutionRulesCard market={market} />

            <TechnicalProofDrawer market={market} />
          </div>
        </div>
      </DashboardShell>

      <MobileTradeBar market={market} />
    </div>
  );
}

export default function MarketDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="animate-pulse">
          <div className="border-b-2 border-border bg-secondary-background">
            <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-5">
              <div className="h-7 w-36 rounded-base bg-background" />
              <div className="h-7 w-36 rounded-base bg-background" />
            </div>
          </div>
          <DashboardShell>
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="h-[460px] rounded-base border-2 border-border bg-secondary-background shadow-shadow lg:col-span-7 xl:col-span-8" />
              <div className="h-[460px] rounded-base border-2 border-border bg-secondary-background shadow-shadow lg:col-span-5 xl:col-span-4" />
            </div>
          </DashboardShell>
        </div>
      }
    >
      <MarketDetailContent paramsPromise={params} />
    </Suspense>
  );
}
