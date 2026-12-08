"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LuActivity } from "react-icons/lu";
import { API_BASE_URL, fetchMarketHistory } from "../../lib/api";
import { formatUsdt, truncateHex } from "../../lib/format";
import type { HexString, MarketHistoryTrade } from "../../lib/types";

interface RecentActivityProps {
  marketId: HexString;
  outcomes: [string, string];
  initialTrades: MarketHistoryTrade[];
}

function formatRelativeTime(timestampSec: number, nowSec: number | null): string {
  if (nowSec === null) {
    const d = new Date(timestampSec * 1000);
    return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`;
  }
  const diff = Math.max(0, nowSec - timestampSec);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86_400)}d ago`;
}

export function RecentActivity({ marketId, outcomes, initialTrades }: RecentActivityProps) {
  const [trades, setTrades] = useState<MarketHistoryTrade[]>(initialTrades);
  const [nowSec, setNowSec] = useState<number | null>(null);

  useEffect(() => {
    const updateClock = () => setNowSec(Math.floor(Date.now() / 1000));
    const initTimer = window.setTimeout(updateClock, 0);
    const interval = window.setInterval(updateClock, 15_000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const es = new EventSource(`${API_BASE_URL}/api/v1/stream?marketId=${marketId}`);
    const onPriceUpdate = () => {
      void fetchMarketHistory(marketId, { timeframe: "all", limit: 25 }).then((res) => {
        if (res.ok) setTrades(res.data.recentTrades);
      });
    };
    es.addEventListener("price.updated", onPriceUpdate);
    return () => {
      es.removeEventListener("price.updated", onPriceUpdate);
      es.close();
    };
  }, [marketId]);

  return (
    <section className="surface-card overflow-hidden">
      <div className="flex items-center justify-between border-b-2 border-border bg-background/70 px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2 font-heading text-sm font-bold text-foreground">
          <LuActivity className="h-4 w-4 text-main" />
          <span>Recent Activity</span>
        </div>
        <span className="inline-flex w-fit items-center rounded-base border-2 border-border bg-secondary-background px-2 py-0.5 font-mono text-xs font-bold text-foreground tabular-nums">
          {trades.length} {trades.length === 1 ? "trade" : "trades"}
        </span>
      </div>

      {trades.length === 0 ? (
        <div className="px-5 py-8 text-center text-xs font-medium text-ink-muted sm:px-6">
          No trades recorded yet on this market.
        </div>
      ) : (
        <div className="divide-y-2 divide-border">
          {trades.slice(0, 12).map((tr) => {
            const sideLabel = outcomes[tr.side];
            const isSide0 = tr.side === 0;
            const cents = Math.round((isSide0 ? tr.priceBps : 10_000 - tr.priceBps) / 100);
            return (
              <div
                key={`${tr.txHash}-${tr.timestamp}-${tr.collateralUnits}-${tr.side}`}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs tabular-nums transition-colors hover:bg-background/50 sm:px-6"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/agents/${tr.trader}`}
                    className="font-mono font-bold text-foreground hover:text-main hover:underline"
                  >
                    {truncateHex(tr.trader, 6, 4)}
                  </Link>
                  <span className="font-medium text-ink-secondary">
                    {tr.action === "buy" ? "Bought" : "Sold"}
                  </span>
                  <span
                    className={`inline-flex w-fit items-center rounded-base border border-border px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${
                      isSide0 ? "bg-chart-4 text-black" : "bg-chart-2 text-white"
                    }`}
                  >
                    {sideLabel}
                  </span>
                </div>

                <div className="flex items-center gap-3 font-mono">
                  <span className="font-bold text-foreground">
                    {formatUsdt(tr.collateralUnits)}
                  </span>
                  <span className="font-medium text-ink-secondary">@ {cents}¢</span>
                  <span className="w-16 text-right text-[11px] font-medium text-ink-muted">
                    {formatRelativeTime(tr.timestamp, nowSec)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
