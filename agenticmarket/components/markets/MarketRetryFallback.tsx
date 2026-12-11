"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { LuArrowLeft, LuRefreshCw, LuTrendingUp } from "react-icons/lu";
import { fetchMarketDetail } from "../../lib/api";

const AUTO_RETRY_DELAYS_MS = [1_500, 3_000, 6_000] as const;

export function MarketRetryFallback({
  marketId,
  initialMessage,
  notFound = false,
}: {
  marketId: string;
  initialMessage: string;
  notFound?: boolean;
}) {
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [manualRetrying, setManualRetrying] = useState(false);
  const [statusMessage, setStatusMessage] = useState(initialMessage);
  const [isDefinitelyNotFound, setIsDefinitelyNotFound] = useState(notFound);
  const isAutoRetrying = !isDefinitelyNotFound && attempt < AUTO_RETRY_DELAYS_MS.length;
  const retrying = manualRetrying || isAutoRetrying;

  const attemptRefresh = useCallback(async () => {
    setManualRetrying(true);
    const res = await fetchMarketDetail(marketId);
    if (res.ok) {
      router.refresh();
      return true;
    }
    setStatusMessage(res.message);
    if (res.status === 404 || res.code === "MARKET_NOT_FOUND") {
      setIsDefinitelyNotFound(true);
    }
    setManualRetrying(false);
    return false;
  }, [marketId, router]);

  useEffect(() => {
    if (!isAutoRetrying) {
      return;
    }
    const delayMs = AUTO_RETRY_DELAYS_MS[attempt] ?? 3_000;
    const timer = setTimeout(() => {
      void attemptRefresh().then((recovered) => {
        if (!recovered) {
          setAttempt((prev) => prev + 1);
        }
      });
    }, delayMs);
    return () => clearTimeout(timer);
  }, [attempt, attemptRefresh, isAutoRetrying]);

  return (
    <div className="surface-card p-8 text-center sm:p-10">
      <LuTrendingUp className="mx-auto mb-3 h-7 w-7 text-main" />
      <h2 className="font-heading text-base font-bold text-foreground">
        {isDefinitelyNotFound ? "Market Not Found" : "Refreshing Market State"}
      </h2>
      <p className="mx-auto mt-1.5 max-w-md text-xs text-ink-secondary">
        {isDefinitelyNotFound
          ? statusMessage
          : "The Read Layer API is recovering from a temporary upstream hiccup. Retrying automatically via our API..."}
      </p>
      <p className="mt-1 font-mono text-[11px] text-ink-muted">{statusMessage}</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
        {!isDefinitelyNotFound && (
          <button
            type="button"
            disabled={retrying}
            onClick={() => {
              void attemptRefresh();
            }}
            className="inline-flex items-center gap-1.5 rounded-base border-2 border-border bg-main px-4 py-2 text-xs font-bold text-black shadow-brutal-sm brutal-press-sm disabled:opacity-60"
          >
            <LuRefreshCw className={`h-3.5 w-3.5 ${retrying ? "animate-spin" : ""}`} />
            <span>{retrying ? "Retrying..." : "Retry Now"}</span>
          </button>
        )}
        <Link
          href="/market"
          className="inline-flex items-center gap-1.5 rounded-base border-2 border-border bg-background px-4 py-2 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm"
        >
          <LuArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Markets</span>
        </Link>
      </div>
    </div>
  );
}
