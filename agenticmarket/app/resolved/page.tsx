import Link from "next/link";
import { Suspense } from "react";
import { MarketIcon } from "../../components/markets/MarketIcon";
import { PageHeader } from "../../components/ui/PageHeader";
import { StatusBadge } from "../../components/ui/StatusBadge";
import { fetchResolvedMarkets } from "../../lib/api";
import {
  formatOraclePrice8,
  formatProbPercent,
  formatUtcDateTime,
  truncateAddress,
} from "../../lib/format";

async function ResolvedList() {
  const res = await fetchResolvedMarkets(50);

  if (!res.ok) {
    return (
      <div className="surface-card rounded-xl p-10 text-center text-xs text-ink-muted">
        Resolved market history is temporarily unavailable. Please try again shortly.
      </div>
    );
  }

  if (res.data.items.length === 0) {
    return (
      <div className="surface-card rounded-xl p-10 text-center text-xs text-ink-muted">
        No settled markets yet. Completed markets will appear here automatically.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {res.data.items.map((item) => (
        <div
          key={item.marketId}
          className="surface-card rounded-xl p-4.5 transition-colors hover:border-border-strong"
        >
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <MarketIcon
                iconKey={item.iconKey}
                imageUrl={item.imageUrl}
                category={item.category}
                marketType={item.marketType}
                title={item.title}
                size="sm"
              />
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <StatusBadge status={item.status} />
                  {item.settledAt && (
                    <span className="font-mono text-[11px] text-ink-muted">
                      Settled {formatUtcDateTime(item.settledAt)}
                    </span>
                  )}
                </div>
                <Link
                  href={`/market/${item.marketId}`}
                  className="block text-[15px] font-semibold tracking-[-0.01em] text-ink transition-colors hover:text-accent"
                >
                  {item.title}
                </Link>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs tabular-nums">
              <div className="text-right">
                <div className="text-[11px] text-ink-muted">Result</div>
                {item.status === "final" && item.outcome !== null ? (
                  <span className="font-bold text-up">
                    {item.outcomes[item.outcome] ?? `Outcome ${item.outcome}`}
                  </span>
                ) : item.frozenTwap ? (
                  <span className="font-semibold text-ink-secondary">
                    Refunded ({formatProbPercent(item.frozenTwap[0])} /{" "}
                    {formatProbPercent(item.frozenTwap[1])})
                  </span>
                ) : (
                  <span className="text-ink-muted">Refunded</span>
                )}
              </div>

              {item.endPrice && item.endPrice !== "0" && (
                <div className="text-right">
                  <div className="text-[11px] text-ink-muted">Final Price</div>
                  <div className="font-mono font-semibold text-ink">
                    {formatOraclePrice8(item.endPrice)}
                  </div>
                </div>
              )}
            </div>
          </div>

          {(item.evidenceHash || item.rulingHash) && (
            <details className="mt-3 border-t border-hairline pt-2 text-[11px] text-ink-muted">
              <summary className="cursor-pointer font-medium hover:text-ink">
                View on-chain proof
              </summary>
              <div className="mt-1.5 flex flex-wrap gap-4 font-mono">
                {item.evidenceHash && (
                  <span>Evidence: {truncateAddress(item.evidenceHash, 10, 8)}</span>
                )}
                {item.rulingHash && <span>Ruling: {truncateAddress(item.rulingHash, 10, 8)}</span>}
              </div>
            </details>
          )}
        </div>
      ))}
    </div>
  );
}

export default function ResolvedPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Settlement History"
        title="Resolved Markets"
        description="Completed predictions with verified final outcomes, settlement timestamps, and fair refund records."
      />

      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface" />}>
        <ResolvedList />
      </Suspense>
    </div>
  );
}
