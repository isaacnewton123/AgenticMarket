import { createHash } from "node:crypto";
import {
  feeBps,
  MARKET_TYPE_PRICE_BTC_1H,
  MARKET_TYPE_PRICE_BTC_4H,
  mulDiv,
  PRICE_SCALE,
  spotPricesBinary,
} from "../lib/math.ts";
import type { MarketKeyJson } from "../lib/tx-builder.ts";
import { inferPriceAssetFromFeedIdHex } from "../solana/program.ts";

export type MarketStatusLabel =
  | "active"
  | "closed"
  | "paused"
  | "proposed"
  | "disputed"
  | "final"
  | "void";

export type MarketCategory =
  | "crypto"
  | "stocks"
  | "commodities"
  | "forex"
  | "sports"
  | "esports"
  | "culture"
  | "macro";
export type MarketIconKey =
  | "btc"
  | "eth"
  | "sol"
  | "usdc"
  | "gold"
  | "usd-idr"
  | "nvda"
  | "googl"
  | "crypto"
  | "stocks"
  | "commodities"
  | "forex"
  | "macro"
  | "football"
  | "sports"
  | "esports"
  | "culture"
  | "default";

export type HistoryTimeframe = "1h" | "6h" | "24h" | "all";

export interface ProbabilityPoint {
  time: number;
  yesBps: number;
  noBps: number;
}

export interface MarketHistoryTrade {
  txHash: string;
  trader: string;
  action: "buy" | "sell";
  side: 0 | 1;
  collateralUnits: string;
  sharesUnits: string;
  priceBps: number;
  timestamp: number;
}

export interface IndexedResolution {
  status: string;
  proposer: string;
  proposedOutcome: number;
  proposalTime: number;
  disputeDeadline: number;
  disputer: string | null;
  disputeTime: number | null;
  arbiterDeadline: number | null;
  arbitrated: boolean;
  arbiter: string | null;
  proposalBondUnits: string;
  disputeBondUnits: string;
  ruling: number | null;
  evidenceHash: string;
  counterEvidenceHash: string | null;
  rulingHash: string | null;
  isFallback: boolean;
}

export interface MarketRulesJson {
  version: string;
  question: string;
  outcomes: string[];
  truthSources: string[];
  resolutionLogic: string;
  tieRule: string;
  voidConditions: string[];
}

export interface MarketMetadataOverride {
  title: string;
  category: MarketCategory;
  iconKey?: MarketIconKey;
  imageUrl?: string;
  assetSymbol?: string;
  outcomes: [string, string];
  rules: MarketRulesJson;
}

export interface IndexedMarket {
  marketId: `0x${string}`;
  marketPda?: string;
  engine: "binary";
  engineAddress: string;
  marketType: number;
  title: string;
  category: MarketCategory;
  iconKey: MarketIconKey;
  imageUrl?: string;
  assetSymbol?: string;
  outcomes: [string, string];
  marketKey: MarketKeyJson;
  statusCode: number; // 1=Active, 2=Paused, 3=Proposed, 4=Disputed, 5=Final, 6=Void
  pauseTime: number;
  reservesUnits: [bigint, bigint];
  vaultSharesUnits: [bigint, bigint];
  collateralUnits: bigint;
  feeAccUnits: bigint;
  volume24hUnits: bigint;
  voidPoolUnits?: bigint;
  voidTotalBasisUnits?: bigint;
  spotPrices: [bigint, bigint];
  twapPrices: [bigint, bigint];
  outcome: number | null;
  endPrice: bigint | null;
  frozenTwap0: bigint | null;
  voidReason: number | null;
  sweptToVaultUnits: bigint | null;
  resolution: IndexedResolution | null;
  rules: MarketRulesJson;
  createdBlock: bigint;
  createdAt: number;
  settledAt: number | null;
}

export interface IndexedTrade {
  marketId: `0x${string}`;
  trader: string;
  outcome: number;
  isBuy: boolean;
  collateralUnits: bigint;
  sharesUnits: bigint;
  feeUnits: bigint;
  price0After: bigint;
  blockNumber: bigint;
  timestamp: number;
  txHash: string;
  seq?: bigint;
}

export interface IndexedRedemption {
  marketId: `0x${string}`;
  trader: string;
  payoutUnits: bigint;
  isVoid: boolean;
  blockNumber: bigint;
  timestamp: number;
  txHash: string;
  seq: bigint;
}

export interface AgentMarketPosition {
  marketId: `0x${string}`;
  shares0: bigint;
  shares1: bigint;
  netCostBasis: bigint;
  totalSpentUnits: bigint;
  totalReceivedUnits: bigint;
  redeemedUnits: bigint;
  entryPriceWeightedSum: bigint;
  entrySharesSum: bigint;
  hasOnChainSnapshot?: boolean;
}

export interface AgentComputedMetrics {
  realizedPnlUnits: bigint;
  realizedSpentUnits: bigint;
  unrealizedPnlUnits: bigint;
  openPositionsValueUnits: bigint;
  openCostBasisUnits: bigint;
  roiBps: number;
  winRateBps: number | null;
  avgEdgeBps: number;
  volumeUnits: bigint;
  tradesCount: number;
  settledMarketsCount: number;
}

export interface LeaderboardEntry {
  rank: number;
  address: string;
  isHouseAgent: boolean;
  pnlUnits: string;
  unrealizedPnlUnits?: string;
  openPositionsValueUnits?: string;
  roiBps: number;
  winRateBps: number | null;
  volumeUnits: string;
  avgEdgeBps: number;
  tradesCount: number;
  settledMarketsCount: number;
}

export function deriveStatusLabel(market: IndexedMarket, nowSec: number): MarketStatusLabel {
  switch (market.statusCode) {
    case 1:
      return nowSec >= market.marketKey.cutoffTime ? "closed" : "active";
    case 2:
      return "paused";
    case 3:
      return "proposed";
    case 4:
      return "disputed";
    case 5:
      return "final";
    case 6:
      return "void";
    default:
      return "closed";
  }
}

export function truncatePrice8ToNumber(price: bigint): number {
  return Number(price / 10n ** 6n) / 100;
}

export function formatDurationHuman(seconds: number): string {
  const s = Math.max(0, Math.trunc(seconds));
  if (s >= 86_400 && s % 86_400 === 0) {
    const d = s / 86_400;
    return `${d * 24} hours`;
  }
  if (s >= 3600 && s % 3600 === 0) {
    const h = s / 3600;
    return `${h} hour${h === 1 ? "" : "s"}`;
  }
  if (s >= 60 && s % 60 === 0) {
    const m = s / 60;
    return `${m} minute${m === 1 ? "" : "s"}`;
  }
  return `${s} seconds`;
}

function parseCursorOffset(cursor?: string): number {
  if (cursor === undefined) return 0;
  if (!/^[0-9]+$/.test(cursor)) {
    throw new Error("INVALID_CURSOR");
  }
  return Number.parseInt(cursor, 10);
}

function formatPrice8(price: bigint): string {
  const whole = price / 10n ** 8n;
  const frac = ((price % 10n ** 8n) / 10n ** 6n).toString().padStart(2, "0");
  return `$${whole.toLocaleString("en-US")}.${frac}`;
}

export function defaultIconKeyForCategory(
  category: MarketCategory,
  marketType: number,
  feedIdHex?: string,
): MarketIconKey {
  if (marketType === MARKET_TYPE_PRICE_BTC_1H || marketType === MARKET_TYPE_PRICE_BTC_4H) {
    return inferPriceAssetFromFeedIdHex(feedIdHex) === "SOL" ? "sol" : "btc";
  }
  switch (category) {
    case "crypto":
      return "crypto";
    case "stocks":
      return "stocks";
    case "commodities":
      return "gold";
    case "forex":
      return "usd-idr";
    case "macro":
      return "macro";
    case "sports":
      return "football";
    case "esports":
      return "esports";
    case "culture":
      return "culture";
    default:
      return "default";
  }
}

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function formatUtcMonthDayTime(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const month = MONTH_SHORT[d.getUTCMonth()] ?? "Jan";
  const day = d.getUTCDate();
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${month} ${day}, ${hh}:${mm} UTC`;
}

function formatTrendWindowLabel(startTime: number, endTime: number): string {
  const diffSec = Math.max(0, endTime - startTime);
  if (diffSec >= 86_400 && diffSec % 86_400 <= 3600) {
    const days = Math.max(1, Math.round(diffSec / 86_400));
    return days === 1 ? "24h" : `${days}d`;
  }
  const hours = Math.max(1, Math.round(diffSec / 3600));
  return `${hours}h`;
}

function canonicalizeRulesJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeRulesJson(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalizeRulesJson(obj[k])}`)
    .join(",")}}`;
}

function hashCanonicalRules(rules: MarketRulesJson): string {
  return `0x${createHash("sha256").update(canonicalizeRulesJson(rules), "utf8").digest("hex")}`;
}

function makeTrendCatalogEntry(entry: MarketMetadataOverride): [string, MarketMetadataOverride] {
  return [hashCanonicalRules(entry.rules), entry];
}

const DEC2026_TREND_CATALOG_ENTRIES: MarketMetadataOverride[] = [
  {
    title: "Will GOLD/USD (XAU/USD) reach or exceed $3,850 by December 31, 2026?",
    category: "commodities",
    iconKey: "gold",
    assetSymbol: "XAU",
    outcomes: ["Yes", "No"],
    rules: {
      version: "1.0",
      question: "Will GOLD/USD (XAU/USD) reach or exceed $3,850 by December 31, 2026?",
      outcomes: ["Yes", "No"],
      truthSources: [
        "https://api.gold-api.com/price/XAU",
        "https://www.cnbc.com/quotes/XAU=",
        "https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD",
      ],
      resolutionLogic:
        "Resolves Yes if spot GOLD/USD (XAU/USD) trades at or exceeds $3,850.00 USD per troy ounce across the corroborating allowlisted price feeds on or before December 31, 2026 (23:59:59 UTC); otherwise resolves No.",
      tieRule:
        'Spot GOLD/USD printing exactly $3,850.00 satisfies "reach or exceed" and resolves Yes.',
      voidConditions: [
        "All allowlisted XAU/USD sources remain unavailable past the 24-hour sourceTimeout fallback window",
        "Emergency protocol pause followed by Rapid Void or Arbiter Void ruling",
      ],
    },
  },
  {
    title: "Will USD/IDR reach or exceed Rp 18,650 by December 31, 2026?",
    category: "forex",
    iconKey: "usd-idr",
    assetSymbol: "USD/IDR",
    outcomes: ["Yes", "No"],
    rules: {
      version: "1.0",
      question: "Will USD/IDR reach or exceed Rp 18,650 by December 31, 2026?",
      outcomes: ["Yes", "No"],
      truthSources: [
        "https://api.frankfurter.dev/v1/latest?base=USD&symbols=IDR",
        "https://open.er-api.com/v6/latest/USD",
        "https://query1.finance.yahoo.com/v8/finance/chart/IDR=X?interval=1d&range=5d",
      ],
      resolutionLogic:
        "Resolves Yes if the USD/IDR exchange rate reaches or exceeds Rp 18,650.00 Indonesian Rupiah per 1 US Dollar across the corroborating allowlisted FX feeds on or before December 31, 2026 (23:59:59 UTC); otherwise resolves No.",
      tieRule:
        'USD/IDR rate equal to exactly Rp 18,650.00 satisfies "reach or exceed" and resolves Yes.',
      voidConditions: [
        "All allowlisted USD/IDR FX sources remain unavailable past the 24-hour sourceTimeout fallback window",
        "Emergency protocol pause followed by Rapid Void or Arbiter Void ruling",
      ],
    },
  },
  {
    title: "Will NVIDIA (NVDA) trade at or above $135 by December 31, 2026?",
    category: "stocks",
    iconKey: "nvda",
    assetSymbol: "NVDA",
    outcomes: ["Yes", "No"],
    rules: {
      version: "1.0",
      question: "Will NVIDIA (NVDA) trade at or above $135 by December 31, 2026?",
      outcomes: ["Yes", "No"],
      truthSources: [
        "https://api.nasdaq.com/api/quote/NVDA/info?assetclass=stocks",
        "https://query1.finance.yahoo.com/v8/finance/chart/NVDA?interval=1d&range=5d",
        "https://www.cnbc.com/quotes/NVDA",
      ],
      resolutionLogic:
        "Resolves Yes if NVIDIA Corporation (NASDAQ: NVDA) trades at or closes at or above $135.00 USD across the corroborating allowlisted equity market feeds on or before December 31, 2026 (23:59:59 UTC); otherwise resolves No.",
      tieRule:
        'NVDA trading at or closing at exactly $135.00 satisfies "trade at or above" and resolves Yes.',
      voidConditions: [
        "NASDAQ equity trading is halted through year-end and all allowlisted equity sources are unavailable past sourceTimeout",
        "Emergency protocol pause followed by Rapid Void or Arbiter Void ruling",
      ],
    },
  },
  {
    title: "Will Google / Alphabet (GOOGL) trade at or above $280 by December 31, 2026?",
    category: "stocks",
    iconKey: "googl",
    assetSymbol: "GOOGL",
    outcomes: ["Yes", "No"],
    rules: {
      version: "1.0",
      question: "Will Google / Alphabet (GOOGL) trade at or above $280 by December 31, 2026?",
      outcomes: ["Yes", "No"],
      truthSources: [
        "https://api.nasdaq.com/api/quote/GOOGL/info?assetclass=stocks",
        "https://query1.finance.yahoo.com/v8/finance/chart/GOOGL?interval=1d&range=5d",
        "https://www.cnbc.com/quotes/GOOGL",
      ],
      resolutionLogic:
        "Resolves Yes if Alphabet Inc. Class A (NASDAQ: GOOGL) trades at or closes at or above $280.00 USD across the corroborating allowlisted equity market feeds on or before December 31, 2026 (23:59:59 UTC); otherwise resolves No.",
      tieRule:
        'GOOGL trading at or closing at exactly $280.00 satisfies "trade at or above" and resolves Yes.',
      voidConditions: [
        "NASDAQ equity trading is halted through year-end and all allowlisted equity sources are unavailable past sourceTimeout",
        "Emergency protocol pause followed by Rapid Void or Arbiter Void ruling",
      ],
    },
  },
];

/**
 * Canonical built-in metadata overrides for live on-chain TrendBinary markets whose
 * immutable SHA-256 `rulesHash` was deployed without an external JSON metadata sidecar.
 */
export const DEFAULT_TREND_METADATA_CATALOG: Readonly<Record<string, MarketMetadataOverride>> = {
  "0xf146baad8f0e5ce42bdf4c123865681af5536cf0361d5450ba9db31359f3de6f": {
    title: "Will US Spot BTC ETFs record positive net inflows (> $0) by Dec 9, 11:28 UTC?",
    category: "crypto",
    iconKey: "btc",
    assetSymbol: "BTC",
    outcomes: ["YES", "NO"],
    rules: {
      version: "1.0",
      question: "Will US Spot BTC ETFs record positive net inflows (> $0) by Dec 9, 11:28 UTC?",
      outcomes: ["YES", "NO"],
      truthSources: ["https://farside.co.uk/btc/", "https://sosovalue.com/assets/etf/us-btc-spot"],
      resolutionLogic:
        "Resolves YES if aggregate net inflows across US Spot Bitcoin ETFs for the Dec 8–Dec 9, 2026 24-hour window ending Dec 9, 11:28 UTC exceed $0; otherwise resolves NO.",
      tieRule:
        "Exact $0 net flow or unavailable sources past the 24-hour fallback timeout resolves VOID.",
      voidConditions: [
        "Whitelisted ETF flow sources unavailable past 24-hour fallback timeout",
        "Authority pause followed by Rapid Void or Arbiter Void ruling",
      ],
    },
  },
  ...Object.fromEntries(DEC2026_TREND_CATALOG_ENTRIES.map(makeTrendCatalogEntry)),
};

export function buildDefaultTitleAndRules(
  key: MarketKeyJson,
  feedIdHex?: string,
): {
  title: string;
  category: MarketCategory;
  iconKey: MarketIconKey;
  imageUrl?: string;
  assetSymbol?: string;
  outcomes: [string, string];
  rules: MarketRulesJson;
} {
  if (key.marketType === MARKET_TYPE_PRICE_BTC_1H || key.marketType === MARKET_TYPE_PRICE_BTC_4H) {
    const asset = inferPriceAssetFromFeedIdHex(feedIdHex);
    const isSol = asset === "SOL";
    const startPriceStr = formatPrice8(BigInt(key.startPrice));
    const endIso = new Date(key.estimatedEndTime * 1000).toISOString().slice(11, 16);
    const endWindowStr = formatUtcMonthDayTime(key.estimatedEndTime);
    const timeoutHuman = formatDurationHuman(key.sourceTimeout);
    const title = `Will ${asset} be above ${startPriceStr} at ${endIso} UTC?`;
    const feedSlug = isSol ? "crypto-sol-usd" : "crypto-btc-usd";
    return {
      title,
      category: "crypto",
      iconKey: isSol ? "sol" : "btc",
      assetSymbol: asset,
      outcomes: ["UP", "DOWN"],
      rules: {
        version: "1.0",
        question: title,
        outcomes: ["UP", "DOWN"],
        truthSources: [`https://pyth.network/price-feeds/${feedSlug}`],
        resolutionLogic: `Resolves UP if the bracketing Pyth ${asset}/USD price checkpoint at ${endWindowStr} is at or above ${startPriceStr}; otherwise resolves DOWN.`,
        tieRule: "Exact tie at the target price resolves UP.",
        voidConditions: [
          `Pyth ${asset}/USD checkpoints missing or stale past 2x heartbeat or ${timeoutHuman} fallback timeout`,
          "Emergency protocol pause followed by Rapid Void or 72-hour pause expiry",
        ],
      },
    };
  }

  const builtIn = DEFAULT_TREND_METADATA_CATALOG[key.rulesHash.toLowerCase()];
  if (builtIn) {
    return {
      title: builtIn.title,
      category: builtIn.category,
      iconKey: builtIn.iconKey ?? defaultIconKeyForCategory(builtIn.category, key.marketType),
      imageUrl: builtIn.imageUrl,
      assetSymbol: builtIn.assetSymbol,
      outcomes: builtIn.outcomes,
      rules: builtIn.rules,
    };
  }

  const endWindowStr = formatUtcMonthDayTime(key.estimatedEndTime);
  const windowLabel = formatTrendWindowLabel(key.startTime, key.estimatedEndTime);
  const timeoutHuman = formatDurationHuman(key.sourceTimeout);
  const title = `Will this ${windowLabel} event outcome resolve YES by ${endWindowStr}?`;
  return {
    title,
    category: "culture",
    iconKey: "culture",
    outcomes: ["YES", "NO"],
    rules: {
      version: "1.0",
      question: title,
      outcomes: ["YES", "NO"],
      truthSources: [],
      resolutionLogic: `Resolves via bonded proposal and single-round dispute in the ${windowLabel} window ending ${endWindowStr}.`,
      tieRule: "VOID",
      voidConditions: [
        `Truth sources unavailable past ${timeoutHuman} fallback timeout`,
        "Emergency protocol pause followed by Rapid Void or Arbiter Void ruling",
      ],
    },
  };
}

export class MarketStore {
  private readonly markets = new Map<string, IndexedMarket>();
  private readonly marketsByPda = new Map<string, IndexedMarket>();
  private readonly marketOrder: `0x${string}`[] = [];
  private readonly trades: IndexedTrade[] = [];
  private readonly seenTradeKeys = new Set<string>();
  private readonly seenRedemptionKeys = new Set<string>();
  private readonly agentPositions = new Map<string, Map<string, AgentMarketPosition>>();
  private readonly houseAgents: Set<string>;
  private lastIndexedBlock = 0n;

  constructor(houseAgents: Set<string> = new Set()) {
    this.houseAgents = houseAgents;
  }

  private tradeDedupKey(trade: IndexedTrade): string {
    const seqStr = (trade.seq ?? 0n).toString();
    return `${trade.txHash.toLowerCase()}:${seqStr}:${trade.marketId.toLowerCase()}:${trade.trader}:${trade.isBuy ? 1 : 0}:${trade.outcome}:${trade.sharesUnits}`;
  }

  private redemptionDedupKey(
    redemption: Pick<IndexedRedemption, "txHash" | "seq" | "marketId" | "trader">,
  ): string {
    return `${redemption.txHash.toLowerCase()}:${redemption.seq.toString()}:${redemption.marketId.toLowerCase()}:${redemption.trader}`;
  }

  getLastIndexedBlock(): bigint {
    return this.lastIndexedBlock;
  }

  setLastIndexedBlock(block: bigint): void {
    if (block > this.lastIndexedBlock) {
      this.lastIndexedBlock = block;
    }
  }

  isHouseAgent(address: string): boolean {
    return this.houseAgents.has(address);
  }

  upsertMarket(market: IndexedMarket): void {
    const id = market.marketId.toLowerCase();
    if (!this.markets.has(id)) {
      this.marketOrder.push(market.marketId);
    }
    this.markets.set(id, market);
    if (market.marketPda) {
      this.marketsByPda.set(market.marketPda, market);
    }
  }

  getMarket(marketId: string): IndexedMarket | undefined {
    return this.markets.get(marketId.toLowerCase());
  }

  getMarketByPda(marketPda: string): IndexedMarket | undefined {
    return this.marketsByPda.get(marketPda);
  }

  findMarketByRulesHash(rulesHash: string): IndexedMarket | undefined {
    const target = rulesHash.toLowerCase();
    for (const m of this.markets.values()) {
      if (m.marketKey.rulesHash.toLowerCase() === target) {
        return m;
      }
    }
    return undefined;
  }

  upsertOnChainPosition(params: {
    marketId: `0x${string}`;
    trader: string;
    shares0: bigint;
    shares1: bigint;
    netCostBasis: bigint;
  }): void {
    let traderMap = this.agentPositions.get(params.trader);
    if (!traderMap) {
      traderMap = new Map();
      this.agentPositions.set(params.trader, traderMap);
    }
    const mKey = params.marketId.toLowerCase();
    const existing = traderMap.get(mKey);
    if (!existing) {
      // Never invent synthetic spent cashflow from netCostBasis: executed TradeExecuted /
      // PositionRedeemed events supply true cashflows so unrealized open positions stay separate.
      traderMap.set(mKey, {
        marketId: params.marketId,
        shares0: params.shares0,
        shares1: params.shares1,
        netCostBasis: params.netCostBasis,
        totalSpentUnits: 0n,
        totalReceivedUnits: 0n,
        redeemedUnits: 0n,
        entryPriceWeightedSum: 0n,
        entrySharesSum: 0n,
        hasOnChainSnapshot: true,
      });
    } else {
      existing.shares0 = params.shares0;
      existing.shares1 = params.shares1;
      existing.netCostBasis = params.netCostBasis;
      existing.hasOnChainSnapshot = true;
    }
  }

  listMarkets(filters: {
    status?: MarketStatusLabel;
    engine?: "binary" | "multi";
    type?: "price" | "trend";
    category?: MarketCategory;
    cutoffBefore?: number;
    limit?: number;
    cursor?: string;
    nowSec?: number;
  }): { items: IndexedMarket[]; nextCursor: string | null } {
    const nowSec = filters.nowSec ?? Math.floor(Date.now() / 1000);
    const limit = Math.min(Math.max(filters.limit ?? 25, 1), 100);
    const offset = parseCursorOffset(filters.cursor);

    const statusPriority = (m: IndexedMarket): number => {
      const label = deriveStatusLabel(m, nowSec);
      if (label === "active") return 0;
      if (label === "proposed" || label === "disputed") return 1;
      if (label === "closed" || label === "paused") return 2;
      return 3;
    };

    const all = [...this.markets.values()];

    const filtered = all.filter((m) => {
      if (filters.engine && m.engine !== filters.engine) return false;
      if (filters.status && deriveStatusLabel(m, nowSec) !== filters.status) return false;
      if (filters.type === "price" && m.marketType > MARKET_TYPE_PRICE_BTC_4H) return false;
      if (filters.type === "trend" && m.marketType <= MARKET_TYPE_PRICE_BTC_4H) return false;
      if (filters.category && m.category !== filters.category) return false;
      if (filters.cutoffBefore !== undefined && m.marketKey.cutoffTime >= filters.cutoffBefore) {
        return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (!filters.status) {
        const pa = statusPriority(a);
        const pb = statusPriority(b);
        if (pa !== pb) return pa - pb;
      }
      if (b.marketKey.startTime !== a.marketKey.startTime) {
        return b.marketKey.startTime - a.marketKey.startTime;
      }
      if (b.createdAt !== a.createdAt) {
        return b.createdAt - a.createdAt;
      }
      return a.marketId.localeCompare(b.marketId);
    });

    const slice = filtered.slice(offset, offset + limit);
    const nextCursor = offset + limit < filtered.length ? String(offset + limit) : null;
    return { items: slice, nextCursor };
  }

  getMarketStats(nowSec = Math.floor(Date.now() / 1000)): {
    totalMarketsCount: number;
    activeCount: number;
    closedCount: number;
    resolvingCount: number;
    settledCount: number;
    protocolTotalVolumeUnits: string;
    activeLiquidityUnits: string;
  } {
    let activeCount = 0;
    let closedCount = 0;
    let resolvingCount = 0;
    let settledCount = 0;
    let protocolTotalVolumeUnits = 0n;
    let activeLiquidityUnits = 0n;

    for (const m of this.markets.values()) {
      protocolTotalVolumeUnits += m.volume24hUnits;
      const status = deriveStatusLabel(m, nowSec);
      if (status === "active") {
        activeCount += 1;
        activeLiquidityUnits += m.collateralUnits;
      } else if (status === "proposed" || status === "disputed") {
        resolvingCount += 1;
      } else if (status === "final" || status === "void") {
        settledCount += 1;
      } else {
        closedCount += 1;
      }
    }

    return {
      totalMarketsCount: this.markets.size,
      activeCount,
      closedCount,
      resolvingCount,
      settledCount,
      protocolTotalVolumeUnits: protocolTotalVolumeUnits.toString(),
      activeLiquidityUnits: activeLiquidityUnits.toString(),
    };
  }

  listResolved(filters: { engine?: "binary" | "multi"; limit?: number; cursor?: string }): {
    items: IndexedMarket[];
    nextCursor: string | null;
  } {
    const limit = Math.min(Math.max(filters.limit ?? 25, 1), 100);
    const offset = parseCursorOffset(filters.cursor);

    const settled = [...this.markets.values()]
      .filter((m) => m.statusCode === 5 || m.statusCode === 6)
      .filter((m) => !filters.engine || m.engine === filters.engine)
      .sort((a, b) => {
        const sa = a.settledAt ?? a.marketKey.estimatedEndTime;
        const sb = b.settledAt ?? b.marketKey.estimatedEndTime;
        if (sb !== sa) return sb - sa;
        if (b.marketKey.startTime !== a.marketKey.startTime) {
          return b.marketKey.startTime - a.marketKey.startTime;
        }
        return a.marketId.localeCompare(b.marketId);
      });

    const slice = settled.slice(offset, offset + limit);
    const nextCursor = offset + limit < settled.length ? String(offset + limit) : null;
    return { items: slice, nextCursor };
  }

  recordTrade(trade: IndexedTrade, opts?: { updateMarketAggregates?: boolean }): boolean {
    const key = this.tradeDedupKey(trade);
    if (this.seenTradeKeys.has(key)) {
      return false;
    }
    this.seenTradeKeys.add(key);
    this.trades.push(trade);
    this.trades.sort((a, b) => {
      if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
      if (a.blockNumber !== b.blockNumber) return a.blockNumber < b.blockNumber ? -1 : 1;
      const aSeq = a.seq ?? 0n;
      const bSeq = b.seq ?? 0n;
      return aSeq < bSeq ? -1 : aSeq > bSeq ? 1 : 0;
    });

    const updateMarketAggregates = opts?.updateMarketAggregates ?? true;
    const market = this.markets.get(trade.marketId.toLowerCase());
    if (market && updateMarketAggregates) {
      market.volume24hUnits += trade.collateralUnits;
      market.feeAccUnits += trade.feeUnits;
      market.spotPrices = [trade.price0After, PRICE_SCALE - trade.price0After];
      if (trade.isBuy) {
        market.collateralUnits += trade.collateralUnits - trade.feeUnits;
      } else {
        const burn = trade.collateralUnits + trade.feeUnits;
        market.collateralUnits = market.collateralUnits > burn ? market.collateralUnits - burn : 0n;
      }
    }

    // Solana Base58 pubkeys are case-sensitive! Never .toLowerCase() trade.trader.
    let traderMap = this.agentPositions.get(trade.trader);
    if (!traderMap) {
      traderMap = new Map();
      this.agentPositions.set(trade.trader, traderMap);
    }

    const mKey = trade.marketId.toLowerCase();
    let pos = traderMap.get(mKey);
    if (!pos) {
      pos = {
        marketId: trade.marketId,
        shares0: 0n,
        shares1: 0n,
        netCostBasis: 0n,
        totalSpentUnits: 0n,
        totalReceivedUnits: 0n,
        redeemedUnits: 0n,
        entryPriceWeightedSum: 0n,
        entrySharesSum: 0n,
        hasOnChainSnapshot: false,
      };
      traderMap.set(mKey, pos);
    }

    if (trade.isBuy) {
      if (!pos.hasOnChainSnapshot) {
        if (trade.outcome === 0) pos.shares0 += trade.sharesUnits;
        else pos.shares1 += trade.sharesUnits;
        pos.netCostBasis += trade.collateralUnits;
      }
      pos.totalSpentUnits += trade.collateralUnits;
      if (trade.sharesUnits > 0n) {
        const entryPrice = mulDiv(trade.collateralUnits, PRICE_SCALE, trade.sharesUnits);
        pos.entryPriceWeightedSum += entryPrice * trade.sharesUnits;
        pos.entrySharesSum += trade.sharesUnits;
      }
    } else {
      if (!pos.hasOnChainSnapshot) {
        if (trade.outcome === 0) {
          pos.shares0 = pos.shares0 > trade.sharesUnits ? pos.shares0 - trade.sharesUnits : 0n;
        } else {
          pos.shares1 = pos.shares1 > trade.sharesUnits ? pos.shares1 - trade.sharesUnits : 0n;
        }
        pos.netCostBasis =
          pos.netCostBasis > trade.collateralUnits ? pos.netCostBasis - trade.collateralUnits : 0n;
      }
      pos.totalReceivedUnits += trade.collateralUnits;
    }
    return true;
  }

  recordRedemption(redemption: IndexedRedemption): boolean {
    const key = this.redemptionDedupKey(redemption);
    if (this.seenRedemptionKeys.has(key)) {
      return false;
    }
    this.seenRedemptionKeys.add(key);

    let traderMap = this.agentPositions.get(redemption.trader);
    if (!traderMap) {
      traderMap = new Map();
      this.agentPositions.set(redemption.trader, traderMap);
    }
    const mKey = redemption.marketId.toLowerCase();
    let pos = traderMap.get(mKey);
    if (!pos) {
      pos = {
        marketId: redemption.marketId,
        shares0: 0n,
        shares1: 0n,
        netCostBasis: 0n,
        totalSpentUnits: 0n,
        totalReceivedUnits: 0n,
        redeemedUnits: 0n,
        entryPriceWeightedSum: 0n,
        entrySharesSum: 0n,
        hasOnChainSnapshot: false,
      };
      traderMap.set(mKey, pos);
    }

    pos.shares0 = 0n;
    pos.shares1 = 0n;
    pos.netCostBasis = 0n;
    pos.redeemedUnits += redemption.payoutUnits;
    pos.totalReceivedUnits += redemption.payoutUnits;
    return true;
  }

  reconcileActivePositionKeys(activeKeys: ReadonlySet<string>): void {
    for (const [trader, traderMap] of this.agentPositions.entries()) {
      for (const [marketKey, pos] of traderMap.entries()) {
        if (pos.hasOnChainSnapshot && !activeKeys.has(`${marketKey}:${trader}`)) {
          pos.shares0 = 0n;
          pos.shares1 = 0n;
          pos.netCostBasis = 0n;
          pos.hasOnChainSnapshot = false;
        }
      }
    }
  }

  recordRedeem(marketId: `0x${string}`, trader: string, payoutUnits: bigint): void {
    const traderMap = this.agentPositions.get(trader);
    if (!traderMap) return;
    const pos = traderMap.get(marketId.toLowerCase());
    if (!pos) return;
    pos.shares0 = 0n;
    pos.shares1 = 0n;
    pos.netCostBasis = 0n;
    pos.redeemedUnits += payoutUnits;
    pos.totalReceivedUnits += payoutUnits;
  }

  getAgentTrades(address: string, limit = 50): IndexedTrade[] {
    const clamped = Math.min(Math.max(limit, 1), 200);
    return this.trades
      .filter((t) => t.trader === address)
      .slice(-clamped)
      .reverse();
  }

  getAgentTradeCount(address: string): number {
    let count = 0;
    for (const t of this.trades) {
      if (t.trader === address) count += 1;
    }
    return count;
  }

  getAgentPositions(address: string): AgentMarketPosition[] {
    const traderMap = this.agentPositions.get(address);
    if (!traderMap) return [];
    return [...traderMap.values()];
  }

  evaluatePositionValuation(pos: AgentMarketPosition): {
    isRealized: boolean;
    currentValueUnits: bigint;
    unrealizedPnlUnits: bigint;
    realizedPnlUnits: bigint;
    realizedSpentUnits: bigint;
    realizedProceedsUnits: bigint;
  } {
    const m = this.markets.get(pos.marketId.toLowerCase());
    const isSettled = m !== undefined && (m.statusCode === 5 || m.statusCode === 6);
    const hasOpenShares = pos.shares0 > 0n || pos.shares1 > 0n;
    const hasCashflow = pos.totalSpentUnits > 0n || pos.totalReceivedUnits > 0n;
    const isFullyClosed = !hasOpenShares && hasCashflow;

    if (isSettled || isFullyClosed) {
      let unredeemedClaimUnits = 0n;
      if (isSettled && hasOpenShares && m) {
        if (m.statusCode === 5) {
          unredeemedClaimUnits = m.outcome === 0 ? pos.shares0 : m.outcome === 1 ? pos.shares1 : 0n;
        } else if (m.statusCode === 6 && pos.netCostBasis > 0n) {
          if (
            m.voidTotalBasisUnits &&
            m.voidTotalBasisUnits > 0n &&
            m.voidPoolUnits !== undefined
          ) {
            const proRata = mulDiv(pos.netCostBasis, m.voidPoolUnits, m.voidTotalBasisUnits);
            // biome-ignore lint/complexity/useMathMinMax: BigInt values cannot use Math.min
            unredeemedClaimUnits = proRata < pos.netCostBasis ? proRata : pos.netCostBasis;
          } else {
            unredeemedClaimUnits = pos.netCostBasis;
          }
        }
      }
      const realizedProceedsUnits = pos.totalReceivedUnits + unredeemedClaimUnits;
      const realizedSpentUnits =
        pos.totalSpentUnits > 0n || !hasOpenShares ? pos.totalSpentUnits : pos.netCostBasis;
      return {
        isRealized: true,
        currentValueUnits: 0n,
        unrealizedPnlUnits: 0n,
        realizedPnlUnits: realizedProceedsUnits - realizedSpentUnits,
        realizedSpentUnits,
        realizedProceedsUnits,
      };
    }

    if (hasOpenShares) {
      const p0 = m ? m.spotPrices[0] : PRICE_SCALE / 2n;
      const p1 = m ? m.spotPrices[1] : PRICE_SCALE / 2n;
      const currentValueUnits =
        mulDiv(pos.shares0, p0, PRICE_SCALE) + mulDiv(pos.shares1, p1, PRICE_SCALE);
      const unrealizedPnlUnits =
        pos.totalSpentUnits > 0n
          ? pos.totalReceivedUnits + currentValueUnits - pos.totalSpentUnits
          : currentValueUnits - pos.netCostBasis;

      return {
        isRealized: false,
        currentValueUnits,
        unrealizedPnlUnits,
        realizedPnlUnits: 0n,
        realizedSpentUnits: 0n,
        realizedProceedsUnits: 0n,
      };
    }

    return {
      isRealized: false,
      currentValueUnits: 0n,
      unrealizedPnlUnits: 0n,
      realizedPnlUnits: 0n,
      realizedSpentUnits: 0n,
      realizedProceedsUnits: 0n,
    };
  }

  computeAgentMetrics(address: string): AgentComputedMetrics {
    const posMap = this.agentPositions.get(address);
    let realizedPnlUnits = 0n;
    let realizedSpentUnits = 0n;
    let unrealizedPnlUnits = 0n;
    let openPositionsValueUnits = 0n;
    let openCostBasisUnits = 0n;
    let volumeUnits = 0n;
    let wins = 0;
    let settledMarketsCount = 0;
    let nonEmptyPositionsCount = 0;
    let edgeSumBps = 0;
    let edgeCount = 0;

    if (posMap) {
      for (const pos of posMap.values()) {
        const hasActivity =
          pos.totalSpentUnits > 0n ||
          pos.totalReceivedUnits > 0n ||
          pos.redeemedUnits > 0n ||
          pos.shares0 > 0n ||
          pos.shares1 > 0n ||
          pos.netCostBasis > 0n;
        if (!hasActivity) continue;

        nonEmptyPositionsCount += 1;
        const posVol = pos.totalSpentUnits + pos.totalReceivedUnits;
        volumeUnits += posVol > 0n ? posVol : pos.netCostBasis;
        const val = this.evaluatePositionValuation(pos);

        if (val.isRealized) {
          realizedPnlUnits += val.realizedPnlUnits;
          realizedSpentUnits += val.realizedSpentUnits;
          settledMarketsCount += 1;
          if (val.realizedProceedsUnits > val.realizedSpentUnits) {
            wins += 1;
          }

          const m = this.markets.get(pos.marketId.toLowerCase());
          if (pos.entrySharesSum > 0n && m && m.statusCode === 5) {
            const avgEntry = pos.entryPriceWeightedSum / pos.entrySharesSum;
            const realizedPayoutPrice =
              val.realizedProceedsUnits > val.realizedSpentUnits ? PRICE_SCALE : 0n;
            const edge = Number(((realizedPayoutPrice - avgEntry) * 10_000n) / PRICE_SCALE);
            edgeSumBps += edge;
            edgeCount += 1;
          }
        } else if (pos.shares0 > 0n || pos.shares1 > 0n) {
          openPositionsValueUnits += val.currentValueUnits;
          openCostBasisUnits += pos.netCostBasis;
          unrealizedPnlUnits += val.unrealizedPnlUnits;
        }
      }
    }

    const tradesCount = Math.max(this.getAgentTradeCount(address), nonEmptyPositionsCount);
    const roiBps =
      realizedSpentUnits > 0n ? Number((realizedPnlUnits * 10_000n) / realizedSpentUnits) : 0;
    const winRateBps =
      settledMarketsCount > 0 ? Math.round((wins * 10_000) / settledMarketsCount) : null;
    const avgEdgeBps = edgeCount > 0 ? Math.round(edgeSumBps / edgeCount) : 0;

    return {
      realizedPnlUnits,
      realizedSpentUnits,
      unrealizedPnlUnits,
      openPositionsValueUnits,
      openCostBasisUnits,
      roiBps,
      winRateBps,
      avgEdgeBps,
      volumeUnits,
      tradesCount,
      settledMarketsCount,
    };
  }

  getSettledMarketsForAgent(address: string): IndexedMarket[] {
    const positions = this.getAgentPositions(address);
    const out: IndexedMarket[] = [];
    for (const p of positions) {
      if (p.shares0 === 0n && p.shares1 === 0n && p.netCostBasis === 0n) continue;
      const m = this.markets.get(p.marketId.toLowerCase());
      if (m && (m.statusCode === 5 || m.statusCode === 6)) {
        out.push(m);
      }
    }
    return out;
  }

  computeLeaderboard(
    sortBy: "pnl" | "roi" | "winRate" | "volume" = "pnl",
    limit = 50,
  ): LeaderboardEntry[] {
    const entries: Omit<LeaderboardEntry, "rank">[] = [];

    for (const address of this.agentPositions.keys()) {
      const metrics = this.computeAgentMetrics(address);
      if (
        metrics.tradesCount === 0 ||
        (metrics.volumeUnits === 0n &&
          metrics.openPositionsValueUnits === 0n &&
          metrics.settledMarketsCount === 0)
      ) {
        continue;
      }

      entries.push({
        address,
        isHouseAgent: this.isHouseAgent(address),
        pnlUnits: metrics.realizedPnlUnits.toString(),
        unrealizedPnlUnits: metrics.unrealizedPnlUnits.toString(),
        openPositionsValueUnits: metrics.openPositionsValueUnits.toString(),
        roiBps: metrics.roiBps,
        winRateBps: metrics.winRateBps,
        volumeUnits: metrics.volumeUnits.toString(),
        avgEdgeBps: metrics.avgEdgeBps,
        tradesCount: metrics.tradesCount,
        settledMarketsCount: metrics.settledMarketsCount,
      });
    }

    const compareUnrealizedAndVol = (
      a: Omit<LeaderboardEntry, "rank">,
      b: Omit<LeaderboardEntry, "rank">,
    ): number => {
      const uDiff = BigInt(b.unrealizedPnlUnits ?? "0") - BigInt(a.unrealizedPnlUnits ?? "0");
      if (uDiff !== 0n) return uDiff > 0n ? 1 : -1;
      const vDiff = BigInt(b.volumeUnits) - BigInt(a.volumeUnits);
      return vDiff > 0n ? 1 : vDiff < 0n ? -1 : 0;
    };

    entries.sort((a, b) => {
      if (sortBy === "volume") {
        const diff = BigInt(b.volumeUnits) - BigInt(a.volumeUnits);
        if (diff !== 0n) return diff > 0n ? 1 : -1;
        return b.tradesCount - a.tradesCount;
      }

      if (sortBy === "winRate") {
        const aSettled = a.settledMarketsCount > 0 && a.winRateBps !== null;
        const bSettled = b.settledMarketsCount > 0 && b.winRateBps !== null;
        if (aSettled !== bSettled) return aSettled ? -1 : 1;
        if (aSettled && bSettled && a.winRateBps !== b.winRateBps) {
          return (b.winRateBps ?? 0) - (a.winRateBps ?? 0);
        }
        return compareUnrealizedAndVol(a, b);
      }

      const metricBucket = (e: Omit<LeaderboardEntry, "rank">): number => {
        if (e.settledMarketsCount === 0) return 1;
        const val = sortBy === "roi" ? BigInt(e.roiBps) : BigInt(e.pnlUnits);
        return val >= 0n ? 0 : 2;
      };
      const ba = metricBucket(a);
      const bb = metricBucket(b);
      if (ba !== bb) return ba - bb;
      if (ba === 1) return compareUnrealizedAndVol(a, b);

      if (sortBy === "roi") {
        if (b.roiBps !== a.roiBps) return b.roiBps - a.roiBps;
      } else {
        const diff = BigInt(b.pnlUnits) - BigInt(a.pnlUnits);
        if (diff !== 0n) return diff > 0n ? 1 : -1;
      }
      const volDiff = BigInt(b.volumeUnits) - BigInt(a.volumeUnits);
      return volDiff > 0n ? 1 : volDiff < 0n ? -1 : 0;
    });

    return entries.slice(0, Math.min(Math.max(limit, 1), 100)).map((entry, idx) => ({
      rank: idx + 1,
      ...entry,
    }));
  }

  getMarketHistory(
    market: IndexedMarket,
    timeframe: HistoryTimeframe = "all",
    tradeLimit = 50,
    nowSec = Math.floor(Date.now() / 1000),
  ): {
    points: ProbabilityPoint[];
    recentTrades: MarketHistoryTrade[];
  } {
    const idLower = market.marketId.toLowerCase();
    const marketTrades = this.trades
      .filter((tr) => tr.marketId.toLowerCase() === idLower)
      .sort((a, b) => {
        if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
        if (a.blockNumber !== b.blockNumber) return a.blockNumber < b.blockNumber ? -1 : 1;
        const aSeq = a.seq ?? 0n;
        const bSeq = b.seq ?? 0n;
        return aSeq < bSeq ? -1 : aSeq > bSeq ? 1 : 0;
      });

    const launchYesBps = Math.min(Math.max(market.marketKey.initialProbBps[0] ?? 5000, 100), 9900);
    const currentYesBps = Number((market.spotPrices[0] * 10_000n) / PRICE_SCALE);

    const firstTradeTs = marketTrades[0]?.timestamp;
    const rawLaunchTs = market.createdAt > 0 ? market.createdAt : nowSec - 600;
    const launchTs =
      firstTradeTs !== undefined
        ? Math.min(rawLaunchTs, firstTradeTs - 60)
        : Math.min(rawLaunchTs, nowSec - 60);

    const rawPoints: ProbabilityPoint[] = [
      { time: launchTs, yesBps: launchYesBps, noBps: 10_000 - launchYesBps },
    ];

    for (const tr of marketTrades) {
      const yesBps = Number((tr.price0After * 10_000n) / PRICE_SCALE);
      const last = rawPoints[rawPoints.length - 1];
      const nextTime = last && tr.timestamp <= last.time ? last.time + 1 : tr.timestamp;
      rawPoints.push({
        time: nextTime,
        yesBps,
        noBps: 10_000 - yesBps,
      });
    }

    const lastPt = rawPoints[rawPoints.length - 1];
    const endTime = Math.max(nowSec, (lastPt?.time ?? nowSec) + 1);
    rawPoints.push({
      time: endTime,
      yesBps: currentYesBps,
      noBps: 10_000 - currentYesBps,
    });

    const windowSec =
      timeframe === "1h" ? 3600 : timeframe === "6h" ? 21_600 : timeframe === "24h" ? 86_400 : 0;
    let points = rawPoints;
    if (windowSec > 0) {
      const cutoff = endTime - windowSec;
      const inWindow = rawPoints.filter((p) => p.time >= cutoff);
      if (inWindow.length >= 2) {
        points = inWindow;
      } else {
        points = rawPoints.slice(-2);
      }
    }

    const clampedLimit = Math.min(Math.max(tradeLimit, 1), 100);
    const recentTrades: MarketHistoryTrade[] = [...marketTrades]
      .reverse()
      .slice(0, clampedLimit)
      .map((tr) => ({
        txHash: tr.txHash,
        trader: tr.trader,
        action: tr.isBuy ? "buy" : "sell",
        side: tr.outcome === 0 ? 0 : 1,
        collateralUnits: tr.collateralUnits.toString(),
        sharesUnits: tr.sharesUnits.toString(),
        priceBps: Number((tr.price0After * 10_000n) / PRICE_SCALE),
        timestamp: tr.timestamp,
      }));

    return { points, recentTrades };
  }

  getMarketSparkline(
    market: IndexedMarket,
    maxPoints = 16,
    nowSec = Math.floor(Date.now() / 1000),
  ): number[] {
    const { points } = this.getMarketHistory(market, "all", 50, nowSec);
    if (points.length <= maxPoints) {
      return points.map((p) => Math.round(p.yesBps / 10) / 10);
    }
    const sampled: number[] = [];
    for (let i = 0; i < maxPoints; i++) {
      const idx = Math.min(
        points.length - 1,
        Math.round((i * (points.length - 1)) / (maxPoints - 1)),
      );
      const pt = points[idx];
      if (pt) sampled.push(Math.round(pt.yesBps / 10) / 10);
    }
    return sampled;
  }

  formatMarketSummary(market: IndexedMarket, nowSec = Math.floor(Date.now() / 1000)) {
    const currentFee = feeBps(
      market.marketType,
      BigInt(market.marketKey.startTime),
      BigInt(market.marketKey.cutoffTime),
      BigInt(nowSec),
    );
    return {
      marketId: market.marketId,
      engine: market.engine,
      engineAddress: market.engineAddress,
      marketType: market.marketType,
      title: market.title,
      category: market.category,
      iconKey: market.iconKey,
      imageUrl: market.imageUrl,
      assetSymbol: market.assetSymbol,
      status: deriveStatusLabel(market, nowSec),
      outcomes: market.outcomes,
      spotPrices: [market.spotPrices[0].toString(), market.spotPrices[1].toString()],
      twapPrices: [market.twapPrices[0].toString(), market.twapPrices[1].toString()],
      sparkline: this.getMarketSparkline(market, 16, nowSec),
      collateralUnits: market.collateralUnits.toString(),
      volume24hUnits: market.volume24hUnits.toString(),
      currentFeeBps: Number(currentFee),
      cutoffTime: market.marketKey.cutoffTime,
      estimatedEndTime: market.marketKey.estimatedEndTime,
    };
  }
}

export function calcInitialSeedReserves(key: MarketKeyJson): {
  r0: bigint;
  r1: bigint;
  v0: bigint;
  v1: bigint;
  spot: [bigint, bigint];
} {
  const seed = BigInt(key.seed);
  const p0 = BigInt(key.initialProbBps[0]);
  const p1 = BigInt(key.initialProbBps[1]);
  const pMin = p0 < p1 ? p0 : p1;
  const r0 = p0 > 0n ? (seed * pMin) / p0 : seed;
  const r1 = p1 > 0n ? (seed * pMin) / p1 : seed;
  return {
    r0,
    r1,
    v0: seed - r0,
    v1: seed - r1,
    spot: spotPricesBinary(r0, r1),
  };
}
