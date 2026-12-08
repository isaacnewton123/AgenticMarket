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
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[12vh] backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Search markets, pages, or agent addresses"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-hairline bg-surface shadow-2xl">
        {/* Search Input Header */}
        <div className="flex items-center gap-3 border-b border-hairline px-4 py-3.5">
          <LuSearch className="h-4 w-4 shrink-0 text-ink-muted" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Search markets, pages, or paste Solana wallet address..."
            className="w-full bg-transparent text-sm text-ink placeholder:text-ink-muted focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-hairline text-ink-muted transition-colors hover:bg-elevated hover:text-ink cursor-pointer"
          >
            <LuX className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Results List */}
        <div className="max-h-[380px] overflow-y-auto p-2">
          {loading && markets.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-ink-muted">Loading live markets…</p>
          ) : items.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-ink-muted">
              No matching markets or pages. Paste a Solana address to inspect any agent.
            </p>
          ) : (
            <ul className="space-y-1">
              {items.map((item, idx) => {
                const active = idx === clampedIndex;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => navigateTo(item)}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                        active ? "bg-elevated text-ink" : "text-ink-secondary hover:bg-elevated/60"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                            active
                              ? "border-accent/40 bg-accent/15 text-accent"
                              : "border-hairline bg-canvas text-ink-muted"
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
                          <div className="truncate text-xs font-semibold text-ink">
                            {item.label}
                          </div>
                          <div className="truncate font-mono text-[11px] text-ink-muted">
                            {item.subtitle}
                          </div>
                        </div>
                      </div>
                      <LuArrowRight
                        className={`h-3.5 w-3.5 shrink-0 transition-opacity ${
                          active ? "text-accent opacity-100" : "opacity-0"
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
        <div className="flex items-center justify-between border-t border-hairline bg-canvas/60 px-4 py-2 text-[11px] text-ink-muted">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px]">
                ↑↓
              </kbd>{" "}
              Navigate
            </span>
            <span>
              <kbd className="rounded border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px]">
                ↵
              </kbd>{" "}
              Open
            </span>
          </div>
          <span>
            <kbd className="rounded border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px]">
              ESC
            </kbd>{" "}
            Close
          </span>
        </div>
      </div>
    </div>
  );
}
