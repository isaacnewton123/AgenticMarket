"use client";

import { LuBot } from "react-icons/lu";
import { formatCents } from "../../lib/format";
import type { MarketDetail } from "../../lib/types";

export function MobileTradeBar({ market }: { market: MarketDetail }) {
  const scrollToTradePanel = () => {
    const el = document.getElementById("trade-panel");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-border bg-secondary-background px-4 py-3 shadow-[0_-4px_0_0_var(--border)] lg:hidden">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 font-mono text-xs font-bold tabular-nums">
          <span className="inline-flex w-fit max-w-[108px] truncate items-center rounded-base border-2 border-border bg-chart-4 px-2 py-1 text-black whitespace-nowrap sm:max-w-none">
            {market.outcomes[0]} {formatCents(market.spotPrices[0])}
          </span>
          <span className="inline-flex w-fit max-w-[108px] truncate items-center rounded-base border-2 border-border bg-chart-2 px-2 py-1 text-white whitespace-nowrap sm:max-w-none">
            {market.outcomes[1]} {formatCents(market.spotPrices[1])}
          </span>
        </div>

        <button
          type="button"
          onClick={scrollToTradePanel}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-base border-2 border-border bg-main px-3 py-2 text-xs font-bold text-black whitespace-nowrap shadow-brutal-sm brutal-press"
        >
          <LuBot className="h-3.5 w-3.5 shrink-0" />
          <span>{market.status === "active" ? "Trade / Prompt" : "Settlement Status"}</span>
        </button>
      </div>
    </div>
  );
}
