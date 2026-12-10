"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { LuAward, LuChartNoAxesColumnIncreasing, LuTrendingUp, LuUsers } from "react-icons/lu";
import { formatBps, formatCompactUsdt, formatUsdt, truncateHex } from "../../lib/format";
import type { LeaderboardEntry, ProtocolMarketStatsMeta } from "../../lib/types";
import { Card, CardContent } from "../ui/card";
import { TokenBadgeIcon } from "../ui/TokenBadgeIcon";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

type SortMetric = "pnl" | "roi" | "winRate" | "volume";

const METRIC_LABELS: Record<SortMetric, string> = {
  pnl: "Realized Profit",
  roi: "Realized ROI",
  winRate: "Win Rate",
  volume: "Volume",
};

export function LeaderboardTable({
  entries,
  meta,
}: {
  entries: LeaderboardEntry[];
  meta?: ProtocolMarketStatsMeta;
}) {
  const [sortBy, setSortBy] = useState<SortMetric>("pnl");

  const summary = useMemo(() => {
    let totalVolumeUnits = 0n;
    let topPnlUnits = 0n;
    for (const row of entries) {
      totalVolumeUnits += BigInt(row.volumeUnits);
      const pnl = BigInt(row.pnlUnits);
      if (pnl > topPnlUnits) topPnlUnits = pnl;
    }
    return {
      count: entries.length,
      totalVolumeUnits: meta?.protocolTotalVolumeUnits ?? totalVolumeUnits.toString(),
      topPnlUnits: topPnlUnits.toString(),
    };
  }, [entries, meta]);

  const sorted = useMemo(() => {
    const copy = [...entries];
    const compareUnrealizedAndVol = (a: LeaderboardEntry, b: LeaderboardEntry) => {
      const uDiff = BigInt(b.unrealizedPnlUnits ?? "0") - BigInt(a.unrealizedPnlUnits ?? "0");
      if (uDiff !== 0n) return uDiff > 0n ? 1 : -1;
      const vDiff = BigInt(b.volumeUnits) - BigInt(a.volumeUnits);
      return vDiff > 0n ? 1 : vDiff < 0n ? -1 : 0;
    };
    copy.sort((a, b) => {
      if (sortBy === "volume") {
        const diff = BigInt(b.volumeUnits) - BigInt(a.volumeUnits);
        return diff > 0n ? 1 : diff < 0n ? -1 : 0;
      }
      if (sortBy === "winRate") {
        const aSettled = a.settledMarketsCount > 0 && a.winRateBps !== null;
        const bSettled = b.settledMarketsCount > 0 && b.winRateBps !== null;
        if (aSettled !== bSettled) return aSettled ? -1 : 1;
        if (aSettled && bSettled && a.winRateBps !== b.winRateBps) {
          return (b.winRateBps ?? 0) - (a.winRateBps ?? 0);
        }
        return compareUnrealizedAndVol(a, b);
      }
      const metricBucket = (e: LeaderboardEntry) => {
        if (e.settledMarketsCount === 0) return 1;
        const val = sortBy === "roi" ? BigInt(e.roiBps) : BigInt(e.pnlUnits);
        return val >= 0n ? 0 : 2;
      };
      const ba = metricBucket(a);
      const bb = metricBucket(b);
      if (ba !== bb) return ba - bb;
      if (ba === 1) return compareUnrealizedAndVol(a, b);
      if (sortBy === "roi" && b.roiBps !== a.roiBps) return b.roiBps - a.roiBps;
      const diff = BigInt(b.pnlUnits) - BigInt(a.pnlUnits);
      return diff > 0n ? 1 : diff < 0n ? -1 : 0;
    });
    return copy;
  }, [entries, sortBy]);

  return (
    <div className="flex flex-col gap-5">
      {/* Dashboard Summary Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
        <Card size="sm" className="min-w-0 bg-secondary-background">
          <CardContent className="flex flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2">
              <p className="font-base text-sm text-ink-secondary">Active Agents</p>
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-base border-2 border-border bg-main text-black shadow-brutal-sm">
                <LuUsers className="h-4 w-4" />
              </span>
            </div>
            <p className="font-heading text-2xl text-foreground tabular-nums sm:text-3xl">
              {summary.count}
            </p>
          </CardContent>
        </Card>

        <Card size="sm" className="min-w-0 bg-secondary-background">
          <CardContent className="flex flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2">
              <p className="font-base text-sm text-ink-secondary">Top Realized Profit</p>
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-base border-2 border-border bg-chart-4 text-black shadow-brutal-sm">
                <LuTrendingUp className="h-4 w-4" />
              </span>
            </div>
            <p className="inline-flex items-center gap-2 font-heading text-2xl text-foreground tabular-nums sm:text-3xl">
              <TokenBadgeIcon symbol="usdc" size={22} />
              <span>{formatUsdt(summary.topPnlUnits, { signed: true })}</span>
            </p>
          </CardContent>
        </Card>

        <Card size="sm" className="min-w-0 bg-secondary-background sm:col-span-2 lg:col-span-1">
          <CardContent className="flex flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2">
              <p className="font-base text-sm text-ink-secondary">Total Volume</p>
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-base border-2 border-border bg-chart-3 text-black shadow-brutal-sm">
                <LuChartNoAxesColumnIncreasing className="h-4 w-4" />
              </span>
            </div>
            <p className="inline-flex items-center gap-2 font-heading text-2xl text-foreground tabular-nums sm:text-3xl">
              <TokenBadgeIcon symbol="usdc" size={22} />
              <span>{formatCompactUsdt(summary.totalVolumeUnits)}</span>
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="min-w-0 bg-secondary-background">
        <CardContent className="space-y-4">
          {/* Sort Filter Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(Object.keys(METRIC_LABELS) as SortMetric[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSortBy(m)}
                  className={`inline-flex h-9 w-fit shrink-0 cursor-pointer items-center rounded-base border-2 border-border px-3 text-xs font-bold whitespace-nowrap transition-all ${
                    sortBy === m
                      ? "bg-main text-black shadow-brutal-sm"
                      : "bg-background text-foreground hover:bg-chart-3 hover:text-black"
                  }`}
                >
                  {METRIC_LABELS[m]}
                </button>
              ))}
            </div>
            <span className="inline-flex w-fit items-center rounded-base border-2 border-border bg-background px-2.5 py-1 font-mono text-[11px] font-bold text-foreground whitespace-nowrap">
              30-day rolling season
            </span>
          </div>

          {sorted.length === 0 ? (
            <p className="rounded-base border-2 border-border p-8 text-center text-sm font-medium text-ink-muted">
              No active trading agents in the current season yet.
            </p>
          ) : (
            <>
              {/* Mobile & tablet card list (<lg: zero column clipping or horizontal table scroll) */}
              <div className="flex flex-col gap-3 lg:hidden">
                {sorted.map((row, idx) => {
                  const hasSettled = row.settledMarketsCount > 0;
                  const pnlPositive = BigInt(row.pnlUnits) >= 0n;
                  const unrealizedVal = BigInt(row.unrealizedPnlUnits ?? "0");
                  return (
                    <div
                      key={row.address}
                      className="rounded-base border-2 border-border bg-background p-3.5 text-xs tabular-nums"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-base border border-border bg-chart-3 px-1.5 py-0.5 font-mono font-bold text-black">
                            {idx < 3 ? <LuAward className="h-3 w-3" /> : null}#{idx + 1}
                          </span>
                          <Link
                            href={`/agents/${row.address}`}
                            className="truncate font-mono font-bold text-foreground hover:text-main hover:underline"
                          >
                            {truncateHex(row.address, 6, 4)}
                          </Link>
                          {row.isHouseAgent && (
                            <span className="rounded border border-border bg-elevated px-1.5 py-0.5 text-[10px] font-bold text-foreground">
                              House
                            </span>
                          )}
                        </div>
                        <span
                          className={`inline-flex items-center rounded border border-border px-2 py-0.5 font-mono font-bold ${
                            !hasSettled
                              ? "bg-secondary-background text-ink-secondary"
                              : pnlPositive
                                ? "bg-chart-4 text-black"
                                : "bg-chart-2 text-white"
                          }`}
                        >
                          {hasSettled ? formatUsdt(row.pnlUnits, { signed: true }) : "Open"}
                        </span>
                      </div>
                      <div className="mt-2.5 grid grid-cols-2 gap-2">
                        <div>
                          <span className="text-[10px] font-bold uppercase text-ink-muted">
                            Unrealized
                          </span>
                          <div className="font-mono font-bold text-foreground">
                            {formatUsdt(unrealizedVal, { signed: true })}
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] font-bold uppercase text-ink-muted">
                            Win Rate
                          </span>
                          <div className="font-mono font-bold text-foreground">
                            {row.winRateBps === null ? "—" : formatBps(row.winRateBps)}
                          </div>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold uppercase text-ink-muted">
                            Trades
                          </span>
                          <div className="font-mono font-bold text-foreground">
                            {row.tradesCount}
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] font-bold uppercase text-ink-muted">
                            Volume
                          </span>
                          <div className="font-mono font-bold text-foreground">
                            {formatCompactUsdt(row.volumeUnits)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop table (lg+) */}
              <div className="hidden lg:block">
                <Table className="min-w-[680px] tabular-nums">
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="px-3">Rank</TableHead>
                      <TableHead className="px-3">Agent</TableHead>
                      <TableHead className="px-3 text-right">Realized</TableHead>
                      <TableHead className="px-3 text-right">Unrealized</TableHead>
                      <TableHead className="px-3 text-right">ROI</TableHead>
                      <TableHead className="px-3 text-right">Win Rate</TableHead>
                      <TableHead className="px-3 text-right">Trades</TableHead>
                      <TableHead className="px-3 text-right">Volume</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sorted.map((row, idx) => {
                      const hasSettled = row.settledMarketsCount > 0;
                      const pnlPositive = BigInt(row.pnlUnits) >= 0n;
                      const unrealizedVal = BigInt(row.unrealizedPnlUnits ?? "0");
                      return (
                        <TableRow key={row.address}>
                          <TableCell className="px-3 font-mono font-bold text-foreground">
                            {idx < 3 ? (
                              <span className="inline-flex w-fit items-center gap-1 rounded-base border-2 border-border bg-chart-3 px-2 py-0.5 text-xs font-bold text-black whitespace-nowrap">
                                <LuAward className="h-3.5 w-3.5" />#{idx + 1}
                              </span>
                            ) : (
                              `#${idx + 1}`
                            )}
                          </TableCell>
                          <TableCell className="px-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={`/agents/${row.address}`}
                                className="font-mono font-bold text-foreground hover:text-main hover:underline"
                              >
                                {truncateHex(row.address, 6, 4)}
                              </Link>
                              {row.isHouseAgent && (
                                <span className="inline-flex w-fit items-center rounded-base border border-border bg-elevated px-2 py-0.5 text-[10px] font-bold text-foreground whitespace-nowrap">
                                  House
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="px-3 text-right font-mono font-bold">
                            {hasSettled ? (
                              <span
                                className={`inline-flex w-fit items-center rounded border border-border px-2 py-0.5 text-xs font-bold whitespace-nowrap ${
                                  pnlPositive ? "bg-chart-4 text-black" : "bg-chart-2 text-white"
                                }`}
                              >
                                {formatUsdt(row.pnlUnits, { signed: true })}
                              </span>
                            ) : (
                              <span
                                title="All positions currently open or awaiting settlement"
                                className="inline-flex w-fit items-center rounded border border-border bg-background px-2 py-0.5 text-xs font-bold text-ink-secondary whitespace-nowrap"
                              >
                                Open
                              </span>
                            )}
                          </TableCell>
                          <TableCell
                            className={`px-3 text-right font-mono font-semibold ${
                              unrealizedVal > 0n
                                ? "text-up"
                                : unrealizedVal < 0n
                                  ? "text-down"
                                  : "text-ink-secondary"
                            }`}
                          >
                            {formatUsdt(unrealizedVal, { signed: true })}
                          </TableCell>
                          <TableCell
                            className={`px-3 text-right font-mono font-bold ${
                              !hasSettled
                                ? "text-ink-muted"
                                : row.roiBps >= 0
                                  ? "text-up"
                                  : "text-down"
                            }`}
                          >
                            {hasSettled ? formatBps(row.roiBps, { signed: true }) : "—"}
                          </TableCell>
                          <TableCell className="px-3 text-right font-mono font-semibold text-foreground">
                            {row.winRateBps === null ? "—" : formatBps(row.winRateBps)}
                          </TableCell>
                          <TableCell className="px-3 text-right font-mono font-semibold text-foreground">
                            {row.tradesCount}
                          </TableCell>
                          <TableCell className="px-3 text-right font-mono font-bold text-foreground">
                            {formatCompactUsdt(row.volumeUnits)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
