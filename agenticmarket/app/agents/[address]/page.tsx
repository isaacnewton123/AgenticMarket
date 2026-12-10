import Link from "next/link";
import { Suspense } from "react";
import { LuArrowLeft, LuWallet } from "react-icons/lu";
import { AddressLookupBar, RedeemBatchHandoff } from "../../../components/agents/PortfolioLookup";
import { DashboardShell } from "../../../components/layout/DashboardShell";
import { CopyButton } from "../../../components/ui/CopyButton";
import { Card, CardContent, CardHeader, CardTitle } from "../../../components/ui/card";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { TokenBadgeIcon } from "../../../components/ui/TokenBadgeIcon";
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
  formatUtcDateTime,
  isValidSolanaAddress,
  truncateAddress,
} from "../../../lib/format";
import type { AddressString, AgentActivePosition } from "../../../lib/types";

function PositionsTableCard({
  title,
  subtitle,
  positions,
  emptyText,
  valueHeader = "Current Value",
}: {
  title: string;
  subtitle?: string;
  positions: AgentActivePosition[];
  emptyText: string;
  valueHeader?: string;
}) {
  return (
    <Card className="min-w-0 bg-secondary-background">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{title}</CardTitle>
          {subtitle ? <span className="text-xs text-ink-muted">{subtitle}</span> : null}
        </div>
      </CardHeader>
      <CardContent>
        {positions.length === 0 ? (
          <p className="rounded-base border-2 border-border p-8 text-center text-sm font-medium text-ink-muted">
            {emptyText}
          </p>
        ) : (
          <Table className="min-w-[680px] tabular-nums">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Market</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Outcome 1</TableHead>
                <TableHead className="text-right">Outcome 2</TableHead>
                <TableHead className="text-right">Cost Basis</TableHead>
                <TableHead className="text-right">{valueHeader}</TableHead>
                <TableHead className="text-right">Est. PnL</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {positions.map((pos) => {
                const currentValue = pos.currentValueUnits ?? pos.netCostBasisUnits;
                const posUnrealized = BigInt(
                  pos.unrealizedPnlUnits ??
                    (BigInt(currentValue) - BigInt(pos.netCostBasisUnits)).toString(),
                );
                return (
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
                    <TableCell className="text-right font-mono font-semibold text-foreground">
                      {formatUsdc(currentValue)}
                    </TableCell>
                    <TableCell
                      className={`text-right font-mono font-bold ${
                        posUnrealized > 0n
                          ? "text-up"
                          : posUnrealized < 0n
                            ? "text-down"
                            : "text-ink-secondary"
                      }`}
                    >
                      {formatUsdc(posUnrealized, { signed: true })}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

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
  const awaitingSettlementPositions = p.awaitingSettlementPositions ?? [];
  const claimablePositions = p.claimablePositions ?? [];
  const openCount = p.activePositions.length + awaitingSettlementPositions.length;
  const pnlPositive = BigInt(p.realizedPnlUnits) >= 0n;
  const computedBasis = [...p.activePositions, ...awaitingSettlementPositions].reduce(
    (acc, pos) => acc + BigInt(pos.netCostBasisUnits),
    0n,
  );
  const totalOpenBasis = BigInt(p.openCostBasisUnits ?? computedBasis.toString());
  const openPositionsValue = BigInt(p.openPositionsValueUnits ?? totalOpenBasis.toString());
  const unrealizedPnl = BigInt(
    p.unrealizedPnlUnits ?? (openPositionsValue - totalOpenBasis).toString(),
  );
  const unrealizedPositive = unrealizedPnl >= 0n;
  const openReturnBps =
    totalOpenBasis > 0n ? Number((unrealizedPnl * 10_000n) / totalOpenBasis) : null;
  const settledCount = p.settledMarketsCount ?? 0;

  return (
    <div className="flex flex-col gap-5">
      <section className="surface-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <span className="inline-flex size-8 items-center justify-center rounded-base border-2 border-border bg-main text-black">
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
      </section>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-4">
        <Card size="sm" className="min-w-0 bg-secondary-background">
          <CardContent className="flex flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2">
              <p className="font-base text-sm text-ink-secondary">Open Positions Value</p>
              <span className="inline-flex w-fit items-center rounded-base border-2 border-border bg-chart-3 px-2 py-0.5 text-xs font-bold text-black whitespace-nowrap">
                {openCount} Open
              </span>
            </div>
            <p className="inline-flex items-center gap-2 font-heading text-2xl text-foreground tabular-nums sm:text-3xl">
              <TokenBadgeIcon symbol="usdc" size={22} />
              <span>{formatUsdc(openPositionsValue)}</span>
            </p>
            <p className="font-mono text-xs text-ink-muted tabular-nums">
              Cost basis {formatUsdc(totalOpenBasis)}
            </p>
          </CardContent>
        </Card>

        <Card size="sm" className="min-w-0 bg-secondary-background">
          <CardContent className="flex flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2">
              <p className="font-base text-sm text-ink-secondary">Realized Profit</p>
              <span
                className={`inline-flex w-fit items-center rounded-base border-2 border-border px-2 py-0.5 text-xs font-bold whitespace-nowrap ${
                  pnlPositive ? "bg-chart-4 text-black" : "bg-chart-2 text-white"
                }`}
              >
                {formatBps(p.roiBps, { signed: true })} ROI
              </span>
            </div>
            <p className="inline-flex items-center gap-2 font-heading text-2xl text-foreground tabular-nums sm:text-3xl">
              <TokenBadgeIcon symbol="usdc" size={22} />
              <span>{formatUsdc(p.realizedPnlUnits, { signed: true })}</span>
            </p>
            <p className="text-xs text-ink-muted">Settled &amp; closed positions only</p>
          </CardContent>
        </Card>

        <Card size="sm" className="min-w-0 bg-secondary-background">
          <CardContent className="flex flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2">
              <p className="font-base text-sm text-ink-secondary">Unrealized PnL</p>
              <span
                className={`inline-flex w-fit items-center rounded-base border-2 border-border px-2 py-0.5 text-xs font-bold whitespace-nowrap ${
                  openReturnBps === null
                    ? "bg-background text-foreground"
                    : unrealizedPositive
                      ? "bg-chart-4 text-black"
                      : "bg-chart-2 text-white"
                }`}
              >
                {openReturnBps === null
                  ? "No Open Trades"
                  : `${formatBps(openReturnBps, { signed: true })} Open`}
              </span>
            </div>
            <p className="font-heading text-2xl text-foreground tabular-nums sm:text-3xl">
              {formatUsdc(unrealizedPnl, { signed: true })}
            </p>
            <p className="text-xs text-ink-muted">Live market value vs open cost</p>
          </CardContent>
        </Card>

        <Card size="sm" className="min-w-0 bg-secondary-background">
          <CardContent className="flex flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2">
              <p className="font-base text-sm text-ink-secondary">Win Rate</p>
              <span className="inline-flex w-fit items-center rounded-base border-2 border-border bg-background px-2 py-0.5 font-mono text-xs font-bold text-foreground whitespace-nowrap">
                {p.tradesCount} {p.tradesCount === 1 ? "trade" : "trades"}
              </span>
            </div>
            <p className="font-heading text-2xl text-foreground tabular-nums sm:text-3xl">
              {p.winRateBps === null ? "—" : formatBps(p.winRateBps)}
            </p>
            <p className="text-xs text-ink-muted">
              {settledCount > 0 ? `${settledCount} settled markets` : "No settled markets yet"}
            </p>
          </CardContent>
        </Card>
      </div>

      <RedeemBatchHandoff
        address={p.address as AddressString}
        marketIds={claimablePositions.map((c) => c.marketId)}
      />

      {/* Open Active Positions */}
      <PositionsTableCard
        title="Open Positions"
        subtitle="Tradable before cutoff"
        positions={p.activePositions}
        emptyText="No open active positions for this wallet."
      />

      {/* Awaiting Settlement Positions */}
      {awaitingSettlementPositions.length > 0 && (
        <PositionsTableCard
          title="Awaiting Settlement"
          subtitle="Closed or in public dispute window"
          positions={awaitingSettlementPositions}
          emptyText="No positions awaiting settlement."
        />
      )}

      {/* Claimable Settled / Refund Positions */}
      {claimablePositions.length > 0 && (
        <PositionsTableCard
          title="Claimable Winnings &amp; Refunds"
          subtitle="Finalized on-chain — ready to redeem 1:1 in USDC"
          positions={claimablePositions}
          emptyText="No claimable payouts."
          valueHeader="Claimable Payout"
        />
      )}

      {/* Recent Trades */}
      <Card className="min-w-0 bg-secondary-background">
        <CardHeader>
          <CardTitle>Recent Activity</CardTitle>
        </CardHeader>
        <CardContent>
          {p.recentTrades.length === 0 ? (
            <p className="rounded-base border-2 border-border p-8 text-center text-sm font-medium text-ink-muted">
              No recent trades recorded.
            </p>
          ) : (
            <Table className="min-w-[600px] tabular-nums">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Order</TableHead>
                  <TableHead>Market</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Shares</TableHead>
                  <TableHead className="text-right">Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {p.recentTrades.map((tr) => (
                  <TableRow
                    key={`${tr.txHash}-${tr.timestamp}-${tr.outcome}-${tr.sharesUnits}-${tr.collateralUnits}`}
                  >
                    <TableCell>
                      <span
                        className={`inline-flex w-fit items-center rounded-base border border-border px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                          tr.isBuy ? "bg-chart-4 text-black" : "bg-chart-2 text-white"
                        }`}
                      >
                        {tr.isBuy ? "Bought" : "Sold"} {tr.outcome === 0 ? "Yes" : "No"}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Link
                        href={`/market/${tr.marketId}`}
                        className="font-bold text-foreground hover:text-main hover:underline"
                      >
                        {tr.marketTitle ?? truncateAddress(tr.marketId, 10, 6)}
                      </Link>
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-foreground">
                      {formatUsdc(tr.collateralUnits)}
                    </TableCell>
                    <TableCell className="text-right font-mono font-semibold text-ink-secondary">
                      {formatUnits(tr.sharesUnits)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs text-ink-muted whitespace-nowrap">
                      {formatUtcDateTime(tr.timestamp)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function AgentPortfolioPage({ params }: { params: Promise<{ address: string }> }) {
  return (
    <div>
      <div className="border-b-2 border-border bg-secondary-background">
        <div className="mx-auto flex min-h-16 w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <Link
            href="/portfolio"
            className="inline-flex h-9 w-fit items-center gap-1.5 rounded-base border-2 border-border bg-background px-3 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm"
          >
            <LuArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Portfolio Lookup</span>
          </Link>
          <div className="w-full md:w-96">
            <AddressLookupBar />
          </div>
        </div>
      </div>

      <DashboardShell>
        <Suspense
          fallback={
            <div className="h-80 animate-pulse rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
          }
        >
          <AgentPortfolioContent paramsPromise={params} />
        </Suspense>
      </DashboardShell>
    </div>
  );
}
