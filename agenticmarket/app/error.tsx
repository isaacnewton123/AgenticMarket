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
    <div className="mx-auto my-16 max-w-lg rounded-xl border border-down/30 bg-surface p-6 text-center">
      <LuTriangleAlert className="mx-auto mb-3 h-8 w-8 text-down" />
      <h2 className="text-base font-semibold text-ink">Something went wrong</h2>
      <p className="mt-1.5 text-xs text-ink-muted">
        {error.message || "Unexpected rendering error."}
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-xs font-semibold text-on-accent hover:bg-accent-hover cursor-pointer"
      >
        <LuRefreshCw className="h-3.5 w-3.5" />
        Try Again
      </button>
    </div>
  );
}
