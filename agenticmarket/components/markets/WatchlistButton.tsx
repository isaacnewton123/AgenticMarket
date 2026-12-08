"use client";

import { LuStar } from "react-icons/lu";
import { useWatchlist } from "../../lib/watchlist";
import { useToast } from "../ui/ToastProvider";

interface WatchlistButtonProps {
  marketId: string;
  variant?: "icon" | "button";
}

export function WatchlistButton({ marketId, variant = "icon" }: WatchlistButtonProps) {
  const { has, toggle } = useWatchlist();
  const { toast } = useToast();
  const saved = has(marketId);

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const added = toggle(marketId);
    toast(added ? "Added to Watchlist" : "Removed from Watchlist", added ? "success" : "info");
  };

  if (variant === "button") {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-pressed={saved}
        className={`inline-flex w-fit max-w-full shrink-0 cursor-pointer items-center gap-1.5 rounded-base border-2 border-border px-3 py-1.5 text-xs font-bold whitespace-nowrap shadow-brutal-sm brutal-press ${
          saved ? "bg-chart-3 text-black" : "bg-secondary-background text-foreground"
        }`}
      >
        <LuStar className={`h-3.5 w-3.5 shrink-0 ${saved ? "fill-black text-black" : ""}`} />
        <span>{saved ? "Saved" : "Watch"}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-pressed={saved}
      aria-label={saved ? "Remove from watchlist" : "Add to watchlist"}
      title={saved ? "Remove from watchlist" : "Add to watchlist"}
      className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-base border-2 transition-colors ${
        saved
          ? "border-border bg-chart-3 text-black"
          : "border-border bg-secondary-background text-foreground hover:bg-chart-3 hover:text-black"
      }`}
    >
      <LuStar className={`h-3.5 w-3.5 ${saved ? "fill-black text-black" : ""}`} />
    </button>
  );
}
