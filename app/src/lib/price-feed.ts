export type CandleInterval = "1m" | "5m" | "15m";

export interface OhlcCandle {
  time: number; // Unix seconds (strictly ascending, unique)
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface MarketPriceFeedResponse {
  marketId: string;
  symbol: string;
  interval: CandleInterval;
  targetPrice: number;
  currentPrice: number;
  deltaUsd: number;
  deltaPercent: number;
  source: "live-market" | "chainlink-sim";
  candles: OhlcCandle[];
}

const INTERVAL_SECONDS: Record<CandleInterval, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
};

interface CachedCandles {
  expiresAtMs: number;
  candles: OhlcCandle[];
}

const upstreamCache = new Map<string, CachedCandles>();

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Deterministic pseudo-random PRNG (mulberry32) seeded by marketId + bucket index
 * so local Anvil / offline candles stay consistent across polls while smoothly ticking the open bar.
 */
function seededUnit(seed: number): number {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Generates smooth, strictly-increasing OHLC candles anchored to the market's on-chain
 * Chainlink startPrice, with a gentle live micro-tick on the current open candle.
 */
export function buildSimulatedCandles(params: {
  marketId: string;
  targetPrice: number;
  anchorPrice?: number;
  interval: CandleInterval;
  limit: number;
  nowMs?: number;
}): OhlcCandle[] {
  const stepSec = INTERVAL_SECONDS[params.interval];
  const count = Math.min(Math.max(params.limit, 10), 120);
  const nowMs = params.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const currentBucket = Math.floor(nowSec / stepSec) * stepSec;
  const startBucket = currentBucket - (count - 1) * stepSec;
  const baseSeed = hashSeed(`${params.marketId}:${params.interval}`);

  const basePrice =
    params.anchorPrice && params.anchorPrice > 0 ? params.anchorPrice : params.targetPrice;
  const volatility =
    basePrice * (params.interval === "1m" ? 0.00085 : params.interval === "5m" ? 0.0014 : 0.0022);

  // Start slightly near targetPrice and evolve deterministically per bucket
  let prevClose = round2(basePrice * (1 - 0.0012 + (seededUnit(baseSeed) - 0.5) * 0.0015));
  const candles: OhlcCandle[] = [];

  for (let i = 0; i < count; i++) {
    const bucketTime = startBucket + i * stepSec;
    const s = baseSeed ^ Math.imul(bucketTime / stepSec, 2654435761);
    const drift = (seededUnit(s + 1) - 0.485) * volatility;
    // Mean-revert gently toward basePrice so the target line stays cleanly in view
    const reversion = (basePrice - prevClose) * 0.06;
    let close = round2(Math.max(1, prevClose + drift + reversion));

    // Apply live 3-second micro-tick on the active open candle
    if (i === count - 1) {
      const tickStep = Math.floor(nowMs / 3000);
      const micro = Math.sin(tickStep * 0.9 + (baseSeed % 17)) * volatility * 0.32;
      close = round2(Math.max(1, close + micro));
    }

    const open = prevClose;
    const wickUp = seededUnit(s + 2) * volatility * 0.55;
    const wickDown = seededUnit(s + 3) * volatility * 0.55;
    const high = round2(Math.max(open, close) + wickUp);
    const low = round2(Math.max(1, Math.min(open, close) - wickDown));

    candles.push({
      time: bucketTime,
      open,
      high,
      low,
      close,
    });
    prevClose = close;
  }

  return candles;
}

async function fetchCoinbaseCandles(
  interval: CandleInterval,
  limit: number,
  timeoutMs = 2500,
): Promise<OhlcCandle[] | null> {
  const granularity = INTERVAL_SECONDS[interval];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      `https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=${granularity}`,
      {
        signal: controller.signal,
        headers: { accept: "application/json", "user-agent": "AgenticMarket/5.0" },
      },
    );
    if (!res.ok) return null;
    const raw = (await res.json()) as Array<[number, number, number, number, number, number]>;
    if (!Array.isArray(raw) || raw.length === 0) return null;

    // Coinbase returns [time, low, high, open, close, volume] descending
    const sorted = [...raw]
      .filter((r) => Array.isArray(r) && r.length >= 5)
      .sort((a, b) => a[0] - b[0])
      .slice(-limit);

    const dedup = new Map<number, OhlcCandle>();
    for (const [time, low, high, open, close] of sorted) {
      dedup.set(Math.floor(time), {
        time: Math.floor(time),
        open: round2(open),
        high: round2(high),
        low: round2(low),
        close: round2(close),
      });
    }
    return [...dedup.values()].sort((a, b) => a.time - b.time);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchKrakenCandles(
  interval: CandleInterval,
  limit: number,
  timeoutMs = 2500,
): Promise<OhlcCandle[] | null> {
  const krakenInterval = interval === "1m" ? 1 : interval === "5m" ? 5 : 15;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      `https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=${krakenInterval}`,
      {
        signal: controller.signal,
        headers: { accept: "application/json" },
      },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      result?: Record<string, Array<[number, string, string, string, string]>>;
    };
    const rows = json.result?.XXBTZUSD ?? json.result?.XBTUSD;
    if (!Array.isArray(rows) || rows.length === 0) return null;

    const dedup = new Map<number, OhlcCandle>();
    for (const row of rows.slice(-limit)) {
      const time = Math.floor(Number(row[0]));
      dedup.set(time, {
        time,
        open: round2(Number(row[1])),
        high: round2(Number(row[2])),
        low: round2(Number(row[3])),
        close: round2(Number(row[4])),
      });
    }
    return [...dedup.values()].sort((a, b) => a.time - b.time);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Dual-mode live OHLC price feed:
 * - Local Anvil (chainId 31337): deterministic Chainlink-anchored live ticking candles
 * - Testnet/Mainnet (97/56): Coinbase -> Kraken live candles (5s cache), graceful Chainlink-sim fallback
 */
export async function fetchMarketPriceFeed(params: {
  chainId: number;
  marketId: string;
  symbol: string;
  targetPrice: number;
  interval: CandleInterval;
  limit: number;
}): Promise<MarketPriceFeedResponse> {
  const limit = Math.min(Math.max(params.limit, 10), 120);
  let candles: OhlcCandle[] | null = null;
  let source: "live-market" | "chainlink-sim" = "chainlink-sim";

  if (params.chainId !== 31337) {
    const cacheKey = `${params.symbol}:${params.interval}:${limit}`;
    const cached = upstreamCache.get(cacheKey);
    if (cached && cached.expiresAtMs > Date.now()) {
      candles = cached.candles;
      source = "live-market";
    } else {
      const live =
        (await fetchCoinbaseCandles(params.interval, limit)) ??
        (await fetchKrakenCandles(params.interval, limit));
      if (live && live.length >= 2) {
        candles = live;
        source = "live-market";
        upstreamCache.set(cacheKey, {
          expiresAtMs: Date.now() + 5_000,
          candles: live,
        });
      }
    }
  }

  if (!candles || candles.length === 0) {
    candles = buildSimulatedCandles({
      marketId: params.marketId,
      targetPrice: params.targetPrice,
      interval: params.interval,
      limit,
    });
    source = "chainlink-sim";
  }

  const latestCandle = candles[candles.length - 1];
  const currentPrice = latestCandle ? latestCandle.close : params.targetPrice;
  const deltaUsd = round2(currentPrice - params.targetPrice);
  const deltaPercent =
    params.targetPrice > 0
      ? Math.round(((currentPrice - params.targetPrice) / params.targetPrice) * 10_000) / 100
      : 0;

  return {
    marketId: params.marketId,
    symbol: params.symbol,
    interval: params.interval,
    targetPrice: round2(params.targetPrice),
    currentPrice: round2(currentPrice),
    deltaUsd,
    deltaPercent,
    source,
    candles,
  };
}
