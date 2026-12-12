import { describe, expect, test } from "bun:test";
import {
  buildMarketShareSummary,
  buildMarketShareUrl,
  buildTelegramShareUrl,
  buildXShareUrl,
  formatMarketCategoryLabel,
  inferMarketIconKey,
} from "../lib/share";

describe("Share Market Helpers & Icon Inference", () => {
  test("infers crisp iconKey from explicit metadata, marketType, title, or category", () => {
    expect(inferMarketIconKey({ iconKey: "esports" })).toBe("esports");
    expect(inferMarketIconKey({ marketType: 0 })).toBe("btc");
    expect(
      inferMarketIconKey({ marketType: 0, title: "Will SOL be above $59.09 at 16:00 UTC?" }),
    ).toBe("sol");
    expect(
      inferMarketIconKey({ marketType: 1, title: "Will SOL be above $60.00 at 20:00 UTC?" }),
    ).toBe("sol");
    expect(inferMarketIconKey({ title: "Will Bitcoin close above $100k?" })).toBe("btc");
    expect(inferMarketIconKey({ title: "Will Solana reach $300?" })).toBe("sol");
    expect(inferMarketIconKey({ title: "Will USDC stay at $1.00?" })).toBe("usdc");
    expect(
      inferMarketIconKey({
        title: "Will GOLD/USD (XAU/USD) reach or exceed $3,850 by December 31, 2026?",
      }),
    ).toBe("gold");
    expect(
      inferMarketIconKey({
        title: "Will USD/IDR reach or exceed Rp 18,650 by December 31, 2026?",
      }),
    ).toBe("usd-idr");
    expect(
      inferMarketIconKey({
        title: "Will NVIDIA (NVDA) trade at or above $135 by December 31, 2026?",
      }),
    ).toBe("nvda");
    expect(
      inferMarketIconKey({
        title: "Will Google / Alphabet (GOOGL) trade at or above $280 by December 31, 2026?",
      }),
    ).toBe("googl");
    expect(inferMarketIconKey({ category: "stocks" })).toBe("stocks");
    expect(inferMarketIconKey({ category: "commodities" })).toBe("gold");
    expect(inferMarketIconKey({ category: "forex" })).toBe("usd-idr");
    expect(inferMarketIconKey({ category: "sports" })).toBe("football");
    expect(inferMarketIconKey({ category: "esports" })).toBe("esports");
    expect(inferMarketIconKey({ category: "culture" })).toBe("culture");

    expect(formatMarketCategoryLabel("stocks")).toBe("Stocks");
    expect(formatMarketCategoryLabel("commodities")).toBe("Commodities");
    expect(formatMarketCategoryLabel("forex")).toBe("Forex");
  });

  test("formats share URLs and summaries with live odds and zero prohibited brand terms", () => {
    const marketId = "0x1111111111111111111111111111111111111111111111111111111111111111";
    const url = buildMarketShareUrl(marketId, "https://agenticmarket.fun");
    expect(url).toBe(`https://agenticmarket.fun/market/${marketId}`);

    const summary = buildMarketShareSummary({
      title: "Will Bitcoin be above $95,420 in 1 hour?",
      outcomes: ["UP", "DOWN"],
      spotPrices: ["640000000", "360000000"],
      url,
    });
    expect(summary).toContain("UP 64.0%");
    expect(summary).toContain("DOWN 36.0%");
    expect(summary).toContain(url);

    const xUrl = buildXShareUrl({
      title: "Will Bitcoin be above $95,420 in 1 hour?",
      outcomes: ["UP", "DOWN"],
      spotPrices: ["640000000", "360000000"],
      url,
    });
    expect(xUrl.startsWith("https://x.com/intent/tweet?")).toBe(true);
    expect(xUrl).toContain("Agentic+Market");

    const tgUrl = buildTelegramShareUrl({
      title: "Will Bitcoin be above $95,420 in 1 hour?",
      outcomes: ["UP", "DOWN"],
      spotPrices: ["640000000", "360000000"],
      url,
    });
    expect(tgUrl.startsWith("https://t.me/share/url?")).toBe(true);

    const combined = `${summary} ${xUrl} ${tgUrl}`.toLowerCase();
    expect(combined).not.toContain("binance");
    expect(combined).not.toContain("bnb");
    expect(combined).not.toContain("agentpredict");
  });
});
