import { describe, expect, test } from "bun:test";
import type { Hex } from "viem";
import { createApp } from "../../src/app.ts";
import type { IndexedMarket } from "../../src/indexer/store.ts";

const PRICE_MARKET_ID = `0x${"11".repeat(32)}` as Hex;
const TREND_MARKET_ID = `0x${"22".repeat(32)}` as Hex;
const ENGINE_ADDR = "0x1111111111111111111111111111111111111111" as const;
const TRADER_A = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as const;

function seedMarkets() {
  const runtime = createApp({
    config: {
      chainId: 31337,
      binaryEngineAddress: ENGINE_ADDR,
      indexerEnabled: false,
    },
  });

  const nowSec = Math.floor(Date.now() / 1000);
  const priceMarket: IndexedMarket = {
    marketId: PRICE_MARKET_ID,
    engine: "binary",
    engineAddress: ENGINE_ADDR,
    marketType: 0,
    title: "Will Bitcoin be above $95,420 in 1 hour?",
    category: "crypto",
    iconKey: "btc",
    assetSymbol: "BTC",
    outcomes: ["UP", "DOWN"],
    marketKey: {
      marketType: 0,
      outcomeCount: 2,
      startTime: nowSec - 1200,
      cutoffTime: nowSec + 2100,
      estimatedEndTime: nowSec + 2400,
      disputeWindow: 0,
      sourceTimeout: 86_400,
      twapWindow: 1800,
      seed: "30000000",
      maxPosition: "45000000",
      initialProbBps: [5000, 5000, 0, 0, 0],
      startPrice: "9542000000000",
      rulesHash: `0x${"aa".repeat(32)}` as Hex,
    },
    statusCode: 1,
    pauseTime: 0,
    reservesUnits: [24_000_000n, 36_000_000n],
    vaultSharesUnits: [0n, 0n],
    collateralUnits: 45_000_000n,
    feeAccUnits: 200_000n,
    volume24hUnits: 15_000_000n,
    spotPrices: [600_000_000n, 400_000_000n],
    twapPrices: [550_000_000n, 450_000_000n],
    outcome: null,
    endPrice: null,
    frozenTwap0: null,
    voidReason: null,
    sweptToVaultUnits: null,
    resolution: null,
    rules: {
      version: "1.0",
      question: "Will Bitcoin be above $95,420 in 1 hour?",
      outcomes: ["UP", "DOWN"],
      truthSources: ["https://data.chain.link/feeds/bsc/mainnet/btc-usd"],
      resolutionLogic: "UP if endPrice >= startPrice",
      tieRule: "UP",
      voidConditions: ["Stale feed"],
    },
    createdBlock: 1n,
    createdAt: nowSec - 1200,
    settledAt: null,
  };

  const trendMarket: IndexedMarket = {
    ...priceMarket,
    marketId: TREND_MARKET_ID,
    marketType: 2,
    title: "Will Arsenal beat Chelsea in the Premier League match?",
    category: "sports",
    iconKey: "football",
    assetSymbol: undefined,
    outcomes: ["Yes", "No"],
    marketKey: {
      ...priceMarket.marketKey,
      marketType: 2,
      startPrice: "0",
      initialProbBps: [6200, 3800, 0, 0, 0],
    },
  };

  runtime.store.upsertMarket(priceMarket);
  runtime.store.upsertMarket(trendMarket);
  runtime.store.recordTrade({
    marketId: PRICE_MARKET_ID,
    trader: TRADER_A,
    outcome: 0,
    isBuy: true,
    collateralUnits: 10_000_000n,
    sharesUnits: 16_000_000n,
    feeUnits: 100_000n,
    price0After: 580_000_000n,
    blockNumber: 5n,
    timestamp: nowSec - 600,
    txHash: `0x${"ab".repeat(32)}` as Hex,
  });
  runtime.store.recordTrade({
    marketId: PRICE_MARKET_ID,
    trader: TRADER_A,
    outcome: 0,
    isBuy: true,
    collateralUnits: 5_000_000n,
    sharesUnits: 8_000_000n,
    feeUnits: 50_000n,
    price0After: 640_000_000n,
    blockNumber: 8n,
    timestamp: nowSec - 240,
    txHash: `0x${"cd".repeat(32)}` as Hex,
  });

  return runtime;
}

describe("Market History, Live OHLC Price Feed & Visual Metadata APIs", () => {
  test("GET /api/v1/markets includes iconKey, assetSymbol, and sparkline points", async () => {
    const { app } = seedMarkets();
    const res = await app.handle(new Request("http://localhost/api/v1/markets"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      items: Array<{
        marketId: string;
        iconKey: string;
        assetSymbol?: string;
        sparkline: number[];
      }>;
    };
    const btc = json.items.find((i) => i.marketId === PRICE_MARKET_ID);
    expect(btc?.iconKey).toBe("btc");
    expect(btc?.assetSymbol).toBe("BTC");
    expect(Array.isArray(btc?.sparkline)).toBe(true);
    expect((btc?.sparkline.length ?? 0) >= 2).toBe(true);

    const sports = json.items.find((i) => i.marketId === TREND_MARKET_ID);
    expect(sports?.iconKey).toBe("football");
  });

  test("GET /api/v1/markets/:id/history returns strictly-increasing probability points and newest-first recentTrades", async () => {
    const { app } = seedMarkets();
    const res = await app.handle(
      new Request(
        `http://localhost/api/v1/markets/${PRICE_MARKET_ID}/history?timeframe=all&limit=10`,
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");

    const json = (await res.json()) as {
      points: Array<{ time: number; yesBps: number; noBps: number }>;
      recentTrades: Array<{
        txHash: string;
        trader: string;
        action: string;
        side: number;
        priceBps: number;
        timestamp: number;
      }>;
    };

    expect(json.points.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < json.points.length; i++) {
      const curr = json.points[i];
      const prev = json.points[i - 1];
      if (!curr || !prev) throw new Error("Missing probability point");
      expect(curr.time).toBeGreaterThan(prev.time);
      expect(curr.yesBps + curr.noBps).toBe(10_000);
    }

    expect(json.recentTrades.length).toBe(2);
    const [latestTrade, olderTrade] = json.recentTrades;
    if (!latestTrade || !olderTrade) throw new Error("Missing recent trades");
    expect(latestTrade.timestamp).toBeGreaterThanOrEqual(olderTrade.timestamp);
    expect(latestTrade.action).toBe("buy");
    expect(latestTrade.priceBps).toBe(6400);
  });

  test("GET /api/v1/markets/:id/price-feed returns strictly-increasing OHLC candles with targetPrice & deltaUsd", async () => {
    const { app } = seedMarkets();
    const res = await app.handle(
      new Request(
        `http://localhost/api/v1/markets/${PRICE_MARKET_ID}/price-feed?interval=1m&limit=40`,
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");

    const json = (await res.json()) as {
      symbol: string;
      targetPrice: number;
      currentPrice: number;
      deltaUsd: number;
      deltaPercent: number;
      source: string;
      candles: Array<{ time: number; open: number; high: number; low: number; close: number }>;
    };

    expect(json.symbol).toBe("BTC/USD");
    expect(json.targetPrice).toBe(95_420);
    expect(json.source).toBe("chainlink-sim");
    expect(json.candles.length).toBe(40);
    expect(Math.abs(json.deltaUsd - (json.currentPrice - json.targetPrice))).toBeLessThan(0.02);

    for (let i = 0; i < json.candles.length; i++) {
      const c = json.candles[i];
      if (!c) throw new Error("Missing candle");
      expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
      expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
      if (i > 0) {
        const prev = json.candles[i - 1];
        if (!prev) throw new Error("Missing previous candle");
        expect(c.time).toBeGreaterThan(prev.time);
      }
    }

    // Trend market rejects price-feed cleanly with 400 NOT_A_PRICE_MARKET
    const trendRes = await app.handle(
      new Request(`http://localhost/api/v1/markets/${TREND_MARKET_ID}/price-feed`),
    );
    expect(trendRes.status).toBe(400);
  });
});
