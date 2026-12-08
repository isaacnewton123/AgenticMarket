"use client";

import { LuRadio } from "react-icons/lu";
import { cn } from "../../lib/utils";

export type StreamState = "connected" | "reconnecting" | "idle";

export function LiveStreamBadge({ state, className }: { state: StreamState; className?: string }) {
  if (state === "connected") {
    return (
      <span
        className={cn(
          "inline-flex w-fit max-w-full shrink-0 items-center gap-1.5 rounded-base border-2 border-border bg-chart-4 px-2.5 py-1 text-[11px] font-bold text-black whitespace-nowrap",
          className,
        )}
      >
        <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-black" />
        <span>Live SSE</span>
      </span>
    );
  }
  if (state === "reconnecting") {
    return (
      <span
        className={cn(
          "inline-flex w-fit max-w-full shrink-0 items-center gap-1.5 rounded-base border-2 border-border bg-chart-3 px-2.5 py-1 text-[11px] font-bold text-black whitespace-nowrap",
          className,
        )}
      >
        <LuRadio className="h-3 w-3 shrink-0 animate-pulse" />
        <span>Reconnecting</span>
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex w-fit max-w-full shrink-0 items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-2.5 py-1 text-[11px] font-bold text-foreground whitespace-nowrap",
        className,
      )}
    >
      <LuRadio className="h-3 w-3 shrink-0" />
      <span>Synced</span>
    </span>
  );
}
