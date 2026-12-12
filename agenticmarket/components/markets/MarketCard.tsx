import Link from "next/link";
import { LuArrowUpRight, LuClock } from "react-icons/lu";
import {
  formatCents,
  formatCompactUsdt,
  formatCountdown,
  formatUtcDateTime,
  probBarWidth,
} from "../../lib/format";
import { formatMarketCategoryLabel } from "../../lib/share";
import type { MarketSummary } from "../../lib/types";
import { StatusBadge } from "../ui/StatusBadge";
import { TokenBadgeIcon } from "../ui/TokenBadgeIcon";
import { MarketIcon } from "./MarketIcon";
import { MiniSparkline } from "./MiniSparkline";
import { ShareMarketButton } from "./ShareMarketButton";
import { WatchlistButton } from "./WatchlistButton";

const CATEGORY_ACCENT: Record<string, string> = {
  crypto: "bg-main",
  stocks: "bg-chart-4",
  commodities: "bg-chart-3",
  forex: "bg-chart-5",
  macro: "bg-chart-1",
  sports: "bg-chart-4",
  esports: "bg-chart-5",
  culture: "bg-chart-2",
};

export function MarketCard({ market, nowSec }: { market: MarketSummary; nowSec: number | null }) {
  const p0Width = probBarWidth(market.spotPrices[0]);
  const p0Cents = formatCents(market.spotPrices[0]);
  const p1Cents = formatCents(market.spotPrices[1]);
  const categoryLabel = formatMarketCategoryLabel(market.category);
  const accentStrip = CATEGORY_ACCENT[market.category] ?? "bg-main";

  return (
    <div className="surface-card brutal-press group relative flex min-w-0 flex-col justify-between overflow-hidden p-4 pt-5 sm:p-5 sm:pt-6">
      <div
        className={`absolute top-0 right-0 left-0 h-1.5 border-b border-border ${accentStrip}`}
      />
      <div className="min-w-0 space-y-4">
        {/* Top Row: Category Badge + Status + Countdown + Watch/Share */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="inline-flex w-fit max-w-full shrink-0 items-center rounded-base border-2 border-border bg-background px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-foreground whitespace-nowrap">
              {categoryLabel}
            </span>
            <StatusBadge status={market.status} />
          </div>
          <div className="relative z-10 flex shrink-0 items-center gap-1">
            <span className="mr-0.5 inline-flex w-fit max-w-full items-center gap-1 rounded-base border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] font-bold text-foreground tabular-nums whitespace-nowrap">
              <LuClock className="h-3 w-3 shrink-0" />
              <span>
                {market.status === "final" || market.status === "void"
                  ? `Ended ${formatUtcDateTime(market.estimatedEndTime)}`
                  : nowSec !== null
                    ? formatCountdown(market.cutoffTime, nowSec)
                    : formatUtcDateTime(market.cutoffTime)}
              </span>
            </span>
            <WatchlistButton marketId={market.marketId} variant="icon" />
            <ShareMarketButton
              marketId={market.marketId}
              title={market.title}
              outcomes={market.outcomes}
              spotPrices={market.spotPrices}
              variant="icon"
            />
          </div>
        </div>

        {/* Market Logo + Question */}
        <div className="flex items-start gap-3">
          <MarketIcon
            iconKey={market.iconKey}
            imageUrl={market.imageUrl}
            category={market.category}
            marketType={market.marketType}
            title={market.title}
            size="md"
          />
          <h3 className="line-clamp-2 min-h-[2.65rem] min-w-0 flex-1 font-heading text-[15px] font-bold leading-snug tracking-[-0.01em] text-foreground group-hover:underline">
            <Link
              href={`/market/${market.marketId}`}
              className="after:absolute after:inset-0 focus:outline-none"
            >
              {market.title}
            </Link>
          </h3>
        </div>

        {/* Yes / No Price Pills + Split Bar */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2 tabular-nums">
            <div className="flex min-w-0 items-center justify-between gap-1 rounded-base border-2 border-border bg-up-soft px-2.5 py-2">
              <span className="truncate text-xs font-bold text-foreground">
                {market.outcomes[0]}
              </span>
              <span className="shrink-0 font-mono text-sm font-bold text-foreground">
                {p0Cents}
              </span>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-1 rounded-base border-2 border-border bg-down-soft px-2.5 py-2">
              <span className="truncate text-xs font-bold text-foreground">
                {market.outcomes[1]}
              </span>
              <span className="shrink-0 font-mono text-sm font-bold text-foreground">
                {p1Cents}
              </span>
            </div>
          </div>

          <div className="flex h-2.5 w-full overflow-hidden rounded-base border-2 border-border bg-chart-2/30">
            <div
              className="h-full border-r-2 border-border bg-chart-4 transition-[width] duration-500 ease-out"
              style={{ width: `${Math.min(Math.max(p0Width, 2), 98)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Footer: Volume + Mini Sparkline + Inspect */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t-2 border-border pt-3.5 text-xs tabular-nums">
        <span className="inline-flex items-center gap-1.5 font-mono font-bold text-foreground">
          <TokenBadgeIcon symbol="usdc" size={14} />
          <span>{formatCompactUsdt(market.volume24hUnits)} Vol.</span>
        </span>
        <div className="flex items-center gap-3">
          <MiniSparkline points={market.sparkline} width={58} height={20} />
          <span className="inline-flex items-center gap-1 rounded-base border border-border bg-chart-3 px-2 py-0.5 font-bold text-black whitespace-nowrap">
            <span>Inspect</span>
            <LuArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </span>
        </div>
      </div>
    </div>
  );
}
