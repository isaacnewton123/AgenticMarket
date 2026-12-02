import Link from "next/link";
import { LuArrowUpRight, LuClock } from "react-icons/lu";
import {
  formatCents,
  formatCompactUsdt,
  formatCountdown,
  formatUtcDateTime,
  probBarWidth,
} from "../../lib/format";
import type { MarketSummary } from "../../lib/types";
import { StatusBadge } from "../ui/StatusBadge";
import { MarketIcon } from "./MarketIcon";
import { MiniSparkline } from "./MiniSparkline";
import { ShareMarketButton } from "./ShareMarketButton";
import { WatchlistButton } from "./WatchlistButton";

const CATEGORY_LABEL: Record<string, string> = {
  crypto: "Crypto",
  sports: "Sports",
  esports: "Esports",
  culture: "Culture",
  macro: "Macro",
};

export function MarketCard({ market, nowSec }: { market: MarketSummary; nowSec: number | null }) {
  const p0Width = probBarWidth(market.spotPrices[0]);
  const p0Cents = formatCents(market.spotPrices[0]);
  const p1Cents = formatCents(market.spotPrices[1]);
  const categoryLabel = CATEGORY_LABEL[market.category] ?? "Market";

  return (
    <div className="surface-card group relative flex flex-col justify-between rounded-xl p-4.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-border-strong hover:bg-elevated/45">
      <div className="space-y-3.5">
        {/* Top Row: Category + Status + Countdown + Share Icon */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
              {categoryLabel}
            </span>
            <StatusBadge status={market.status} />
          </div>
          <div className="relative z-10 flex items-center gap-1">
            <span className="mr-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-ink-muted tabular-nums">
              <LuClock className="h-3 w-3" />
              {nowSec !== null
                ? formatCountdown(market.cutoffTime, nowSec)
                : formatUtcDateTime(market.cutoffTime)}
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
          <h3 className="line-clamp-2 min-h-[2.65rem] flex-1 text-[15px] font-semibold leading-snug tracking-[-0.01em] text-ink transition-colors group-hover:text-accent">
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
            <div className="flex items-center justify-between rounded-lg border border-up/20 bg-up-soft px-3 py-2 transition-colors group-hover:border-up/40">
              <span className="text-xs font-semibold text-up">{market.outcomes[0]}</span>
              <span className="font-mono text-sm font-bold text-up">{p0Cents}</span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-down/20 bg-down-soft px-3 py-2 transition-colors group-hover:border-down/40">
              <span className="text-xs font-semibold text-down">{market.outcomes[1]}</span>
              <span className="font-mono text-sm font-bold text-down">{p1Cents}</span>
            </div>
          </div>

          <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-down-soft">
            <div
              className="h-full bg-up transition-all duration-300"
              style={{ width: `${Math.min(Math.max(p0Width, 2), 98)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Footer: Volume + Mini Sparkline + Inspect */}
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-hairline pt-3 text-xs text-ink-muted tabular-nums">
        <span className="font-mono font-medium text-ink-secondary">
          {formatCompactUsdt(market.volume24hUnits)} Vol.
        </span>
        <div className="flex items-center gap-3">
          <MiniSparkline points={market.sparkline} width={58} height={20} />
          <span className="inline-flex items-center gap-1 font-medium text-ink-muted transition-colors group-hover:text-ink">
            Inspect
            <LuArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent" />
          </span>
        </div>
      </div>
    </div>
  );
}
