"use client";

import { useEffect, useMemo, useState } from "react";
import { LuSearch, LuTrendingUp } from "react-icons/lu";
import { API_BASE_URL } from "../../lib/api";
import type { MarketCategory, MarketSummary } from "../../lib/types";
import { MarketCard } from "./MarketCard";

type CategoryFilter = "all" | MarketCategory;
type SortMode = "live" | "endingSoon" | "highestVolume" | "newest";

const CATEGORIES: Array<{ id: CategoryFilter; label: string }> = [
  { id: "all", label: "All" },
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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = markets.filter((m) => {
      if (category !== "all" && m.category !== category) return false;
      if (sortMode === "live" && m.status !== "active") return false;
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
  }, [markets, category, sortMode, query]);

  return (
    <section className="space-y-5">
      {/* Clean Polymarket-style Search, Category Pills & Sort Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                category === cat.id
                  ? "bg-accent text-on-accent"
                  : "border border-hairline bg-surface text-ink-secondary hover:border-border-strong hover:text-ink"
              }`}
            >
              {cat.label}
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
          <h3 className="text-sm font-semibold text-ink">No matching markets right now</h3>
          <p className="mt-1 text-xs text-ink-muted">
            Try switching categories, clearing your search, or selecting &quot;All &amp;
            Newest&quot;.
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
