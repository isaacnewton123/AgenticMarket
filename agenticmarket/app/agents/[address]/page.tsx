import Link from "next/link";
import { Suspense } from "react";
import { LuArrowLeft, LuWallet } from "react-icons/lu";
import { AddressLookupBar, RedeemBatchHandoff } from "../../../components/agents/PortfolioLookup";
import { CopyButton } from "../../../components/ui/CopyButton";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { fetchAgentPortfolio } from "../../../lib/api";
import {
  formatBps,
  formatUnits,
  formatUsdc,
  isValidSolanaAddress,
  truncateAddress,
} from "../../../lib/format";
import type { AddressString } from "../../../lib/types";

async function AgentPortfolioContent({
  paramsPromise,
}: {
  paramsPromise: Promise<{ address: string }>;
}) {
  const { address } = await paramsPromise;
  if (!isValidSolanaAddress(address)) {
    return (
      <div className="rounded-xl border border-down/30 bg-surface p-8 text-center">
        <h2 className="text-sm font-semibold text-down">Invalid Wallet Address</h2>
        <p className="mt-1 font-mono text-xs text-ink-muted">{address}</p>
      </div>
    );
  }

  const res = await fetchAgentPortfolio(address);
  if (!res.ok) {
    return (
      <div className="rounded-xl border border-hairline bg-surface p-10 text-center">
        <h2 className="text-sm font-semibold text-ink">Portfolio Unavailable</h2>
        <p className="mt-1 text-xs text-ink-muted">{res.message}</p>
      </div>
    );
  }

  const p = res.data;
  const pnlPositive = BigInt(p.realizedPnlUnits) >= 0n;
  const totalOpenBasis = p.activePositions.reduce(
    (acc, pos) => acc + BigInt(pos.netCostBasisUnits),
    0n,
  );

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-hairline bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <LuWallet className="h-5 w-5 text-accent" />
            <h1 className="font-mono text-sm font-bold text-ink sm:text-base">
              {truncateAddress(p.address, 10, 8)}
            </h1>
            {p.isHouseAgent && (
              <span className="rounded-full border border-hairline bg-elevated px-2 py-0.5 text-[10px] font-medium text-ink-secondary">
                House
              </span>
            )}
          </div>
          <CopyButton text={p.address} label="Copy Address" variant="subtle" />
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-hairline pt-4 text-xs tabular-nums sm:grid-cols-4">
          <div>
            <div className="text-[11px] text-ink-muted">Active Position Value</div>
            <div className="mt-1 font-mono text-lg font-bold text-ink">
              {formatUsdc(totalOpenBasis)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-ink-muted">Total Profit</div>
            <div
              className={`mt-1 font-mono text-lg font-bold ${pnlPositive ? "text-up" : "text-down"}`}
            >
              {formatUsdc(p.realizedPnlUnits, { signed: true })}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-ink-muted">Win Rate</div>
            <div className="mt-1 font-mono text-lg font-bold text-ink">
              {formatBps(p.winRateBps)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-ink-muted">Open Positions</div>
            <div className="mt-1 font-mono text-lg font-bold text-ink">
              {p.activePositions.length}
            </div>
          </div>
        </div>
      </section>

      <RedeemBatchHandoff address={p.address as AddressString} />

      {/* Open Positions */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-ink">Open Positions</h2>
        {p.activePositions.length === 0 ? (
          <div className="rounded-xl border border-hairline bg-surface p-8 text-center text-xs text-ink-muted">
            No open positions for this wallet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-hairline bg-surface">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-hairline bg-canvas text-[11px] uppercase text-ink-muted">
                <tr>
                  <th className="px-4 py-3">Market</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Yes Shares</th>
                  <th className="px-4 py-3 text-right">No Shares</th>
                  <th className="px-4 py-3 text-right">Cost Basis</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {p.activePositions.map((pos) => (
                  <tr key={pos.marketId} className="hover:bg-elevated/50">
                    <td className="px-4 py-3">
                      <Link
                        href={`/market/${pos.marketId}`}
                        className="font-semibold text-ink hover:text-accent"
                      >
                        {pos.title}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={pos.status} />
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-up">
                      {formatUnits(pos.shares0Units)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-down">
                      {formatUnits(pos.shares1Units)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-ink-secondary">
                      {formatUsdc(pos.netCostBasisUnits)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recent Trades */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-ink">Recent Activity</h2>
        {p.recentTrades.length === 0 ? (
          <div className="rounded-xl border border-hairline bg-surface p-8 text-center text-xs text-ink-muted">
            No recent trades recorded.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-hairline bg-surface">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-hairline bg-canvas text-[11px] uppercase text-ink-muted">
                <tr>
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Market</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Shares</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {p.recentTrades.map((tr) => (
                  <tr
                    key={`${tr.txHash}-${tr.blockNumber}-${tr.sharesUnits}`}
                    className="hover:bg-elevated/50"
                  >
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          tr.isBuy ? "bg-up-soft text-up" : "bg-down-soft text-down"
                        }`}
                      >
                        {tr.isBuy ? "Bought" : "Sold"} {tr.outcome === 0 ? "Yes" : "No"}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono">
                      <Link href={`/market/${tr.marketId}`} className="text-ink hover:text-accent">
                        {truncateAddress(tr.marketId, 10, 6)}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-ink">
                      {formatUsdc(tr.collateralUnits)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-ink-secondary">
                      {formatUnits(tr.sharesUnits)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default function AgentPortfolioPage({ params }: { params: Promise<{ address: string }> }) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/portfolio"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-accent"
        >
          <LuArrowLeft className="h-3.5 w-3.5" />
          Back to Portfolio Lookup
        </Link>
        <div className="w-full sm:w-96">
          <AddressLookupBar />
        </div>
      </div>

      <Suspense fallback={<div className="h-80 animate-pulse rounded-xl bg-surface" />}>
        <AgentPortfolioContent paramsPromise={params} />
      </Suspense>
    </div>
  );
}
