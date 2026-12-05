import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LuArrowLeft, LuClock, LuLayers, LuTrendingUp } from "react-icons/lu";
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
  formatChainlinkPrice8,
  formatCompactUsdt,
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
  const summary = `Live odds: ${market.outcomes[0]} ${p0} / ${market.outcomes[1]} ${p1} • ${formatCompactUsdt(market.volume24hUnits)} volume on Agentic Market.`;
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
      <div className="rounded-xl border border-hairline bg-surface p-10 text-center">
        <LuTrendingUp className="mx-auto mb-3 h-7 w-7 text-accent" />
        <h2 className="text-sm font-semibold text-ink">Market Unavailable</h2>
        <p className="mt-1 text-xs text-ink-muted">{res.message}</p>
        <Link
          href="/market"
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-bold text-on-accent hover:bg-accent-hover"
        >
          <LuArrowLeft className="h-3.5 w-3.5" />
          Back to Markets
        </Link>
      </div>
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
    <div className="space-y-6 pb-20 lg:pb-0">
      {/* Breadcrumb, Status, Watch & Share */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav className="flex items-center gap-1.5 text-xs text-ink-muted" aria-label="Breadcrumb">
          <Link href="/market" className="hover:text-accent">
            Markets
          </Link>
          <span>/</span>
          <span className="font-medium text-ink-secondary">{categoryLabel}</span>
        </nav>

        <div className="flex items-center gap-2">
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

      {/* Main 2-Column Polymarket + Trading-Terminal Layout */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Header, Interactive Charts, Recent Activity, Rules & Collapsed Proof */}
        <div className="min-w-0 space-y-5 lg:col-span-7 xl:col-span-8">
          <section className="surface-card rounded-xl p-5 sm:p-6">
            <div className="flex items-start gap-4">
              <MarketIcon
                iconKey={market.iconKey}
                imageUrl={market.imageUrl}
                category={market.category}
                marketType={market.marketType}
                title={market.title}
                size="lg"
              />
              <div className="min-w-0 flex-1">
                <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">
                  {market.title}
                </h1>

                {/* Compact Key Stats Row */}
                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-muted tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    <LuTrendingUp className="h-3.5 w-3.5 text-ink-muted" />
                    Volume:{" "}
                    <strong className="font-mono text-ink">
                      {formatCompactUsdt(market.volume24hUnits)}
                    </strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <LuLayers className="h-3.5 w-3.5 text-ink-muted" />
                    Liquidity:{" "}
                    <strong className="font-mono text-ink">
                      {formatCompactUsdt(market.collateralUnits)}
                    </strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <LuClock className="h-3.5 w-3.5 text-accent" />
                    Closes:{" "}
                    <strong className="font-mono text-ink">
                      {formatUtcDateTime(market.cutoffTime)}
                    </strong>
                  </span>
                  {hasTargetPrice && (
                    <span>
                      Target:{" "}
                      <strong className="font-mono text-ink">
                        {formatChainlinkPrice8(market.marketKey.startPrice)}
                      </strong>
                    </span>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Trading-Grade Interactive Charts (Live BTC/USD + Market Odds) */}
          <MarketChartsDynamic
            market={market}
            initialHistory={initialHistory}
            initialPriceFeed={initialPriceFeed}
          />

          {/* Live Recent Activity / Trade Tape */}
          <RecentActivity
            marketId={market.marketId}
            outcomes={market.outcomes}
            initialTrades={initialHistory?.recentTrades ?? []}
          />

          <ResolutionRulesCard market={market} />

          <TechnicalProofDrawer market={market} />
        </div>

        {/* Right Column: Sticky Trade Preview & Agent Prompt Handoff */}
        <div id="trade-panel" className="min-w-0 scroll-mt-20 lg:col-span-5 xl:col-span-4">
          <QuoteAndPromptPanel market={market} />
        </div>
      </div>

      <MobileTradeBar market={market} />
    </div>
  );
}

export default function MarketDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4 animate-pulse">
          <div className="h-8 w-40 rounded bg-surface" />
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="h-[460px] rounded-xl border border-hairline bg-surface lg:col-span-7 xl:col-span-8" />
            <div className="h-[460px] rounded-xl border border-hairline bg-surface lg:col-span-5 xl:col-span-4" />
          </div>
        </div>
      }
    >
      <MarketDetailContent paramsPromise={params} />
    </Suspense>
  );
}
