"use client";

import dynamic from "next/dynamic";
import type { MarketDetail, MarketHistoryResponse, MarketPriceFeedResponse } from "../../lib/types";

const MarketChartsImpl = dynamic(() => import("./MarketCharts").then((mod) => mod.MarketCharts), {
  ssr: false,
  loading: () => (
    <div className="surface-card h-[420px] animate-pulse rounded-xl p-5">
      <div className="flex items-center justify-between">
        <div className="h-7 w-44 rounded-lg bg-elevated" />
        <div className="h-7 w-32 rounded-lg bg-elevated" />
      </div>
      <div className="mt-4 h-[320px] rounded-lg bg-elevated/60" />
    </div>
  ),
});

export function MarketChartsDynamic({
  market,
  initialHistory,
  initialPriceFeed,
}: {
  market: MarketDetail;
  initialHistory: MarketHistoryResponse | null;
  initialPriceFeed: MarketPriceFeedResponse | null;
}) {
  return (
    <MarketChartsImpl
      market={market}
      initialHistory={initialHistory}
      initialPriceFeed={initialPriceFeed}
    />
  );
}
