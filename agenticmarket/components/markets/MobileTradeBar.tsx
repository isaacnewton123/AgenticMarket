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
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-canvas/95 px-4 py-3 backdrop-blur-md lg:hidden">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-mono text-xs font-bold tabular-nums">
          <span className="rounded-md border border-up/30 bg-up-soft px-2 py-1 text-up">
            {market.outcomes[0]} {formatCents(market.spotPrices[0])}
          </span>
          <span className="rounded-md border border-down/30 bg-down-soft px-2 py-1 text-down">
            {market.outcomes[1]} {formatCents(market.spotPrices[1])}
          </span>
        </div>

        <button
          type="button"
          onClick={scrollToTradePanel}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-bold text-on-accent transition-colors hover:bg-accent-hover cursor-pointer"
        >
          <LuBot className="h-3.5 w-3.5" />
          <span>Trade / Copy Prompt</span>
        </button>
      </div>
    </div>
  );
}
