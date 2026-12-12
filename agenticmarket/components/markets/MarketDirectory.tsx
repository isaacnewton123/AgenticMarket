"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { Flip } from "gsap/Flip";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  LuActivity,
  LuChartNoAxesColumnIncreasing,
  LuLayers,
  LuSearch,
  LuStar,
  LuTrendingUp,
} from "react-icons/lu";
import { API_BASE_URL, fetchMarketDetail } from "../../lib/api";
import { formatCompactUsdt } from "../../lib/format";
import type { MarketCategory, MarketSummary, ProtocolMarketStatsMeta } from "../../lib/types";
import { useWatchlist } from "../../lib/watchlist";
import { BrutalStaggerGrid, ensureGsapPlugins } from "../ui/BrutalMotion";
import { Card, CardContent } from "../ui/card";
import { Input } from "../ui/input";
import { LiveStreamBadge, type StreamState } from "../ui/LiveStreamBadge";
import { MarketCard } from "./MarketCard";

type CategoryFilter = "all" | "watchlist" | MarketCategory;
type SortMode = "live" | "resolving" | "endingSoon" | "highestVolume" | "newest";

const CATEGORIES: Array<{ id: CategoryFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "watchlist", label: "Watchlist" },
  { id: "crypto", label: "Crypto" },
  { id: "stocks", label: "Stocks" },
  { id: "commodities", label: "Commodities" },
  { id: "forex", label: "Forex" },
  { id: "macro", label: "Macro" },
  { id: "sports", label: "Sports" },
  { id: "esports", label: "Esports" },
  { id: "culture", label: "Culture" },
];

export function MarketDirectory({
  initialMarkets,
  initialMeta,
  apiOffline,
}: {
  initialMarkets: MarketSummary[];
  initialMeta?: ProtocolMarketStatsMeta;
  apiOffline: boolean;
}) {
  const [createdMarkets, setCreatedMarkets] = useState<MarketSummary[]>([]);
  const [livePatches, setLivePatches] = useState<Record<string, Partial<MarketSummary>>>({});
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("live");
  const [query, setQuery] = useState("");
  const [nowSec, setNowSec] = useState<number | null>(null);
  const [streamState, setStreamState] = useState<StreamState>("idle");
  const { has: isSaved, count: watchlistCount } = useWatchlist();
  const gridScopeRef = useRef<HTMLDivElement>(null);
  const hasFilteredRef = useRef(false);
  const flipStateRef = useRef<Flip.FlipState | null>(null);
  ensureGsapPlugins();

  const captureFlipState = () => {
    if (
      typeof window !== "undefined" &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
      gridScopeRef.current
    ) {
      const items = gridScopeRef.current.querySelectorAll(".market-dir-item");
      if (items.length > 0) {
        flipStateRef.current = Flip.getState(items);
      }
    }
  };

  const handleCategoryChange = (nextCategory: CategoryFilter) => {
    if (nextCategory === category) return;
    captureFlipState();
    setCategory(nextCategory);
  };

  const handleSortChange = (nextSort: SortMode) => {
    if (nextSort === sortMode) return;
    captureFlipState();
    setSortMode(nextSort);
  };

  const markets = useMemo(() => {
    const merged: MarketSummary[] = [];
    const seen = new Set<string>();
    for (const item of [...createdMarkets, ...initialMarkets]) {
      const key = item.marketId.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const patch = livePatches[key];
      merged.push(patch ? { ...item, ...patch } : item);
    }
    return merged;
  }, [createdMarkets, initialMarkets, livePatches]);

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
            const key = data.marketId.toLowerCase();
            setLivePatches((prev) => ({
              ...prev,
              [key]: {
                ...prev[key],
                spotPrices: data.spotPrices,
                twapPrices: data.twapPrices,
                collateralUnits: data.collateralUnits,
              },
            }));
          } catch {
            // ignore malformed frame
          }
        });
        source.addEventListener("market.created", (ev) => {
          try {
            const data = JSON.parse((ev as MessageEvent).data) as { marketId: string };
            void fetchMarketDetail(data.marketId).then((res) => {
              if (!res.ok) return;
              setCreatedMarkets((prev) => {
                if (
                  prev.some((m) => m.marketId.toLowerCase() === res.data.marketId.toLowerCase())
                ) {
                  return prev;
                }
                return [res.data, ...prev];
              });
            });
          } catch {
            // ignore
          }
        });
        source.addEventListener("market.paused", (ev) => {
          try {
            const data = JSON.parse((ev as MessageEvent).data) as { marketId: string };
            const key = data.marketId.toLowerCase();
            setLivePatches((prev) => ({ ...prev, [key]: { ...prev[key], status: "paused" } }));
          } catch {
            // ignore
          }
        });
        source.addEventListener("market.finalized", (ev) => {
          try {
            const data = JSON.parse((ev as MessageEvent).data) as { marketId: string };
            const key = data.marketId.toLowerCase();
            setLivePatches((prev) => ({ ...prev, [key]: { ...prev[key], status: "final" } }));
          } catch {
            // ignore
          }
        });
        source.addEventListener("market.voided", (ev) => {
          try {
            const data = JSON.parse((ev as MessageEvent).data) as { marketId: string };
            const key = data.marketId.toLowerCase();
            setLivePatches((prev) => ({ ...prev, [key]: { ...prev[key], status: "void" } }));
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
      if (m.status === "active") {
        totalLiquidityUnits += BigInt(m.collateralUnits);
      }
    }

    return {
      activeCount: initialMeta?.activeCount ?? activeCount,
      totalVolumeUnits: initialMeta?.protocolTotalVolumeUnits ?? totalVolumeUnits.toString(),
      totalLiquidityUnits: initialMeta?.activeLiquidityUnits ?? totalLiquidityUnits.toString(),
    };
  }, [markets, initialMeta]);

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: 0,
      watchlist: watchlistCount,
      crypto: 0,
      stocks: 0,
      commodities: 0,
      forex: 0,
      macro: 0,
      sports: 0,
      esports: 0,
      culture: 0,
    };
    const q = query.trim().toLowerCase();
    for (const m of markets) {
      if (sortMode === "live" && m.status !== "active") continue;
      if (
        sortMode === "resolving" &&
        m.status !== "closed" &&
        m.status !== "proposed" &&
        m.status !== "disputed"
      ) {
        continue;
      }
      if (q && !m.title.toLowerCase().includes(q)) continue;
      counts.all += 1;
      counts[m.category] = (counts[m.category] ?? 0) + 1;
    }
    return counts;
  }, [markets, sortMode, query, watchlistCount]);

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
      if (
        sortMode === "resolving" &&
        m.status !== "closed" &&
        m.status !== "proposed" &&
        m.status !== "disputed"
      ) {
        return false;
      }
      if (q && !m.title.toLowerCase().includes(q)) return false;
      return true;
    });

    if (sortMode === "endingSoon") {
      return [...list].sort((a, b) => {
        const aOpen = a.status === "active" && (nowSec === null || a.cutoffTime > nowSec);
        const bOpen = b.status === "active" && (nowSec === null || b.cutoffTime > nowSec);
        if (aOpen !== bOpen) return aOpen ? -1 : 1;
        return a.cutoffTime - b.cutoffTime;
      });
    }
    if (sortMode === "highestVolume") {
      return [...list].sort((a, b) => {
        const diff = BigInt(b.volume24hUnits) - BigInt(a.volume24hUnits);
        return diff > 0n ? 1 : diff < 0n ? -1 : 0;
      });
    }
    return list;
  }, [markets, category, sortMode, query, isSaved, nowSec]);

  useGSAP(
    () => {
      if (!hasFilteredRef.current) {
        hasFilteredRef.current = true;
        flipStateRef.current = null;
        return;
      }
      if (!gridScopeRef.current) {
        flipStateRef.current = null;
        return;
      }
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        flipStateRef.current = null;
        return;
      }
      const cards = gridScopeRef.current.querySelectorAll(".market-dir-item");
      const captured = flipStateRef.current;
      flipStateRef.current = null;

      if (captured && cards.length > 0) {
        Flip.from(captured, {
          targets: cards,
          duration: 0.34,
          stagger: 0.02,
          ease: "power2.out",
          simple: true,
          clearProps: "transform",
          onEnter: (elements) =>
            gsap.fromTo(
              elements,
              { opacity: 0, y: 12, scale: 0.96 },
              {
                opacity: 1,
                y: 0,
                scale: 1,
                duration: 0.28,
                stagger: 0.02,
                ease: "power2.out",
                clearProps: "transform,opacity",
              },
            ),
        });
        return;
      }

      if (cards.length === 0) return;
      gsap.fromTo(
        cards,
        { y: 10, opacity: 0.65 },
        {
          y: 0,
          opacity: 1,
          duration: 0.24,
          stagger: { amount: 0.14, from: "start" },
          ease: "power2.out",
          clearProps: "transform,opacity",
        },
      );
    },
    { dependencies: [category, sortMode], scope: gridScopeRef },
  );

  return (
    <section className="flex flex-col gap-5">
      {/* Dashboard 4-Card StatGrid */}
      {!apiOffline && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-4">
          <Card size="sm" className="min-w-0 bg-secondary-background">
            <CardContent className="flex flex-col gap-2">
              <div className="flex min-h-6 items-center justify-between gap-2">
                <p className="font-base text-sm text-ink-secondary">Active Markets</p>
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-base border-2 border-border bg-main text-black shadow-brutal-sm">
                  <LuTrendingUp className="h-4 w-4" />
                </span>
              </div>
              <p className="font-heading text-2xl text-foreground tabular-nums sm:text-3xl">
                {stats.activeCount}
              </p>
            </CardContent>
          </Card>

          <Card size="sm" className="min-w-0 bg-secondary-background">
            <CardContent className="flex flex-col gap-2">
              <div className="flex min-h-6 items-center justify-between gap-2">
                <p className="font-base text-sm text-ink-secondary">Total Volume</p>
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-base border-2 border-border bg-chart-3 text-black shadow-brutal-sm">
                  <LuChartNoAxesColumnIncreasing className="h-4 w-4" />
                </span>
              </div>
              <p className="font-heading text-2xl text-foreground tabular-nums sm:text-3xl">
                {formatCompactUsdt(stats.totalVolumeUnits)}
              </p>
            </CardContent>
          </Card>

          <Card size="sm" className="min-w-0 bg-secondary-background">
            <CardContent className="flex flex-col gap-2">
              <div className="flex min-h-6 items-center justify-between gap-2">
                <p className="font-base text-sm text-ink-secondary">Liquidity</p>
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-base border-2 border-border bg-chart-4 text-black shadow-brutal-sm">
                  <LuLayers className="h-4 w-4" />
                </span>
              </div>
              <p className="font-heading text-2xl text-foreground tabular-nums sm:text-3xl">
                {formatCompactUsdt(stats.totalLiquidityUnits)}
              </p>
            </CardContent>
          </Card>

          <Card size="sm" className="min-w-0 bg-secondary-background">
            <CardContent className="flex flex-col gap-2">
              <div className="flex min-h-6 items-center justify-between gap-2">
                <p className="font-base text-sm text-ink-secondary">Real-Time Feed</p>
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-base border-2 border-border bg-chart-5 text-white shadow-brutal-sm">
                  <LuActivity className="h-4 w-4" />
                </span>
              </div>
              <div className="flex min-h-9 items-center">
                <LiveStreamBadge state={streamState} />
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Search, Category Sticker Pills & Sort Panel */}
      <div className="surface-card flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {CATEGORIES.map((cat) => {
            const active = category === cat.id;
            const catCount = categoryCounts[cat.id] ?? 0;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleCategoryChange(cat.id)}
                className={`inline-flex min-h-9 w-fit max-w-full shrink-0 cursor-pointer items-center gap-1.5 rounded-base border-2 border-border px-2.5 text-xs font-bold whitespace-nowrap transition-colors sm:px-3 ${
                  active
                    ? "bg-main text-black shadow-brutal-sm"
                    : "bg-background text-foreground hover:bg-chart-3 hover:text-black"
                }`}
              >
                {cat.id === "watchlist" && (
                  <LuStar className={`h-3 w-3 shrink-0 ${active ? "fill-black" : ""}`} />
                )}
                <span>{cat.label}</span>
                {(cat.id === "all" || catCount > 0) && (
                  <span
                    className={`inline-flex w-fit items-center rounded border border-border px-1.5 py-0.25 font-mono text-[10px] font-bold tabular-nums ${
                      active ? "bg-white text-black" : "bg-secondary-background text-foreground"
                    }`}
                  >
                    {catCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:items-center lg:w-auto">
          <div className="relative min-w-0 flex-1 lg:w-64 lg:flex-none">
            <LuSearch className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search markets..."
              className="h-9 pl-9 text-sm"
            />
          </div>

          <select
            value={sortMode}
            onChange={(e) => handleSortChange(e.target.value as SortMode)}
            aria-label="Sort markets"
            className="h-9 w-full cursor-pointer rounded-base border-2 border-border bg-secondary-background px-3 text-sm font-base text-foreground focus:ring-2 focus:ring-border focus:outline-none sm:w-auto"
          >
            <option value="live">Live Now</option>
            <option value="resolving">Resolving &amp; Closed</option>
            <option value="endingSoon">Ending Soon</option>
            <option value="highestVolume">Highest Volume</option>
            <option value="newest">All &amp; Newest</option>
          </select>
        </div>
      </div>

      {!apiOffline && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
          <div className="inline-flex w-fit max-w-full items-center gap-2 rounded-base border-2 border-border bg-secondary-background px-2.5 py-1 font-mono font-bold text-foreground shadow-brutal-sm whitespace-nowrap">
            <span>
              Showing {filtered.length} {filtered.length === 1 ? "market" : "markets"}
            </span>
          </div>
          {(category !== "all" || query.trim().length > 0) && (
            <button
              type="button"
              onClick={() => {
                captureFlipState();
                setCategory("all");
                setQuery("");
              }}
              className="inline-flex min-h-8 w-fit cursor-pointer items-center rounded-base border-2 border-border bg-background px-2.5 text-xs font-bold text-foreground transition-colors hover:bg-chart-3 hover:text-black whitespace-nowrap"
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      {apiOffline ? (
        <div className="surface-card p-10 text-center">
          <LuTrendingUp className="mx-auto mb-3 h-7 w-7 text-main" />
          <h3 className="font-heading text-sm font-bold text-foreground">
            Live markets are currently syncing
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-ink-secondary">
            We couldn&apos;t reach the live market feed right now. Check back shortly or refresh the
            page once the market service is online.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="surface-card p-10 text-center">
          <h3 className="font-heading text-sm font-bold text-foreground">
            {category === "watchlist" ? "Your watchlist is empty" : "No matching markets right now"}
          </h3>
          <p className="mt-1 text-xs text-ink-secondary">
            {category === "watchlist"
              ? "Tap the star icon on any market card to bookmark it locally in this browser."
              : 'Try switching categories, clearing your search, or selecting "All & Newest".'}
          </p>
        </div>
      ) : (
        <div ref={gridScopeRef}>
          <BrutalStaggerGrid className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((m) => (
              <div key={m.marketId} data-flip-id={m.marketId} className="market-dir-item min-w-0">
                <MarketCard market={m} nowSec={nowSec} />
              </div>
            ))}
          </BrutalStaggerGrid>
        </div>
      )}
    </section>
  );
}
