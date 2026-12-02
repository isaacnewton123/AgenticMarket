"use client";

import { LuRadio } from "react-icons/lu";

export type StreamState = "connected" | "reconnecting" | "idle";

export function LiveStreamBadge({ state }: { state: StreamState }) {
  if (state === "connected") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-up/30 bg-up-soft px-2.5 py-1 text-[11px] font-medium text-up">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-up" />
        Live SSE
      </span>
    );
  }
  if (state === "reconnecting") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/15 px-2.5 py-1 text-[11px] font-medium text-accent">
        <LuRadio className="h-3 w-3 animate-pulse" />
        Reconnecting
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-elevated px-2.5 py-1 text-[11px] font-medium text-ink-muted">
      <LuRadio className="h-3 w-3" />
      Synced
    </span>
  );
}
