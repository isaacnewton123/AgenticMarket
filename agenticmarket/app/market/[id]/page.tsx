import Link from "next/link";
import { Suspense } from "react";
import { LuArrowLeft, LuClock, LuLayers, LuTrendingUp } from "react-icons/lu";
import {
  ResolutionRulesCard,
  TechnicalProofDrawer,
} from "../../../components/markets/MarketKeyInspector";
import { QuoteAndPromptPanel } from "../../../components/markets/QuoteAndPromptPanel";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { fetchMarketDetail } from "../../../lib/api";
import {
  formatChainlinkPrice8,
  formatCompactUsdt,
  formatProbPercent,
  formatUtcDateTime,
  probBarWidth,
} from "../../../lib/format";

const CATEGORY_LABEL: Record<string, string> = {
  crypto: "Crypto",
  sports: "Sports",
  esports: "Esports",
  culture: "Culture",
  macro: "Macro",
};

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
  const p0Width = probBarWidth(market.spotPrices[0]);
  const categoryLabel = CATEGORY_LABEL[market.category] ?? "Market";
  const hasTargetPrice = market.marketKey.startPrice !== "0";

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Status */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav className="flex items-center gap-1.5 text-xs text-ink-muted" aria-label="Breadcrumb">
          <Link href="/market" className="hover:text-accent">
            Markets
          </Link>
          <span>/</span>
          <span className="font-medium text-ink-secondary">{categoryLabel}</span>
        </nav>
        <StatusBadge status={market.status} />
      </div>

      {/* Main 2-Column Polymarket-Style Layout */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Context, Odds Overview, Rules & Collapsed Technical Drawer */}
        <div className="space-y-5 lg:col-span-7 xl:col-span-8">
          <section className="rounded-xl border border-hairline bg-surface p-5 sm:p-6">
            <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">
              {market.title}
            </h1>

            {/* Compact Key Stats Row */}
            <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-ink-muted tabular-nums">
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

            {/* Clean Large Yes vs. No Odds Visual */}
            <div className="mt-6 space-y-3 rounded-xl border border-hairline bg-canvas p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2 tabular-nums">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wide text-up">
                    {market.outcomes[0]}
                  </span>
                  <div className="font-mono text-2xl font-bold text-up">
                    {formatProbPercent(market.spotPrices[0])}
                  </div>
                </div>

                <div className="text-center">
                  <div className="text-[11px] text-ink-muted">Recent Average</div>
                  <div className="font-mono text-xs font-semibold text-ink-secondary">
                    {formatProbPercent(market.twapPrices[0])} {market.outcomes[0]}
                  </div>
                </div>

                <div className="text-right">
                  <span className="text-xs font-semibold uppercase tracking-wide text-down">
                    {market.outcomes[1]}
                  </span>
                  <div className="font-mono text-2xl font-bold text-down">
                    {formatProbPercent(market.spotPrices[1])}
                  </div>
                </div>
              </div>

              <div className="flex h-3 w-full overflow-hidden rounded-full bg-down-soft">
                <div
                  className="h-full bg-up transition-all duration-300"
                  style={{ width: `${Math.min(Math.max(p0Width, 2), 98)}%` }}
                />
              </div>
            </div>
          </section>

          <ResolutionRulesCard market={market} />

          <TechnicalProofDrawer market={market} />
        </div>

        {/* Right Column: Sticky Trade Preview & Agent Prompt Handoff */}
        <div className="lg:col-span-5 xl:col-span-4">
          <QuoteAndPromptPanel market={market} />
        </div>
      </div>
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
            <div className="h-96 rounded-xl border border-hairline bg-surface lg:col-span-7 xl:col-span-8" />
            <div className="h-96 rounded-xl border border-hairline bg-surface lg:col-span-5 xl:col-span-4" />
          </div>
        </div>
      }
    >
      <MarketDetailContent paramsPromise={params} />
    </Suspense>
  );
}
