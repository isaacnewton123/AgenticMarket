"use client";

import { LuRefreshCw, LuTriangleAlert } from "react-icons/lu";
import { DashboardShell } from "../components/layout/DashboardShell";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <DashboardShell>
      <div className="surface-card mx-auto my-12 max-w-lg bg-down-soft p-6 text-center sm:p-8">
        <LuTriangleAlert className="mx-auto mb-3 h-8 w-8 text-down" />
        <h2 className="font-heading text-base font-bold text-foreground">Something went wrong</h2>
        <p className="mt-1.5 text-xs text-ink-secondary">
          {error.message || "Unexpected rendering error."}
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-4 inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-base border-2 border-border bg-main px-4 text-xs font-bold text-black shadow-shadow brutal-press"
        >
          <LuRefreshCw className="h-3.5 w-3.5" />
          <span>Try Again</span>
        </button>
      </div>
    </DashboardShell>
  );
}
