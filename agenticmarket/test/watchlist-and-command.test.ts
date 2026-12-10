import { describe, expect, it } from "bun:test";
import { resolveNetworkMeta } from "../components/ui/NetworkBadge";
import { COMMAND_PAGES, detectSolanaAddressQuery, filterCommandItems } from "../lib/command-search";
import type { MarketSummary } from "../lib/types";
import {
  isWatchlisted,
  parseWatchlistJson,
  serializeWatchlist,
  toggleWatchlistId,
  WATCHLIST_STORAGE_KEY,
} from "../lib/watchlist";

const SAMPLE_MARKETS: MarketSummary[] = [
  {
    marketId: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    engine: "binary",
    marketType: "PRICE",
    category: "crypto",
    title: "Will Bitcoin finish above $95,000 in 1 hour?",
    outcomes: ["Up", "Down"],
    spotPrices: ["620000000000000000", "380000000000000000"],
    twapPrices: ["600000000000000000", "400000000000000000"],
    collateralUnits: "5000000000",
    volume24hUnits: "12500000000",
    cutoffTime: 1800000000,
    resolutionTime: 1800003600,
    status: "active",
    iconKey: "btc",
  },
  {
    marketId: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    engine: "binary",
    marketType: "TREND",
    category: "esports",
    title: "Will T1 win Game 1 against Gen.G?",
    outcomes: ["Yes", "No"],
    spotPrices: ["540000000000000000", "460000000000000000"],
    twapPrices: ["530000000000000000", "470000000000000000"],
    collateralUnits: "2000000000",
    volume24hUnits: "3500000000",
    cutoffTime: 1800007200,
    resolutionTime: 1800010800,
    status: "active",
    iconKey: "esports",
  },
];

describe("watchlist localStorage helpers", () => {
  it("uses the canonical versioned storage key", () => {
    expect(WATCHLIST_STORAGE_KEY).toBe("agenticmarket:watchlist:v1");
  });

  it("parses, normalizes, and deduplicates stored IDs safely", () => {
    expect(parseWatchlistJson(null)).toEqual([]);
    expect(parseWatchlistJson("{corrupt")).toEqual([]);
    expect(parseWatchlistJson('{"not":"an-array"}')).toEqual([]);
    expect(parseWatchlistJson('["0xABC", "0xabc", 123, "", "  0xDEF "]')).toEqual([
      "0xabc",
      "0xdef",
    ]);
  });

  it("toggles market IDs case-insensitively and serializes cleanly", () => {
    const first = toggleWatchlistId([], "0xAbC");
    expect(first.added).toBe(true);
    expect(first.nextIds).toEqual(["0xabc"]);
    expect(isWatchlisted(first.nextIds, "0xABC")).toBe(true);

    const second = toggleWatchlistId(first.nextIds, "0xABC");
    expect(second.added).toBe(false);
    expect(second.nextIds).toEqual([]);

    expect(serializeWatchlist(["0x111", "0x111", "0x222"])).toBe('["0x111","0x222"]');
  });
});

describe("command palette search helpers", () => {
  it("detects valid Solana Base58 addresses and ignores invalid strings", () => {
    const valid = "6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP";
    expect(detectSolanaAddressQuery(`  ${valid}  `)).toBe(valid);
    expect(detectSolanaAddressQuery("0x1234567890abcdef1234567890abcdef12345678")).toBeNull();
    expect(detectSolanaAddressQuery("bitcoin")).toBeNull();
  });

  it("matches markets by title, category, or ID and surfaces direct agent jumps", () => {
    const btcMatches = filterCommandItems("bitcoin", SAMPLE_MARKETS);
    expect(
      btcMatches.some((item) => item.kind === "market" && item.label.includes("Bitcoin")),
    ).toBe(true);

    const esportsMatches = filterCommandItems("esports", SAMPLE_MARKETS);
    expect(esportsMatches.some((item) => item.kind === "market" && item.label.includes("T1"))).toBe(
      true,
    );

    const addr = "29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU";
    const addrMatches = filterCommandItems(addr, SAMPLE_MARKETS);
    expect(addrMatches[0]?.kind).toBe("address");
    expect(addrMatches[0]?.href).toBe(`/agents/${addr}`);

    const evmAddr = "0x1234567890abcdef1234567890abcdef12345678";
    const evmMatches = filterCommandItems(evmAddr, SAMPLE_MARKETS);
    expect(evmMatches.some((item) => item.kind === "address")).toBe(false);

    const marketIdQuery = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const idMatches = filterCommandItems(marketIdQuery, SAMPLE_MARKETS);
    expect(
      idMatches.some((item) => item.kind === "market" && item.href === `/market/${marketIdQuery}`),
    ).toBe(true);
  });

  it("contains zero prohibited brand terms across static command pages", () => {
    const combined = COMMAND_PAGES.map((p) => `${p.label} ${p.subtitle} ${p.keywords ?? ""}`).join(
      " ",
    );
    expect(combined).not.toMatch(/binance(?!\s+ai\s+pro)|\bbnb\b|agentpredict|agentic predict/i);
  });
});

describe("network indicator badge resolver", () => {
  it("resolves Solana Localnet, Devnet, and Mainnet cleanly", () => {
    expect(resolveNetworkMeta("localnet").label).toBe("Solana Localnet");
    expect(resolveNetworkMeta("devnet").label).toBe("Solana Devnet");
    expect(resolveNetworkMeta("mainnet-beta").label).toBe("Solana Mainnet");
    expect(resolveNetworkMeta("31337").label).toBe("Solana Localnet");
    expect(resolveNetworkMeta("56").label).toBe("Solana Mainnet");
    expect(resolveNetworkMeta(undefined).label).toBe("Solana Devnet");
  });
});
