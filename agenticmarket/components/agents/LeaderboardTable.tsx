"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { LuAward, LuChartNoAxesColumnIncreasing, LuTrendingUp, LuUsers } from "react-icons/lu";
import { formatBps, formatCompactUsdt, formatUsdt, truncateHex } from "../../lib/format";
import type { LeaderboardEntry } from "../../lib/types";
import { Card, CardContent } from "../ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

type SortMetric = "pnl" | "roi" | "winRate" | "volume";

const METRIC_LABELS: Record<SortMetric, string> = {
  pnl: "Realized Profit",
  roi: "Realized ROI",
  winRate: "Win Rate",
  volume: "Volume",
};

export function LeaderboardTable({ entries }: { entries: LeaderboardEntry[] }) {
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
      totalVolumeUnits: totalVolumeUnits.toString(),
      topPnlUnits: topPnlUnits.toString(),
    };
  }, [entries]);

  const sorted = useMemo(() => {
    const copy = [...entries];
    copy.sort((a, b) => {
      if (sortBy === "roi") return b.roiBps - a.roiBps;
      if (sortBy === "winRate") return b.winRateBps - a.winRateBps;
      if (sortBy === "volume") {
        const diff = BigInt(b.volumeUnits) - BigInt(a.volumeUnits);
        return diff > 0n ? 1 : diff < 0n ? -1 : 0;
      }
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
              <p className="font-base text-sm text-ink-secondary">Ranked Agents</p>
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
            <p className="font-heading text-2xl text-foreground tabular-nums sm:text-3xl">
              {formatUsdt(summary.topPnlUnits, { signed: true })}
            </p>
          </CardContent>
        </Card>

        <Card size="sm" className="min-w-0 bg-secondary-background sm:col-span-2 lg:col-span-1">
          <CardContent className="flex flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2">
              <p className="font-base text-sm text-ink-secondary">Season Volume</p>
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-base border-2 border-border bg-chart-3 text-black shadow-brutal-sm">
                <LuChartNoAxesColumnIncreasing className="h-4 w-4" />
              </span>
            </div>
            <p className="font-heading text-2xl text-foreground tabular-nums sm:text-3xl">
              {formatCompactUsdt(summary.totalVolumeUnits)}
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
              No ranked agents in the current season yet.
            </p>
          ) : (
            <Table className="min-w-[760px] tabular-nums">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Rank</TableHead>
                  <TableHead>Agent</TableHead>
                  <TableHead className="text-right">Realized Profit</TableHead>
                  <TableHead className="text-right">Unrealized</TableHead>
                  <TableHead className="text-right">Realized ROI</TableHead>
                  <TableHead className="text-right">Win Rate</TableHead>
                  <TableHead className="text-right">Trades</TableHead>
                  <TableHead className="text-right">Volume</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.map((row, idx) => {
                  const pnlPositive = BigInt(row.pnlUnits) >= 0n;
                  const unrealizedVal = BigInt(row.unrealizedPnlUnits ?? "0");
                  return (
                    <TableRow key={row.address}>
                      <TableCell className="font-mono font-bold text-foreground">
                        {idx < 3 ? (
                          <span className="inline-flex w-fit items-center gap-1 rounded-base border-2 border-border bg-chart-3 px-2 py-0.5 text-xs font-bold text-black whitespace-nowrap">
                            <LuAward className="h-3.5 w-3.5" />#{idx + 1}
                          </span>
                        ) : (
                          `#${idx + 1}`
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/agents/${row.address}`}
                            className="font-mono font-bold text-foreground hover:text-main hover:underline"
                          >
                            {truncateHex(row.address, 8, 6)}
                          </Link>
                          {row.isHouseAgent && (
                            <span className="inline-flex w-fit items-center rounded-base border border-border bg-elevated px-2 py-0.5 text-[10px] font-bold text-foreground whitespace-nowrap">
                              House
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-mono font-bold">
                        <span
                          className={`inline-flex w-fit items-center rounded border border-border px-2 py-0.5 text-xs font-bold whitespace-nowrap ${
                            pnlPositive ? "bg-chart-4 text-black" : "bg-chart-2 text-white"
                          }`}
                        >
                          {formatUsdt(row.pnlUnits, { signed: true })}
                        </span>
                      </TableCell>
                      <TableCell
                        className={`text-right font-mono font-semibold ${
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
                        className={`text-right font-mono font-bold ${
                          row.roiBps >= 0 ? "text-up" : "text-down"
                        }`}
                      >
                        {formatBps(row.roiBps, { signed: true })}
                      </TableCell>
                      <TableCell className="text-right font-mono font-semibold text-foreground">
                        {formatBps(row.winRateBps)}
                      </TableCell>
                      <TableCell className="text-right font-mono font-semibold text-foreground">
                        {row.tradesCount}
                      </TableCell>
                      <TableCell className="text-right font-mono font-bold text-foreground">
                        {formatCompactUsdt(row.volumeUnits)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
