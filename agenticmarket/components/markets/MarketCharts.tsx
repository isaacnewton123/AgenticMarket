"use client";

import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  createChart,
  type IChartApi,
  type ISeriesApi,
  LineSeries,
  LineStyle,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { LuActivity, LuChartCandlestick, LuTrendingUp } from "react-icons/lu";
import { API_BASE_URL, fetchMarketHistory, fetchMarketPriceFeed } from "../../lib/api";
import { formatProbPercent, truncatePrice8ToNumber } from "../../lib/format";
import type {
  CandleInterval,
  HistoryTimeframe,
  MarketDetail,
  MarketHistoryResponse,
  MarketPriceFeedResponse,
  ProbabilityPoint,
} from "../../lib/types";
import { useTheme } from "../layout/ThemeProvider";

interface MarketChartsProps {
  market: MarketDetail;
  initialHistory: MarketHistoryResponse | null;
  initialPriceFeed: MarketPriceFeedResponse | null;
}

const INTERVALS: readonly CandleInterval[] = ["1m", "5m", "15m"];
const TIMEFRAMES: readonly { id: HistoryTimeframe; label: string }[] = [
  { id: "1h", label: "1H" },
  { id: "6h", label: "6H" },
  { id: "24h", label: "24H" },
  { id: "all", label: "ALL" },
];

function formatUsdPrice(value: number): string {
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatHoverTime(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const mon = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  return `${mon} ${d.getUTCDate()}, ${hh}:${mm} UTC`;
}

function normalizePoints(points: ProbabilityPoint[]): ProbabilityPoint[] {
  const dedup = new Map<number, ProbabilityPoint>();
  for (const pt of points) {
    dedup.set(Math.floor(pt.time), {
      time: Math.floor(pt.time),
      yesBps: pt.yesBps,
      noBps: pt.noBps,
    });
  }
  return [...dedup.values()].sort((a, b) => a.time - b.time);
}

export function MarketCharts({ market, initialHistory, initialPriceFeed }: MarketChartsProps) {
  const { theme } = useTheme();
  const isPriceMarket = market.marketType <= 1 && market.marketKey.startPrice !== "0";
  const isMarketLive = market.status === "active";
  const isSettled = market.status === "final" || market.status === "void";
  const symbolLabel = market.assetSymbol ? `${market.assetSymbol}/USD` : "BTC/USD";

  const [activeTab, setActiveTab] = useState<"price" | "odds">(isPriceMarket ? "price" : "odds");
  const [priceStyle, setPriceStyle] = useState<"candles" | "line">("candles");
  const [interval, setIntervalMode] = useState<CandleInterval>("1m");
  const [timeframe, setTimeframe] = useState<HistoryTimeframe>("all");
  const [showNoLine, setShowNoLine] = useState(false);

  const [priceFeed, setPriceFeed] = useState<MarketPriceFeedResponse | null>(initialPriceFeed);
  const [oddsPoints, setOddsPoints] = useState<ProbabilityPoint[]>(() =>
    normalizePoints(initialHistory?.points ?? []),
  );
  const [hoveredOdds, setHoveredOdds] = useState<{
    yesPct: number;
    noPct: number;
    time: number;
  } | null>(null);
  const [hoveredPrice, setHoveredPrice] = useState<{ price: number; time: number } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const priceAreaSeriesRef = useRef<ISeriesApi<"Area"> | null>(null);
  const yesSeriesRef = useRef<ISeriesApi<"Area"> | null>(null);
  const noSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const priceFeedRef = useRef<MarketPriceFeedResponse | null>(priceFeed);
  const oddsPointsRef = useRef<ProbabilityPoint[]>(oddsPoints);

  useEffect(() => {
    priceFeedRef.current = priceFeed;
  }, [priceFeed]);

  useEffect(() => {
    oddsPointsRef.current = oddsPoints;
  }, [oddsPoints]);

  // Poll live price feed every 3 seconds when viewing Live BTC/SOL/USD tab on non-settled markets
  useEffect(() => {
    if (!isPriceMarket || activeTab !== "price") return;
    let cancelled = false;

    const load = async () => {
      const res = await fetchMarketPriceFeed(market.marketId, { interval, limit: 60 });
      if (!cancelled && res.ok) {
        setPriceFeed(res.data);
      }
    };

    void load();
    if (!isMarketLive) {
      return () => {
        cancelled = true;
      };
    }
    const timer = window.setInterval(() => {
      void load();
    }, 3_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isPriceMarket, isMarketLive, activeTab, market.marketId, interval]);

  // Refetch probability history when timeframe changes
  useEffect(() => {
    if (activeTab !== "odds") return;
    let cancelled = false;
    const load = async () => {
      const res = await fetchMarketHistory(market.marketId, { timeframe, limit: 50 });
      if (!cancelled && res.ok) {
        setOddsPoints(normalizePoints(res.data.points));
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [activeTab, market.marketId, timeframe]);

  // Subscribe to SSE `price.updated` ticks while market is non-settled
  useEffect(() => {
    if (isSettled) return;
    const es = new EventSource(`${API_BASE_URL}/api/v1/stream?marketId=${market.marketId}`);
    const onPrice = (ev: MessageEvent) => {
      try {
        const data = JSON.parse(String(ev.data)) as {
          marketId: string;
          spotPrices: [string, string];
        };
        if (data.marketId.toLowerCase() !== market.marketId.toLowerCase()) return;
        const yesBps = Number((BigInt(data.spotPrices[0]) * 10_000n) / 1_000_000_000n);
        const nowSec = Math.floor(Date.now() / 1000);
        setOddsPoints((prev) => {
          const last = prev[prev.length - 1];
          const nextTime = last && nowSec <= last.time ? last.time + 1 : nowSec;
          return [...prev, { time: nextTime, yesBps, noBps: 10_000 - yesBps }];
        });
      } catch {
        // Ignore malformed SSE event
      }
    };
    es.addEventListener("price.updated", onPrice);
    return () => {
      es.removeEventListener("price.updated", onPrice);
      es.close();
    };
  }, [market.marketId, isSettled]);

  const palette = useMemo(
    () =>
      theme === "dark"
        ? {
            bg: "#1B2540",
            text: "#CBD5E1",
            grid: "#2A385C",
            border: "#000000",
            up: "#05E17A",
            down: "#FF4D50",
            target: "#FACC00",
          }
        : {
            bg: "#FFFFFF",
            text: "#1F2937",
            grid: "#E2E8F0",
            border: "#000000",
            up: "#05E17A",
            down: "#FF4D50",
            target: "#000000",
          },
    [theme],
  );

  // Create & manage Lightweight Charts canvas cleanly
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 310,
      layout: {
        background: { type: ColorType.Solid, color: palette.bg },
        textColor: palette.text,
        fontFamily: "var(--font-geist-mono), ui-monospace, monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: palette.grid },
        horzLines: { color: palette.grid },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: palette.border, labelBackgroundColor: palette.border },
        horzLine: { color: palette.border, labelBackgroundColor: palette.border },
      },
      rightPriceScale: {
        borderColor: palette.border,
      },
      timeScale: {
        borderColor: palette.border,
        timeVisible: true,
        secondsVisible: false,
      },
    });

    chartRef.current = chart;
    candleSeriesRef.current = null;
    priceAreaSeriesRef.current = null;
    yesSeriesRef.current = null;
    noSeriesRef.current = null;

    if (activeTab === "price" && isPriceMarket) {
      if (priceStyle === "candles") {
        const series = chart.addSeries(CandlestickSeries, {
          upColor: palette.up,
          downColor: palette.down,
          borderVisible: false,
          wickUpColor: palette.up,
          wickDownColor: palette.down,
          priceFormat: { type: "price", precision: 2, minMove: 0.01 },
        });
        candleSeriesRef.current = series;
      } else {
        const series = chart.addSeries(AreaSeries, {
          lineColor: palette.up,
          topColor: "rgba(14, 203, 129, 0.28)",
          bottomColor: "rgba(14, 203, 129, 0.0)",
          lineWidth: 2,
          priceFormat: { type: "price", precision: 2, minMove: 0.01 },
        });
        priceAreaSeriesRef.current = series;
      }

      const targetNum = truncatePrice8ToNumber(market.marketKey.startPrice);
      const activeSeries = candleSeriesRef.current ?? priceAreaSeriesRef.current;
      if (activeSeries && targetNum > 0) {
        activeSeries.createPriceLine({
          price: targetNum,
          color: palette.target,
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `Target ${formatUsdPrice(targetNum)}`,
        });
      }

      chart.subscribeCrosshairMove((param) => {
        if (!param.time || !activeSeries) {
          setHoveredPrice(null);
          return;
        }
        const raw = param.seriesData.get(activeSeries) as
          | { close?: number; value?: number }
          | undefined;
        const val = raw?.close ?? raw?.value;
        if (typeof val === "number") {
          setHoveredPrice({ price: val, time: Number(param.time) });
        } else {
          setHoveredPrice(null);
        }
      });
    } else {
      const yesSeries = chart.addSeries(AreaSeries, {
        lineColor: palette.up,
        topColor: "rgba(14, 203, 129, 0.24)",
        bottomColor: "rgba(14, 203, 129, 0.0)",
        lineWidth: 2,
        priceFormat: {
          type: "custom",
          formatter: (p: number) => `${p.toFixed(1)}%`,
          minMove: 0.1,
        },
        autoscaleInfoProvider: () => ({
          priceRange: { minValue: 0, maxValue: 100 },
        }),
      });
      yesSeriesRef.current = yesSeries;

      if (showNoLine) {
        const noSeries = chart.addSeries(LineSeries, {
          color: palette.down,
          lineWidth: 2,
          priceFormat: {
            type: "custom",
            formatter: (p: number) => `${p.toFixed(1)}%`,
            minMove: 0.1,
          },
        });
        noSeriesRef.current = noSeries;
      }

      chart.subscribeCrosshairMove((param) => {
        if (!param.time) {
          setHoveredOdds(null);
          return;
        }
        const raw = param.seriesData.get(yesSeries) as { value?: number } | undefined;
        if (typeof raw?.value === "number") {
          const y = Math.min(Math.max(raw.value, 0), 100);
          setHoveredOdds({
            yesPct: y,
            noPct: Math.max(0, 100 - y),
            time: Number(param.time),
          });
        } else {
          setHoveredOdds(null);
        }
      });
    }

    // Populate initial dataset immediately on chart mount/re-creation
    const currentFeed = priceFeedRef.current;
    if (activeTab === "price" && currentFeed && currentFeed.candles.length > 0) {
      if (candleSeriesRef.current) {
        candleSeriesRef.current.setData(
          currentFeed.candles.map((c) => ({
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          })),
        );
      } else if (priceAreaSeriesRef.current) {
        priceAreaSeriesRef.current.setData(
          currentFeed.candles.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.close,
          })),
        );
      }
      chart.timeScale().fitContent();
    } else if (activeTab === "odds" && oddsPointsRef.current.length > 0) {
      if (yesSeriesRef.current) {
        yesSeriesRef.current.setData(
          oddsPointsRef.current.map((pt) => ({
            time: pt.time as UTCTimestamp,
            value: Number((pt.yesBps / 100).toFixed(2)),
          })),
        );
      }
      if (noSeriesRef.current) {
        noSeriesRef.current.setData(
          oddsPointsRef.current.map((pt) => ({
            time: pt.time as UTCTimestamp,
            value: Number((pt.noBps / 100).toFixed(2)),
          })),
        );
      }
      chart.timeScale().fitContent();
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        chart.applyOptions({ width: Math.floor(entry.contentRect.width) });
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      priceAreaSeriesRef.current = null;
      yesSeriesRef.current = null;
      noSeriesRef.current = null;
    };
  }, [activeTab, isPriceMarket, priceStyle, showNoLine, palette, market.marketKey.startPrice]);

  // Push price candles smoothly into active price series without rebuilding chart
  useEffect(() => {
    if (activeTab !== "price" || !priceFeed || priceFeed.candles.length === 0) return;

    if (candleSeriesRef.current) {
      candleSeriesRef.current.setData(
        priceFeed.candles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        })),
      );
      chartRef.current?.timeScale().fitContent();
    } else if (priceAreaSeriesRef.current) {
      priceAreaSeriesRef.current.setData(
        priceFeed.candles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.close,
        })),
      );
      chartRef.current?.timeScale().fitContent();
    }
  }, [activeTab, priceFeed]);

  // Push probability points smoothly into active odds series
  useEffect(() => {
    if (activeTab !== "odds" || oddsPoints.length === 0) return;
    if (yesSeriesRef.current) {
      yesSeriesRef.current.setData(
        oddsPoints.map((pt) => ({
          time: pt.time as UTCTimestamp,
          value: Number((pt.yesBps / 100).toFixed(2)),
        })),
      );
    }
    if (noSeriesRef.current) {
      noSeriesRef.current.setData(
        oddsPoints.map((pt) => ({
          time: pt.time as UTCTimestamp,
          value: Number((pt.noBps / 100).toFixed(2)),
        })),
      );
    }
    chartRef.current?.timeScale().fitContent();
  }, [activeTab, oddsPoints]);

  const targetNum = isPriceMarket ? truncatePrice8ToNumber(market.marketKey.startPrice) : 0;
  const displayPrice = hoveredPrice?.price ?? priceFeed?.currentPrice ?? targetNum;
  const deltaUsd = displayPrice - targetNum;
  const deltaPct = targetNum > 0 ? (deltaUsd / targetNum) * 100 : 0;
  const isAboveTarget = deltaUsd >= 0;

  const latestPoint = oddsPoints[oddsPoints.length - 1];
  const displayYesLabel = hoveredOdds
    ? `${hoveredOdds.yesPct.toFixed(1)}%`
    : latestPoint
      ? `${(latestPoint.yesBps / 100).toFixed(1)}%`
      : formatProbPercent(market.spotPrices[0]);
  const displayNoLabel = hoveredOdds
    ? `${hoveredOdds.noPct.toFixed(1)}%`
    : latestPoint
      ? `${(latestPoint.noBps / 100).toFixed(1)}%`
      : formatProbPercent(market.spotPrices[1]);

  return (
    <section className="surface-card overflow-hidden">
      {/* Top Toolbar: View Switcher + Sub-Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-border bg-background/70 px-4 py-3 sm:px-6 sm:py-3.5">
        <div className="flex items-center gap-2">
          {isPriceMarket ? (
            <div className="inline-flex rounded-base border-2 border-border bg-secondary-background p-0.5 text-xs shadow-brutal-sm">
              <button
                type="button"
                onClick={() => setActiveTab("price")}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[3px] px-3 py-1.5 font-bold transition-colors ${
                  activeTab === "price"
                    ? "bg-main text-black"
                    : "text-ink-secondary hover:text-foreground"
                }`}
              >
                <LuChartCandlestick className="h-3.5 w-3.5" />
                <span>{isMarketLive ? `Live ${symbolLabel}` : symbolLabel}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("odds")}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[3px] px-3 py-1.5 font-bold transition-colors ${
                  activeTab === "odds"
                    ? "bg-main text-black"
                    : "text-ink-secondary hover:text-foreground"
                }`}
              >
                <LuTrendingUp className="h-3.5 w-3.5" />
                <span>Market Odds</span>
              </button>
            </div>
          ) : (
            <div className="inline-flex items-center gap-2 font-heading text-sm font-bold text-foreground">
              <LuActivity className="h-4 w-4 text-up" />
              <span>Market Odds</span>
            </div>
          )}
        </div>

        {/* Right Controls: Candles/Line + Interval (Price) OR Timeframes + Show No (Odds) */}
        {activeTab === "price" && isPriceMarket ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex rounded-base border-2 border-border bg-secondary-background p-0.5">
              <button
                type="button"
                onClick={() => setPriceStyle("candles")}
                className={`cursor-pointer rounded-[3px] px-2.5 py-1 font-bold transition-colors ${
                  priceStyle === "candles"
                    ? "bg-chart-3 text-black"
                    : "text-ink-secondary hover:text-foreground"
                }`}
              >
                Candles
              </button>
              <button
                type="button"
                onClick={() => setPriceStyle("line")}
                className={`cursor-pointer rounded-[3px] px-2.5 py-1 font-bold transition-colors ${
                  priceStyle === "line"
                    ? "bg-chart-3 text-black"
                    : "text-ink-secondary hover:text-foreground"
                }`}
              >
                Line
              </button>
            </div>

            <div className="inline-flex rounded-base border-2 border-border bg-secondary-background p-0.5 font-mono">
              {INTERVALS.map((iv) => (
                <button
                  key={iv}
                  type="button"
                  onClick={() => setIntervalMode(iv)}
                  className={`cursor-pointer rounded-[3px] px-2 py-1 text-[11px] font-bold transition-colors ${
                    interval === iv
                      ? "bg-main text-black"
                      : "text-ink-secondary hover:text-foreground"
                  }`}
                >
                  {iv}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setShowNoLine((prev) => !prev)}
              className={`cursor-pointer rounded-base border-2 border-border px-2.5 py-1 font-bold transition-colors ${
                showNoLine
                  ? "bg-chart-2 text-white"
                  : "bg-secondary-background text-foreground hover:bg-chart-2/20"
              }`}
            >
              {market.outcomes[1]} line
            </button>

            <div className="inline-flex rounded-base border-2 border-border bg-secondary-background p-0.5 font-mono">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTimeframe(tf.id)}
                  className={`cursor-pointer rounded-[3px] px-2 py-1 text-[11px] font-bold transition-colors ${
                    timeframe === tf.id
                      ? "bg-main text-black"
                      : "text-ink-secondary hover:text-foreground"
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Live Metric Ticker Row */}
      <div className="flex flex-wrap items-baseline justify-between gap-3 px-4 pt-3.5 pb-2 tabular-nums sm:px-6 sm:pt-4">
        {activeTab === "price" && isPriceMarket ? (
          <>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                {formatUsdPrice(displayPrice)}
              </span>
              <span
                className={`inline-flex w-fit items-center rounded-base border-2 border-border px-2 py-0.5 font-mono text-xs font-bold whitespace-nowrap ${
                  isAboveTarget ? "bg-chart-4 text-black" : "bg-chart-2 text-white"
                }`}
              >
                {isAboveTarget ? "+" : ""}
                {formatUsdPrice(deltaUsd)} ({isAboveTarget ? "+" : ""}
                {deltaPct.toFixed(2)}%) vs Target
              </span>
              {isMarketLive ? (
                <span className="inline-flex w-fit items-center gap-1.5 rounded-base border-2 border-border bg-chart-3 px-2 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wide text-black whitespace-nowrap">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-black" />
                  LIVE
                </span>
              ) : (
                <span className="inline-flex w-fit items-center gap-1.5 rounded-base border-2 border-border bg-elevated px-2 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wide text-foreground whitespace-nowrap">
                  {isSettled ? "SETTLED" : "CLOSED"}
                </span>
              )}
            </div>

            <div className="font-mono text-xs font-bold text-ink-secondary">
              {hoveredPrice
                ? formatHoverTime(hoveredPrice.time)
                : `Target: ${formatUsdPrice(targetNum)}`}
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline gap-5">
              <div className="flex items-baseline gap-2">
                <span className="rounded border-2 border-border bg-chart-4 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-black">
                  {market.outcomes[0]}
                </span>
                <span className="font-mono text-2xl font-bold text-foreground">
                  {displayYesLabel}
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="rounded border-2 border-border bg-chart-2 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-white">
                  {market.outcomes[1]}
                </span>
                <span className="font-mono text-lg font-bold text-foreground">
                  {displayNoLabel}
                </span>
              </div>
            </div>

            <div className="font-mono text-xs font-bold text-ink-secondary">
              {hoveredOdds
                ? formatHoverTime(hoveredOdds.time)
                : `Recent Avg: ${formatProbPercent(market.twapPrices[0])} ${market.outcomes[0]}`}
            </div>
          </>
        )}
      </div>

      {/* TradingView Lightweight Charts Canvas */}
      <div className="px-2 pb-4 sm:px-3">
        <div ref={containerRef} className="h-[250px] w-full sm:h-[310px]" />
      </div>
    </section>
  );
}
