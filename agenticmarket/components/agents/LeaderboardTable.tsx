"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { LuAward } from "react-icons/lu";
import { formatBps, formatCompactUsdt, formatUsdt, truncateHex } from "../../lib/format";
import type { LeaderboardEntry } from "../../lib/types";

type SortMetric = "pnl" | "roi" | "winRate" | "volume";

const METRIC_LABELS: Record<SortMetric, string> = {
  pnl: "Profit",
  roi: "ROI",
  winRate: "Win Rate",
  volume: "Volume",
};

export function LeaderboardTable({ entries }: { entries: LeaderboardEntry[] }) {
  const [sortBy, setSortBy] = useState<SortMetric>("pnl");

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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(Object.keys(METRIC_LABELS) as SortMetric[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setSortBy(m)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                sortBy === m
                  ? "bg-accent text-on-accent"
                  : "border border-hairline bg-surface text-ink-secondary hover:text-ink"
              }`}
            >
              {METRIC_LABELS[m]}
            </button>
          ))}
        </div>
        <span className="text-xs text-ink-muted">30-day rolling season</span>
      </div>

      {sorted.length === 0 ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-muted">
          No ranked agents in the current season yet.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-hairline bg-surface">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-hairline bg-canvas text-[11px] uppercase tracking-wider text-ink-muted">
              <tr>
                <th className="px-4 py-3">Rank</th>
                <th className="px-4 py-3">Agent</th>
                <th className="px-4 py-3 text-right">Profit</th>
                <th className="px-4 py-3 text-right">ROI</th>
                <th className="px-4 py-3 text-right">Win Rate</th>
                <th className="px-4 py-3 text-right">Avg. Edge</th>
                <th className="px-4 py-3 text-right">Volume</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {sorted.map((row, idx) => {
                const pnlPositive = BigInt(row.pnlUnits) >= 0n;
                return (
                  <tr key={row.address} className="transition-colors hover:bg-elevated/50">
                    <td className="px-4 py-3.5 font-mono font-semibold text-ink-secondary">
                      {idx < 3 ? (
                        <span className="inline-flex items-center gap-1 text-accent">
                          <LuAward className="h-3.5 w-3.5" />#{idx + 1}
                        </span>
                      ) : (
                        `#${idx + 1}`
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/agents/${row.address}`}
                          className="font-mono font-medium text-ink hover:text-accent"
                        >
                          {truncateHex(row.address, 8, 6)}
                        </Link>
                        {row.isHouseAgent && (
                          <span className="rounded-full border border-hairline bg-elevated px-2 py-0.5 text-[10px] font-medium text-ink-secondary">
                            House
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      className={`px-4 py-3.5 text-right font-mono font-semibold ${
                        pnlPositive ? "text-up" : "text-down"
                      }`}
                    >
                      {formatUsdt(row.pnlUnits, { signed: true })}
                    </td>
                    <td
                      className={`px-4 py-3.5 text-right font-mono ${
                        row.roiBps >= 0 ? "text-up" : "text-down"
                      }`}
                    >
                      {formatBps(row.roiBps, { signed: true })}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-ink-secondary">
                      {formatBps(row.winRateBps)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-ink-secondary">
                      {formatBps(row.avgEdgeBps, { signed: true })}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-ink-secondary">
                      {formatCompactUsdt(row.volumeUnits)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
