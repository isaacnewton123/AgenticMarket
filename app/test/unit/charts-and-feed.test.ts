import { describe, expect, test } from "bun:test";
import { Keypair } from "@solana/web3.js";
import { createApp } from "../../src/app.ts";
import type { IndexedMarket } from "../../src/indexer/store.ts";
import { DEFAULT_PROGRAM_ID } from "../../src/solana/program.ts";

const PRICE_MARKET_ID = `0x${"11".repeat(32)}` as const;
const TREND_MARKET_ID = `0x${"22".repeat(32)}` as const;
const TRADER_A = Keypair.generate().publicKey.toBase58();

function seedMarkets() {
  const runtime = createApp({
    config: {
      chainId: "localnet",
      cluster: "localnet",
      programId: DEFAULT_PROGRAM_ID,
      indexerEnabled: false,
    },
  });

  const nowSec = Math.floor(Date.now() / 1000);
  const priceMarket: IndexedMarket = {
    marketId: PRICE_MARKET_ID,
    engine: "binary",
    engineAddress: DEFAULT_PROGRAM_ID,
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
      rulesHash: `0x${"aa".repeat(32)}`,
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
      truthSources: ["https://pyth.network/price-feeds/crypto-btc-usd"],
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
    txHash: "5wJ6f4Z9x8y2m1k9p3q7r2s4t6v8w1x3y5z7a9b1c3d5e7f9g1h3j5k7m9n1p3q",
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
    txHash: "2aB3c4D5e6F7g8H9j1K2m3N4p5Q6r7S8t9U1v2W3x4Y5z6A7b8C9d1E2f3G4h5J",
  });

  return runtime;
}

describe("Solana Market History, Live OHLC Price Feed & Visual Metadata APIs", () => {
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
    expect(latestTrade.trader).toBe(TRADER_A);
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

    expect(json.symbol).toBe("BTC");
    expect(json.targetPrice).toBe(95_420);
    expect(json.source).toBe("pyth-sim");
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

    const trendRes = await app.handle(
      new Request(`http://localhost/api/v1/markets/${TREND_MARKET_ID}/price-feed`),
    );
    expect(trendRes.status).toBe(400);
  });
});
