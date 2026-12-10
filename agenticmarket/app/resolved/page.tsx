import Link from "next/link";
import { Suspense } from "react";
import { DashboardShell } from "../../components/layout/DashboardShell";
import { MarketIcon } from "../../components/markets/MarketIcon";
import { PageHeader } from "../../components/ui/PageHeader";
import { StatusBadge } from "../../components/ui/StatusBadge";
import { fetchMarkets, fetchResolvedMarkets } from "../../lib/api";
import {
  formatOraclePrice8,
  formatProbPercent,
  formatUtcDateTime,
  truncateAddress,
} from "../../lib/format";

async function ResolvedList() {
  const [res, dirRes] = await Promise.all([fetchResolvedMarkets(50), fetchMarkets({ limit: 100 })]);

  if (!res.ok) {
    return (
      <div className="surface-card p-10 text-center text-xs font-medium text-ink-secondary">
        Resolved market history is temporarily unavailable. Please try again shortly.
      </div>
    );
  }

  const pendingSettlementCount = dirRes.ok
    ? (dirRes.data.meta?.closedCount ?? 0) + (dirRes.data.meta?.resolvingCount ?? 0)
    : 0;

  const lifecycleBanner = (
    <div className="surface-card space-y-2 bg-chart-3/25 p-4 text-xs leading-relaxed text-foreground sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-heading text-sm font-bold">
          Settlement Lifecycle: Live → Closed → Resolving → Settled
        </span>
        {pendingSettlementCount > 0 && (
          <Link
            href="/market"
            className="inline-flex w-fit items-center rounded-base border-2 border-border bg-secondary-background px-2.5 py-1 font-mono text-[11px] font-bold text-foreground shadow-brutal-sm hover:bg-main hover:text-black"
          >
            {pendingSettlementCount} awaiting proposal or dispute window
          </Link>
        )}
      </div>
      <p className="text-ink-secondary">
        Markets marked <strong className="text-foreground">Closed</strong> have stopped trading and
        are waiting for outcome proposal. Markets marked{" "}
        <strong className="text-foreground">Resolving</strong> have a proposed outcome in a public
        challenge window. Once finalized, markets move here as{" "}
        <strong className="text-foreground">Settled</strong> or{" "}
        <strong className="text-foreground">Refunded</strong> for permissionless USDC redemption.
      </p>
    </div>
  );

  if (res.data.items.length === 0) {
    return (
      <div className="flex flex-col gap-5">
        {lifecycleBanner}
        <div className="surface-card p-10 text-center text-xs font-medium text-ink-muted">
          No settled markets yet. Completed markets will appear here automatically after their
          dispute window finalizes.
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {lifecycleBanner}
      {res.data.items.map((item) => (
        <div key={item.marketId} className="surface-card brutal-press p-4 sm:p-6">
          <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
            <div className="flex min-w-0 items-start gap-3">
              <MarketIcon
                iconKey={item.iconKey}
                imageUrl={item.imageUrl}
                category={item.category}
                marketType={item.marketType}
                title={item.title}
                size="sm"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={item.status} />
                  {item.settledAt && (
                    <span className="font-mono text-[11px] text-ink-muted">
                      · {formatUtcDateTime(item.settledAt)}
                    </span>
                  )}
                </div>
                <Link
                  href={`/market/${item.marketId}`}
                  className="block break-words text-sm font-semibold tracking-[-0.01em] text-ink transition-colors hover:text-accent sm:text-[15px]"
                >
                  {item.title}
                </Link>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t-2 border-border pt-3 text-xs tabular-nums md:justify-end md:border-t-0 md:pt-0">
              <div className="text-left md:text-right">
                <div className="text-[11px] font-bold uppercase text-ink-muted">Result</div>
                {item.status === "final" && item.outcome !== null ? (
                  <span className="mt-0.5 inline-flex w-fit items-center rounded-base border border-border bg-chart-4 px-2 py-0.5 font-bold text-black whitespace-nowrap">
                    {item.outcomes[item.outcome] ?? `Outcome ${item.outcome}`}
                  </span>
                ) : item.frozenTwap ? (
                  <span className="mt-0.5 inline-flex w-fit items-center rounded-base border border-border bg-background px-2 py-0.5 font-bold text-foreground whitespace-nowrap">
                    Refunded ({formatProbPercent(item.frozenTwap[0])} /{" "}
                    {formatProbPercent(item.frozenTwap[1])})
                  </span>
                ) : (
                  <span className="font-bold text-ink-muted">Refunded</span>
                )}
              </div>

              {item.endPrice && item.endPrice !== "0" && (
                <div className="text-left md:text-right">
                  <div className="text-[11px] font-bold uppercase text-ink-muted">Final Price</div>
                  <div className="font-mono font-bold text-foreground">
                    {formatOraclePrice8(item.endPrice)}
                  </div>
                </div>
              )}
            </div>
          </div>

          {(item.evidenceHash || item.rulingHash) && (
            <details className="mt-3 border-t-2 border-border pt-2.5 text-[11px] text-ink-secondary">
              <summary className="cursor-pointer font-bold hover:text-foreground">
                View on-chain proof
              </summary>
              <div className="mt-1.5 flex flex-wrap gap-4 font-mono font-medium">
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
    <div>
      <PageHeader
        eyebrow="Settlement History"
        title="Resolved Markets"
        description="Completed predictions with verified final outcomes, settlement timestamps, and fair refund records."
      />

      <DashboardShell>
        <Suspense
          fallback={
            <div className="surface-card space-y-3 p-6">
              <div className="h-5 w-48 animate-pulse rounded bg-background" />
              <div className="h-16 w-full animate-pulse rounded bg-background" />
            </div>
          }
        >
          <ResolvedList />
        </Suspense>
      </DashboardShell>
    </div>
  );
}
