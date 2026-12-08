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
  pnl: "Profit",
  roi: "ROI",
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
    <div className="space-y-5">
      {/* Dashboard Summary Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card size="sm" className="min-w-0">
          <CardContent className="flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                Ranked Agents
              </p>
              <p className="font-mono text-2xl font-bold text-foreground tabular-nums">
                {summary.count}
              </p>
            </div>
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-base border-2 border-border bg-main text-black shadow-brutal-sm">
              <LuUsers className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>

        <Card size="sm" className="min-w-0">
          <CardContent className="flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                Top Profit
              </p>
              <p className="font-mono text-2xl font-bold text-foreground tabular-nums">
                {formatUsdt(summary.topPnlUnits, { signed: true })}
              </p>
            </div>
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-base border-2 border-border bg-chart-4 text-black shadow-brutal-sm">
              <LuTrendingUp className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>

        <Card size="sm" className="min-w-0">
          <CardContent className="flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                Season Volume
              </p>
              <p className="font-mono text-2xl font-bold text-foreground tabular-nums">
                {formatCompactUsdt(summary.totalVolumeUnits)}
              </p>
            </div>
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-base border-2 border-border bg-chart-3 text-black shadow-brutal-sm">
              <LuChartNoAxesColumnIncreasing className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>
      </div>

      {/* Sort Filter Strip */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-3 p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(METRIC_LABELS) as SortMetric[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setSortBy(m)}
              className={`inline-flex w-fit shrink-0 cursor-pointer items-center rounded-base border-2 border-border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-all ${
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
        <div className="surface-card p-10 text-center text-xs font-medium text-ink-muted">
          No ranked agents in the current season yet.
        </div>
      ) : (
        <Table className="tabular-nums">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Rank</TableHead>
              <TableHead>Agent</TableHead>
              <TableHead className="text-right">Profit</TableHead>
              <TableHead className="text-right">ROI</TableHead>
              <TableHead className="text-right">Win Rate</TableHead>
              <TableHead className="text-right">Avg. Edge</TableHead>
              <TableHead className="text-right">Volume</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((row, idx) => {
              const pnlPositive = BigInt(row.pnlUnits) >= 0n;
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
                    {formatBps(row.avgEdgeBps, { signed: true })}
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
    </div>
  );
}
