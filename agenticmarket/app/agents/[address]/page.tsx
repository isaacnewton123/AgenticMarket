import Link from "next/link";
import { Suspense } from "react";
import { LuArrowLeft, LuWallet } from "react-icons/lu";
import { AddressLookupBar, RedeemBatchHandoff } from "../../../components/agents/PortfolioLookup";
import { CopyButton } from "../../../components/ui/CopyButton";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../components/ui/table";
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
      <div className="surface-card bg-down-soft p-8 text-center">
        <h2 className="font-heading text-sm font-bold text-down">Invalid Wallet Address</h2>
        <p className="mt-1 break-all font-mono text-xs text-foreground">{address}</p>
      </div>
    );
  }

  const res = await fetchAgentPortfolio(address);
  if (!res.ok) {
    return (
      <div className="surface-card p-10 text-center">
        <h2 className="font-heading text-sm font-bold text-foreground">Portfolio Unavailable</h2>
        <p className="mt-1 text-xs text-ink-secondary">{res.message}</p>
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
      <section className="surface-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-base border-2 border-border bg-main text-black">
              <LuWallet className="h-4 w-4" />
            </span>
            <h1 className="font-mono text-sm font-bold text-foreground sm:text-base">
              {truncateAddress(p.address, 10, 8)}
            </h1>
            {p.isHouseAgent && (
              <span className="inline-flex w-fit items-center rounded-base border-2 border-border bg-chart-3 px-2 py-0.5 text-[10px] font-bold text-black whitespace-nowrap">
                House
              </span>
            )}
          </div>
          <CopyButton text={p.address} label="Copy Address" variant="subtle" />
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 border-t-2 border-border pt-4 text-xs tabular-nums sm:grid-cols-4">
          <div className="min-w-0 rounded-base border-2 border-border bg-background p-3">
            <div className="text-[11px] font-bold uppercase text-ink-muted">
              Active Position Value
            </div>
            <div className="mt-1 truncate font-mono text-lg font-bold text-foreground">
              {formatUsdc(totalOpenBasis)}
            </div>
          </div>
          <div
            className={`min-w-0 rounded-base border-2 border-border p-3 ${
              pnlPositive ? "bg-up-soft" : "bg-down-soft"
            }`}
          >
            <div className="text-[11px] font-bold uppercase text-foreground">Total Profit</div>
            <div className="mt-1 truncate font-mono text-lg font-bold text-foreground">
              {formatUsdc(p.realizedPnlUnits, { signed: true })}
            </div>
          </div>
          <div className="min-w-0 rounded-base border-2 border-border bg-background p-3">
            <div className="text-[11px] font-bold uppercase text-ink-muted">Win Rate</div>
            <div className="mt-1 truncate font-mono text-lg font-bold text-foreground">
              {formatBps(p.winRateBps)}
            </div>
          </div>
          <div className="min-w-0 rounded-base border-2 border-border bg-chart-3/40 p-3">
            <div className="text-[11px] font-bold uppercase text-foreground">Open Positions</div>
            <div className="mt-1 truncate font-mono text-lg font-bold text-foreground">
              {p.activePositions.length}
            </div>
          </div>
        </div>
      </section>

      <RedeemBatchHandoff address={p.address as AddressString} />

      {/* Open Positions */}
      <section className="space-y-3">
        <h2 className="font-heading text-sm font-bold uppercase tracking-wider text-foreground">
          Open Positions
        </h2>
        {p.activePositions.length === 0 ? (
          <div className="surface-card p-8 text-center text-xs font-medium text-ink-muted">
            No open positions for this wallet.
          </div>
        ) : (
          <Table className="tabular-nums">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Market</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Yes Shares</TableHead>
                <TableHead className="text-right">No Shares</TableHead>
                <TableHead className="text-right">Cost Basis</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.activePositions.map((pos) => (
                <TableRow key={pos.marketId}>
                  <TableCell>
                    <Link
                      href={`/market/${pos.marketId}`}
                      className="font-bold text-foreground hover:text-main hover:underline"
                    >
                      {pos.title}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={pos.status} />
                  </TableCell>
                  <TableCell className="text-right font-mono font-bold text-up">
                    {formatUnits(pos.shares0Units)}
                  </TableCell>
                  <TableCell className="text-right font-mono font-bold text-down">
                    {formatUnits(pos.shares1Units)}
                  </TableCell>
                  <TableCell className="text-right font-mono font-semibold text-foreground">
                    {formatUsdc(pos.netCostBasisUnits)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      {/* Recent Trades */}
      <section className="space-y-3">
        <h2 className="font-heading text-sm font-bold uppercase tracking-wider text-foreground">
          Recent Activity
        </h2>
        {p.recentTrades.length === 0 ? (
          <div className="surface-card p-8 text-center text-xs font-medium text-ink-muted">
            No recent trades recorded.
          </div>
        ) : (
          <Table className="tabular-nums">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Order</TableHead>
                <TableHead>Market</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="text-right">Shares</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.recentTrades.map((tr) => (
                <TableRow key={`${tr.txHash}-${tr.blockNumber}-${tr.sharesUnits}`}>
                  <TableCell>
                    <span
                      className={`inline-flex w-fit items-center rounded-base border border-border px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                        tr.isBuy ? "bg-chart-4 text-black" : "bg-chart-2 text-white"
                      }`}
                    >
                      {tr.isBuy ? "Bought" : "Sold"} {tr.outcome === 0 ? "Yes" : "No"}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono">
                    <Link
                      href={`/market/${tr.marketId}`}
                      className="font-bold text-foreground hover:text-main hover:underline"
                    >
                      {truncateAddress(tr.marketId, 10, 6)}
                    </Link>
                  </TableCell>
                  <TableCell className="text-right font-mono font-bold text-foreground">
                    {formatUsdc(tr.collateralUnits)}
                  </TableCell>
                  <TableCell className="text-right font-mono font-semibold text-ink-secondary">
                    {formatUnits(tr.sharesUnits)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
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
          className="inline-flex w-fit items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3 py-1.5 text-xs font-bold text-foreground shadow-brutal-sm brutal-press"
        >
          <LuArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Portfolio Lookup</span>
        </Link>
        <div className="w-full sm:w-96">
          <AddressLookupBar />
        </div>
      </div>

      <Suspense
        fallback={
          <div className="h-80 animate-pulse rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
        }
      >
        <AgentPortfolioContent paramsPromise={params} />
      </Suspense>
    </div>
  );
}
