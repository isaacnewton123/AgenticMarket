"use client";

import { useEffect, useMemo, useState } from "react";
import { LuLayers, LuSearch, LuStar, LuTrendingUp } from "react-icons/lu";
import { API_BASE_URL } from "../../lib/api";
import { formatCompactUsdt } from "../../lib/format";
import type { MarketCategory, MarketSummary } from "../../lib/types";
import { useWatchlist } from "../../lib/watchlist";
import { LiveStreamBadge, type StreamState } from "../ui/LiveStreamBadge";
import { MarketCard } from "./MarketCard";

type CategoryFilter = "all" | "watchlist" | MarketCategory;
type SortMode = "live" | "endingSoon" | "highestVolume" | "newest";

const CATEGORIES: Array<{ id: CategoryFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "watchlist", label: "Watchlist" },
  { id: "crypto", label: "Crypto" },
  { id: "sports", label: "Sports" },
  { id: "esports", label: "Esports" },
  { id: "culture", label: "Culture" },
];

export function MarketDirectory({
  initialMarkets,
  apiOffline,
}: {
  initialMarkets: MarketSummary[];
  apiOffline: boolean;
}) {
  const [markets, setMarkets] = useState<MarketSummary[]>(initialMarkets);
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("live");
  const [query, setQuery] = useState("");
  const [nowSec, setNowSec] = useState<number | null>(null);
  const [streamState, setStreamState] = useState<StreamState>("idle");
  const { has: isSaved, count: watchlistCount } = useWatchlist();

  useEffect(() => {
    const tick = () => setNowSec(Math.floor(Date.now() / 1000));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  // Silent background SSE subscription for real-time odds updates
  useEffect(() => {
    if (apiOffline) return;
    let source: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let delayMs = 1000;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      try {
        source = new EventSource(`${API_BASE_URL}/api/v1/stream?engine=binary`);
        source.onopen = () => {
          delayMs = 1000;
          setStreamState("connected");
        };
        source.addEventListener("price.updated", (ev) => {
          try {
            const data = JSON.parse((ev as MessageEvent).data) as {
              marketId: string;
              spotPrices: [string, string];
              twapPrices: [string, string];
              collateralUnits: string;
            };
            setMarkets((prev) =>
              prev.map((m) =>
                m.marketId.toLowerCase() === data.marketId.toLowerCase()
                  ? {
                      ...m,
                      spotPrices: data.spotPrices,
                      twapPrices: data.twapPrices,
                      collateralUnits: data.collateralUnits,
                    }
                  : m,
              ),
            );
          } catch {
            // ignore malformed frame
          }
        });
        source.addEventListener("market.paused", (ev) => {
          try {
            const data = JSON.parse((ev as MessageEvent).data) as { marketId: string };
            setMarkets((prev) =>
              prev.map((m) =>
                m.marketId.toLowerCase() === data.marketId.toLowerCase()
                  ? { ...m, status: "paused" }
                  : m,
              ),
            );
          } catch {
            // ignore
          }
        });
        source.addEventListener("market.finalized", (ev) => {
          try {
            const data = JSON.parse((ev as MessageEvent).data) as { marketId: string };
            setMarkets((prev) =>
              prev.map((m) =>
                m.marketId.toLowerCase() === data.marketId.toLowerCase()
                  ? { ...m, status: "final" }
                  : m,
              ),
            );
          } catch {
            // ignore
          }
        });
        source.addEventListener("market.voided", (ev) => {
          try {
            const data = JSON.parse((ev as MessageEvent).data) as { marketId: string };
            setMarkets((prev) =>
              prev.map((m) =>
                m.marketId.toLowerCase() === data.marketId.toLowerCase()
                  ? { ...m, status: "void" }
                  : m,
              ),
            );
          } catch {
            // ignore
          }
        });
        source.onerror = () => {
          source?.close();
          if (disposed) return;
          setStreamState("reconnecting");
          reconnectTimer = setTimeout(connect, delayMs);
          delayMs = Math.min(delayMs * 2, 30_000);
        };
      } catch {
        // SSE unsupported
      }
    };

    connect();
    return () => {
      disposed = true;
      source?.close();
      if (reconnectTimer) clearTimeout(reconnectTimer);
    };
  }, [apiOffline]);

  const stats = useMemo(() => {
    let activeCount = 0;
    let totalVolumeUnits = 0n;
    let totalLiquidityUnits = 0n;

    for (const m of markets) {
      if (m.status === "active") activeCount += 1;
      totalVolumeUnits += BigInt(m.volume24hUnits);
      totalLiquidityUnits += BigInt(m.collateralUnits);
    }

    return {
      activeCount,
      totalVolumeUnits: totalVolumeUnits.toString(),
      totalLiquidityUnits: totalLiquidityUnits.toString(),
    };
  }, [markets]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = markets.filter((m) => {
      if (category === "watchlist") {
        if (!isSaved(m.marketId)) return false;
      } else if (category !== "all" && m.category !== category) {
        return false;
      }
      if (sortMode === "live" && category !== "watchlist" && m.status !== "active") {
        return false;
      }
      if (q && !m.title.toLowerCase().includes(q)) return false;
      return true;
    });

    if (sortMode === "endingSoon") {
      return [...list].sort((a, b) => a.cutoffTime - b.cutoffTime);
    }
    if (sortMode === "highestVolume") {
      return [...list].sort((a, b) => {
        const diff = BigInt(b.volume24hUnits) - BigInt(a.volume24hUnits);
        return diff > 0n ? 1 : diff < 0n ? -1 : 0;
      });
    }
    return list;
  }, [markets, category, sortMode, query, isSaved]);

  return (
    <section className="space-y-5">
      {/* Compact Live Market Stats Strip */}
      {!apiOffline && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface px-4 py-2.5 text-xs tabular-nums">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <LuTrendingUp className="h-3.5 w-3.5 text-accent" />
              Active Markets: <strong className="font-mono text-ink">{stats.activeCount}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              24h Volume:{" "}
              <strong className="font-mono text-ink">
                {formatCompactUsdt(stats.totalVolumeUnits)}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <LuLayers className="h-3.5 w-3.5 text-ink-muted" />
              Liquidity:{" "}
              <strong className="font-mono text-ink">
                {formatCompactUsdt(stats.totalLiquidityUnits)}
              </strong>
            </span>
          </div>
          <LiveStreamBadge state={streamState} />
        </div>
      )}

      {/* Clean Polymarket-style Search, Category Pills & Sort Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                category === cat.id
                  ? "bg-accent text-on-accent"
                  : "border border-hairline bg-surface text-ink-secondary hover:border-border-strong hover:text-ink"
              }`}
            >
              {cat.id === "watchlist" && (
                <LuStar
                  className={`h-3 w-3 ${category === "watchlist" ? "fill-current" : "text-accent"}`}
                />
              )}
              <span>{cat.label}</span>
              {cat.id === "watchlist" && watchlistCount > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.25 font-mono text-[10px] ${
                    category === "watchlist"
                      ? "bg-on-accent/15 text-on-accent"
                      : "bg-elevated text-ink-secondary"
                  }`}
                >
                  {watchlistCount}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-64">
            <LuSearch className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search markets..."
              className="w-full rounded-lg border border-hairline bg-surface py-2 pr-3 pl-9 text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
          </div>

          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            aria-label="Sort markets"
            className="rounded-lg border border-hairline bg-surface px-3 py-2 text-xs font-medium text-ink focus:border-accent focus:outline-none"
          >
            <option value="live">Live Now</option>
            <option value="endingSoon">Ending Soon</option>
            <option value="highestVolume">Highest Volume</option>
            <option value="newest">All &amp; Newest</option>
          </select>
        </div>
      </div>

      {apiOffline ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center">
          <LuTrendingUp className="mx-auto mb-3 h-7 w-7 text-accent" />
          <h3 className="text-sm font-semibold text-ink">Live markets are currently syncing</h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-ink-muted">
            We couldn&apos;t reach the live market feed right now. Check back shortly or refresh the
            page once the market service is online.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center">
          <h3 className="text-sm font-semibold text-ink">
            {category === "watchlist" ? "Your watchlist is empty" : "No matching markets right now"}
          </h3>
          <p className="mt-1 text-xs text-ink-muted">
            {category === "watchlist"
              ? "Tap the star icon on any market card to bookmark it locally in this browser."
              : 'Try switching categories, clearing your search, or selecting "All & Newest".'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((m) => (
            <MarketCard key={m.marketId} market={m} nowSec={nowSec} />
          ))}
        </div>
      )}
    </section>
  );
}
