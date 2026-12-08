import {
  feeBps,
  MARKET_TYPE_PRICE_BTC_1H,
  MARKET_TYPE_PRICE_BTC_4H,
  mulDiv,
  PRICE_SCALE,
  spotPricesBinary,
} from "../lib/math.ts";
import type { MarketKeyJson } from "../lib/tx-builder.ts";

export type MarketStatusLabel =
  | "active"
  | "closed"
  | "paused"
  | "proposed"
  | "disputed"
  | "final"
  | "void";

export type MarketCategory = "crypto" | "sports" | "esports" | "culture" | "macro";
export type MarketIconKey =
  | "btc"
  | "eth"
  | "crypto"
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
}

export interface LeaderboardEntry {
  rank: number;
  address: string;
  isHouseAgent: boolean;
  pnlUnits: string;
  roiBps: number;
  winRateBps: number;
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

function formatPrice8(price: bigint): string {
  const whole = price / 10n ** 8n;
  const frac = ((price % 10n ** 8n) / 10n ** 6n).toString().padStart(2, "0");
  return `$${whole.toLocaleString("en-US")}.${frac}`;
}

export function defaultIconKeyForCategory(
  category: MarketCategory,
  marketType: number,
): MarketIconKey {
  if (marketType === MARKET_TYPE_PRICE_BTC_1H || marketType === MARKET_TYPE_PRICE_BTC_4H) {
    return "btc";
  }
  switch (category) {
    case "crypto":
      return "crypto";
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

export function buildDefaultTitleAndRules(key: MarketKeyJson): {
  title: string;
  category: MarketCategory;
  iconKey: MarketIconKey;
  imageUrl?: string;
  assetSymbol?: string;
  outcomes: [string, string];
  rules: MarketRulesJson;
} {
  if (key.marketType === MARKET_TYPE_PRICE_BTC_1H || key.marketType === MARKET_TYPE_PRICE_BTC_4H) {
    const horizon = key.marketType === MARKET_TYPE_PRICE_BTC_1H ? "1H" : "4H";
    const startPriceStr = formatPrice8(BigInt(key.startPrice));
    const endIso = new Date(key.estimatedEndTime * 1000).toISOString().slice(11, 16);
    const title = `BTC/USD ${horizon} >= ${startPriceStr} at ${endIso} UTC?`;
    return {
      title,
      category: "crypto",
      iconKey: "btc",
      assetSymbol: "BTC",
      outcomes: ["UP", "DOWN"],
      rules: {
        version: "1.0",
        question: title,
        outcomes: ["UP", "DOWN"],
        truthSources: ["https://pyth.network/price-feeds/crypto-btc-usd"],
        resolutionLogic: `Resolves UP (outcome 0) if the bracketing Pyth BTC/USD checkpoint at estimatedEndTime (${key.estimatedEndTime}) >= startPrice (${startPriceStr}); otherwise DOWN (outcome 1).`,
        tieRule: "UP (outcome 0)",
        voidConditions: [
          `Pyth checkpoints missing or stale past 2x heartbeat / fallback timeout (${key.sourceTimeout}s)`,
          "Authority pause followed by Rapid Void or 72h pause expiry",
        ],
      },
    };
  }

  const title = `Binary Trend Market ${key.rulesHash.slice(0, 10)}`;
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
      resolutionLogic: `Resolves via bonded proposal + single-round dispute according to rulesHash ${key.rulesHash}.`,
      tieRule: "VOID",
      voidConditions: [
        `Source unavailable past sourceTimeout (${key.sourceTimeout}s)`,
        "Authority pause followed by Rapid Void or Arbiter Void ruling",
      ],
    },
  };
}

export class MarketStore {
  private readonly markets = new Map<string, IndexedMarket>();
  private readonly marketsByPda = new Map<string, IndexedMarket>();
  private readonly marketOrder: `0x${string}`[] = [];
  private readonly trades: IndexedTrade[] = [];
  private readonly agentPositions = new Map<string, Map<string, AgentMarketPosition>>();
  private readonly houseAgents: Set<string>;
  private lastIndexedBlock = 0n;

  constructor(houseAgents: Set<string> = new Set()) {
    this.houseAgents = houseAgents;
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
      traderMap.set(mKey, {
        marketId: params.marketId,
        shares0: params.shares0,
        shares1: params.shares1,
        netCostBasis: params.netCostBasis,
        totalSpentUnits: params.netCostBasis,
        totalReceivedUnits: 0n,
        redeemedUnits: 0n,
        entryPriceWeightedSum: 0n,
        entrySharesSum: 0n,
      });
    } else {
      existing.shares0 = params.shares0;
      existing.shares1 = params.shares1;
      existing.netCostBasis = params.netCostBasis;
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
    const offset = filters.cursor ? Math.max(0, Number.parseInt(filters.cursor, 10) || 0) : 0;

    const all = [...this.marketOrder]
      .reverse()
      .map((id) => this.markets.get(id.toLowerCase()))
      .filter((m): m is IndexedMarket => Boolean(m));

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

    const slice = filtered.slice(offset, offset + limit);
    const nextCursor = offset + limit < filtered.length ? String(offset + limit) : null;
    return { items: slice, nextCursor };
  }

  listResolved(filters: { engine?: "binary" | "multi"; limit?: number; cursor?: string }): {
    items: IndexedMarket[];
    nextCursor: string | null;
  } {
    const limit = Math.min(Math.max(filters.limit ?? 25, 1), 100);
    const offset = filters.cursor ? Math.max(0, Number.parseInt(filters.cursor, 10) || 0) : 0;

    const settled = [...this.marketOrder]
      .reverse()
      .map((id) => this.markets.get(id.toLowerCase()))
      .filter(
        (m): m is IndexedMarket => m !== undefined && (m.statusCode === 5 || m.statusCode === 6),
      )
      .filter((m) => !filters.engine || m.engine === filters.engine);

    const slice = settled.slice(offset, offset + limit);
    const nextCursor = offset + limit < settled.length ? String(offset + limit) : null;
    return { items: slice, nextCursor };
  }

  recordTrade(trade: IndexedTrade): void {
    this.trades.push(trade);
    const market = this.markets.get(trade.marketId.toLowerCase());
    if (market) {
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
      };
      traderMap.set(mKey, pos);
    }

    if (trade.isBuy) {
      if (trade.outcome === 0) pos.shares0 += trade.sharesUnits;
      else pos.shares1 += trade.sharesUnits;
      pos.netCostBasis += trade.collateralUnits;
      pos.totalSpentUnits += trade.collateralUnits;
      if (trade.sharesUnits > 0n) {
        const entryPrice = mulDiv(trade.collateralUnits, PRICE_SCALE, trade.sharesUnits);
        pos.entryPriceWeightedSum += entryPrice * trade.sharesUnits;
        pos.entrySharesSum += trade.sharesUnits;
      }
    } else {
      if (trade.outcome === 0) {
        pos.shares0 = pos.shares0 > trade.sharesUnits ? pos.shares0 - trade.sharesUnits : 0n;
      } else {
        pos.shares1 = pos.shares1 > trade.sharesUnits ? pos.shares1 - trade.sharesUnits : 0n;
      }
      pos.netCostBasis =
        pos.netCostBasis > trade.collateralUnits ? pos.netCostBasis - trade.collateralUnits : 0n;
      pos.totalReceivedUnits += trade.collateralUnits;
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
    return this.trades
      .filter((t) => t.trader === address)
      .slice(-limit)
      .reverse();
  }

  getAgentPositions(address: string): AgentMarketPosition[] {
    const traderMap = this.agentPositions.get(address);
    if (!traderMap) return [];
    return [...traderMap.values()];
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

    for (const [address, posMap] of this.agentPositions.entries()) {
      let totalSpent = 0n;
      let totalReceived = 0n;
      let volume = 0n;
      let wins = 0;
      let settled = 0;
      let edgeSumBps = 0;
      let edgeCount = 0;

      for (const pos of posMap.values()) {
        totalSpent += pos.totalSpentUnits;
        totalReceived += pos.totalReceivedUnits;
        volume += pos.totalSpentUnits + pos.totalReceivedUnits;

        const m = this.markets.get(pos.marketId.toLowerCase());
        if (m && (m.statusCode === 5 || m.statusCode === 6)) {
          settled += 1;
          if (pos.totalReceivedUnits > pos.totalSpentUnits) wins += 1;
          if (pos.entrySharesSum > 0n && m.statusCode === 5) {
            const avgEntry = pos.entryPriceWeightedSum / pos.entrySharesSum;
            const realizedPayoutPrice =
              pos.totalReceivedUnits > pos.totalSpentUnits ? PRICE_SCALE : 0n;
            const edge = Number(((realizedPayoutPrice - avgEntry) * 10_000n) / PRICE_SCALE);
            edgeSumBps += edge;
            edgeCount += 1;
          }
        }
      }

      const tradesCount = this.trades.filter((t) => t.trader === address).length;
      const pnl = totalReceived - totalSpent;
      const roiBps = totalSpent > 0n ? Number((pnl * 10_000n) / totalSpent) : 0;
      const winRateBps = settled > 0 ? Math.round((wins * 10_000) / settled) : 0;
      const avgEdgeBps = edgeCount > 0 ? Math.round(edgeSumBps / edgeCount) : 0;

      entries.push({
        address,
        isHouseAgent: this.isHouseAgent(address),
        pnlUnits: pnl.toString(),
        roiBps,
        winRateBps,
        volumeUnits: volume.toString(),
        avgEdgeBps,
        tradesCount,
        settledMarketsCount: settled,
      });
    }

    entries.sort((a, b) => {
      if (sortBy === "roi") return b.roiBps - a.roiBps;
      if (sortBy === "winRate") return b.winRateBps - a.winRateBps;
      if (sortBy === "volume") {
        const diff = BigInt(b.volumeUnits) - BigInt(a.volumeUnits);
        return diff > 0n ? 1 : diff < 0n ? -1 : 0;
      }
      const diff = BigInt(b.pnlUnits) - BigInt(a.pnlUnits);
      return diff > 0n ? 1 : diff < 0n ? -1 : 0;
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
      .sort((a, b) =>
        a.timestamp !== b.timestamp
          ? a.timestamp - b.timestamp
          : Number(a.blockNumber - b.blockNumber),
      );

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
