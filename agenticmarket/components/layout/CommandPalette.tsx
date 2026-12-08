"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LuArrowRight, LuCompass, LuSearch, LuTrendingUp, LuWallet, LuX } from "react-icons/lu";
import { fetchMarkets } from "../../lib/api";
import { type CommandItem, filterCommandItems } from "../../lib/command-search";
import type { MarketSummary } from "../../lib/types";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState("");
  const [markets, setMarkets] = useState<MarketSummary[]>([]);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const loading = open && !loadedOnce;

  useEffect(() => {
    if (!open) return;
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 10);

    if (!loadedOnce) {
      let cancelled = false;
      fetchMarkets({ status: "active", limit: 50 }).then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setMarkets(res.data.items);
        }
        setLoadedOnce(true);
      });
      return () => {
        cancelled = true;
        clearTimeout(focusTimer);
      };
    }

    return () => clearTimeout(focusTimer);
  }, [open, loadedOnce]);

  const items = useMemo(() => filterCommandItems(query, markets), [query, markets]);
  const clampedIndex = items.length === 0 ? 0 : Math.min(activeIndex, items.length - 1);

  const navigateTo = useCallback(
    (item: CommandItem) => {
      onClose();
      setQuery("");
      setActiveIndex(0);
      router.push(item.href);
    },
    [onClose, router],
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => (items.length === 0 ? 0 : (prev + 1) % items.length));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) =>
          items.length === 0 ? 0 : (prev - 1 + items.length) % items.length,
        );
      } else if (e.key === "Enter" && items[clampedIndex]) {
        e.preventDefault();
        navigateTo(items[clampedIndex]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, items, clampedIndex, navigateTo, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-overlay px-3 pt-[8vh] backdrop-blur-xs sm:px-4 sm:pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Search markets, pages, or agent addresses"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-brutal-lg">
        {/* Search Input Header */}
        <div className="flex items-center gap-3 border-b-2 border-border bg-background px-4 py-3.5">
          <LuSearch className="h-4 w-4 shrink-0 text-foreground" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Search markets, pages, or paste Solana wallet address..."
            className="w-full bg-transparent text-sm font-medium text-foreground placeholder:text-ink-muted focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-base border-2 border-border bg-secondary-background text-foreground shadow-brutal-sm transition-all hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none"
          >
            <LuX className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Results List */}
        <div className="max-h-[380px] overflow-y-auto p-2.5">
          {loading && markets.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs font-medium text-ink-muted">
              Loading live markets…
            </p>
          ) : items.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs font-medium text-ink-muted">
              No matching markets or pages. Paste a Solana address to inspect any agent.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {items.map((item, idx) => {
                const active = idx === clampedIndex;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => navigateTo(item)}
                      className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-base border-2 px-3 py-2.5 text-left transition-all ${
                        active
                          ? "border-border bg-main text-black shadow-brutal-sm"
                          : "border-transparent text-foreground hover:border-border hover:bg-background"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-base border-2 border-border ${
                            active
                              ? "bg-chart-3 text-black"
                              : "bg-secondary-background text-foreground"
                          }`}
                        >
                          {item.kind === "address" ? (
                            <LuWallet className="h-3.5 w-3.5" />
                          ) : item.kind === "market" ? (
                            <LuTrendingUp className="h-3.5 w-3.5" />
                          ) : (
                            <LuCompass className="h-3.5 w-3.5" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div
                            className={`truncate text-xs font-bold ${
                              active ? "text-black" : "text-foreground"
                            }`}
                          >
                            {item.label}
                          </div>
                          <div
                            className={`truncate font-mono text-[11px] ${
                              active ? "text-black/80" : "text-ink-muted"
                            }`}
                          >
                            {item.subtitle}
                          </div>
                        </div>
                      </div>
                      <LuArrowRight
                        className={`h-3.5 w-3.5 shrink-0 transition-opacity ${
                          active ? "text-black opacity-100" : "opacity-0"
                        }`}
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Keyboard Hints Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-border bg-background px-3 py-2 text-[11px] font-bold text-ink-secondary sm:px-4">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border-2 border-border bg-secondary-background px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                ↑↓
              </kbd>{" "}
              Navigate
            </span>
            <span>
              <kbd className="rounded border-2 border-border bg-secondary-background px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                ↵
              </kbd>{" "}
              Open
            </span>
          </div>
          <span>
            <kbd className="rounded border-2 border-border bg-secondary-background px-1.5 py-0.5 font-mono text-[10px] text-foreground">
              ESC
            </kbd>{" "}
            Close
          </span>
        </div>
      </div>
    </div>
  );
}
