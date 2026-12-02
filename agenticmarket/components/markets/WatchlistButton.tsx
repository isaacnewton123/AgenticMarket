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
        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
          saved
            ? "border-accent/50 bg-accent/15 text-accent"
            : "border-hairline bg-canvas text-ink-secondary hover:border-border-strong hover:bg-elevated hover:text-ink"
        }`}
      >
        <LuStar className={`h-3.5 w-3.5 ${saved ? "fill-accent text-accent" : ""}`} />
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
      className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
        saved
          ? "border-accent/40 bg-accent/15 text-accent"
          : "border-transparent text-ink-muted hover:border-hairline hover:bg-elevated hover:text-ink"
      }`}
    >
      <LuStar className={`h-3.5 w-3.5 ${saved ? "fill-accent text-accent" : ""}`} />
    </button>
  );
}
