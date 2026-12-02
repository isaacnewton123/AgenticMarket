import { describe, expect, test } from "bun:test";
import { buildMarketAgentPrompt, buildRedeemBatchPrompt } from "../lib/prompt-templates";

const SAMPLE_MARKET = {
  marketId: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
  title: "BTC/USD 1H >= $95,000.00 at 12:00 UTC?",
  engine: "binary" as const,
  outcomes: ["UP", "DOWN"] as [string, string],
  marketKey: {
    marketType: 0,
    outcomeCount: 2,
    startTime: 1764652800,
    cutoffTime: 1764656100,
    estimatedEndTime: 1764656400,
    disputeWindow: 0,
    sourceTimeout: 86400,
    twapWindow: 1800,
    seed: "30000000",
    maxPosition: "45000000",
    initialProbBps: [5000, 5000, 0, 0, 0] as [number, number, number, number, number],
    startPrice: "9500000000000",
    rulesHash: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
  },
};

const PROHIBITED_TERMS = [
  ["Agent", "Predict"].join(""),
  ["Agentic", " Predict"].join(""),
  ["Bin", "ance"].join(""),
  ["B", "NB"].join(""),
];

describe("Agent Prompt Templates & Brand Compliance", () => {
  test("buy prompt uses natural language, /market/[id] URL, fresh-RPC endpoints, and zero prohibited terms", () => {
    const prompt = buildMarketAgentPrompt({
      apiBaseUrl: "https://api.agenticmarket.fun",
      market: SAMPLE_MARKET,
      mode: "buy",
      side: 0,
      amountUnits: "25000000",
      slippageBps: 100,
      address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    });

    expect(prompt).toContain('Buy $25.00 of "UP" on Agentic Market');
    expect(prompt).toContain(`https://agenticmarket.fun/market/${SAMPLE_MARKET.marketId}`);
    expect(prompt).toContain("/quote?action=buy&side=0&amount=25000000");
    expect(prompt).toContain("/api/v1/build-approve-tx?engine=binary&amount=25000000");
    expect(prompt).toContain("/build-tx?action=buy&side=0&amount=25000000&slippageBps=100");
    for (const term of PROHIBITED_TERMS) {
      expect(prompt).not.toContain(term);
    }
  });

  test("250 USDT buy prompt sets least-privilege approval amount equal to trade size", () => {
    const prompt = buildMarketAgentPrompt({
      apiBaseUrl: "https://api.agenticmarket.fun",
      market: SAMPLE_MARKET,
      mode: "buy",
      side: 0,
      amountUnits: "250000000",
      slippageBps: 100,
    });

    expect(prompt).toContain('Buy $250.00 of "UP" on Agentic Market');
    expect(prompt).toContain("unsigned approval tx for $250.00");
    expect(prompt).toContain("/api/v1/build-approve-tx?engine=binary&amount=250000000");
    expect(prompt).not.toContain("amount=100000000");
    expect(prompt).not.toContain("amount=max");
    for (const term of PROHIBITED_TERMS) {
      expect(prompt).not.toContain(term);
    }
  });

  test("sell prompt formats human-readable amount while keeping raw 6-decimal units only in API URLs", () => {
    const prompt = buildMarketAgentPrompt({
      apiBaseUrl: "https://api.agenticmarket.fun",
      market: SAMPLE_MARKET,
      mode: "sell",
      side: 1,
      amountUnits: "25000000",
      slippageBps: 100,
    });

    expect(prompt).toContain('Sell $25.00 of "DOWN" shares on Agentic Market:');
    expect(prompt).not.toContain("Sell 25000000");
    expect(prompt).toContain("/quote?action=sell&side=1&amount=25000000");
    expect(prompt).toContain("/api/v1/build-approve-tx?engine=binary&amount=25000000");
    expect(prompt).toContain("/build-tx?action=sell&side=1&amount=25000000&slippageBps=100");
    for (const term of PROHIBITED_TERMS) {
      expect(prompt).not.toContain(term);
    }
  });

  test("research and redeemBatch prompts contain exact endpoints and zero prohibited terms", () => {
    const research = buildMarketAgentPrompt({
      apiBaseUrl: "https://api.agenticmarket.fun",
      market: SAMPLE_MARKET,
      mode: "research",
    });
    expect(research).toContain(`https://agenticmarket.fun/market/${SAMPLE_MARKET.marketId}`);
    expect(research).toContain("positive edge after fees");

    const redeem = buildRedeemBatchPrompt({
      apiBaseUrl: "https://api.agenticmarket.fun",
      address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    });
    expect(redeem).toContain(
      "/api/v1/build-redeem-batch-tx?address=0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    );

    for (const term of PROHIBITED_TERMS) {
      expect(research).not.toContain(term);
      expect(redeem).not.toContain(term);
    }
  });
});
