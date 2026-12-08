"use client";

import { LuRefreshCw, LuTriangleAlert } from "react-icons/lu";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="surface-card mx-auto my-16 max-w-lg bg-down-soft p-6 text-center">
      <LuTriangleAlert className="mx-auto mb-3 h-8 w-8 text-down" />
      <h2 className="font-heading text-base font-bold text-foreground">Something went wrong</h2>
      <p className="mt-1.5 text-xs text-ink-secondary">
        {error.message || "Unexpected rendering error."}
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-base border-2 border-border bg-main px-4 py-2 text-xs font-bold text-black shadow-brutal-sm brutal-press"
      >
        <LuRefreshCw className="h-3.5 w-3.5" />
        <span>Try Again</span>
      </button>
    </div>
  );
}
