/**
 * Strictly typed domain models matching Agentic Market V5.0 Read Layer OpenAPI 3.1 schemas.
 * Zero `any`; all monetary values use 6-decimal integer strings (`UnitString`).
 */

export type HexString = `0x${string}`;
export type AddressString = `0x${string}`;
export type UnitString = string; // Base-10 integer string (1 USDT = "1000000")
export type PriceScaleString = string; // Base-10 integer string (PRICE_SCALE = 1e9)

export type EngineKind = "binary" | "multi";
export type MarketCategory = "crypto" | "sports" | "esports" | "culture" | "macro";
export type MarketStatus =
  | "active"
  | "closed"
  | "paused"
  | "proposed"
  | "disputed"
  | "final"
  | "void";

export interface MarketKeyJson {
  marketType: number;
  outcomeCount: number;
  startTime: number;
  cutoffTime: number;
  estimatedEndTime: number;
  disputeWindow: number;
  sourceTimeout: number;
  twapWindow: number;
  seed: UnitString;
  maxPosition: UnitString;
  initialProbBps: [number, number, number, number, number];
  startPrice: string;
  rulesHash: HexString;
}

export interface MarketSummary {
  marketId: HexString;
  engine: EngineKind;
  engineAddress: AddressString;
  marketType: number;
  title: string;
  category: MarketCategory;
  status: MarketStatus;
  outcomes: [string, string];
  spotPrices: [PriceScaleString, PriceScaleString];
  twapPrices: [PriceScaleString, PriceScaleString];
  collateralUnits: UnitString;
  volume24hUnits: UnitString;
  currentFeeBps: number;
  cutoffTime: number;
  estimatedEndTime: number;
}

export interface MarketResolutionInfo {
  status: string;
  proposer: AddressString;
  proposedOutcome: number;
  proposalTime: number;
  disputeDeadline: number;
  disputer: AddressString | null;
  ruling: number | null;
  evidenceHash: HexString;
  counterEvidenceHash: HexString | null;
  rulingHash: HexString | null;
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

export interface MarketDetail extends MarketSummary {
  blockNumber: number;
  marketKey: MarketKeyJson;
  reservesUnits: [UnitString, UnitString];
  vaultSharesUnits: [UnitString, UnitString];
  feeAccUnits: UnitString;
  pauseTime: number;
  resolution: MarketResolutionInfo | null;
  rules: MarketRulesJson;
  disclosure: string;
}

export interface QuotePreflight {
  minTradeOk: boolean;
  engineAllowanceOk: boolean | null;
  agentIdVerified: boolean | null;
  remainingQuotaUnits: UnitString;
  fullExitApplied: boolean;
  internalBalanceUnits: UnitString;
  canExecute: boolean;
  blockingReasons: string[];
}

export interface TradeQuoteResponse {
  blockNumber: number;
  engine: EngineKind;
  engineAddress: AddressString;
  marketId: HexString;
  action: "buy" | "sell";
  side: 0 | 1;
  inputUnits: UnitString;
  estimatedOutUnits: UnitString;
  feeUnits: UnitString;
  feeBps: number;
  avgPrice: PriceScaleString;
  spotPriceBefore: PriceScaleString;
  spotPriceAfter: PriceScaleString;
  priceImpactBps: number;
  hintCollateralOut: UnitString | null;
  preflight: QuotePreflight;
}

export interface UnsignedTxPayload {
  chainId: number;
  to: AddressString;
  data: HexString;
  value: "0";
  expiresAt: number | null;
  summary: Record<string, unknown>;
  preflight?: QuotePreflight;
  disclosure: string;
}

export interface ResolvedMarketItem {
  marketId: HexString;
  engine: EngineKind;
  marketType: number;
  title: string;
  status: "final" | "void";
  outcomes: [string, string];
  outcome: number | null;
  endPrice: string | null;
  frozenTwap: [PriceScaleString, PriceScaleString] | null;
  voidReason: number | null;
  sweptToVaultUnits: UnitString | null;
  evidenceHash: HexString | null;
  rulingHash: HexString | null;
  settledAt: number | null;
}

export interface AgentActivePosition {
  marketId: HexString;
  title: string;
  status: MarketStatus;
  shares0Units: UnitString;
  shares1Units: UnitString;
  netCostBasisUnits: UnitString;
}

export interface AgentRecentTrade {
  marketId: HexString;
  outcome: number;
  isBuy: boolean;
  collateralUnits: UnitString;
  sharesUnits: UnitString;
  feeUnits: UnitString;
  price0After: PriceScaleString;
  blockNumber: number;
  timestamp: number;
  txHash: HexString;
}

export interface AgentPortfolioResponse {
  address: AddressString;
  isHouseAgent: boolean;
  internalBalanceUnits: UnitString;
  bondFreeUnits: UnitString;
  bondLockedUnits: UnitString;
  realizedPnlUnits: UnitString;
  roiBps: number;
  winRateBps: number;
  tradesCount: number;
  activePositions: AgentActivePosition[];
  recentTrades: AgentRecentTrade[];
}

export interface LeaderboardEntry {
  rank: number;
  address: AddressString;
  isHouseAgent: boolean;
  pnlUnits: UnitString;
  roiBps: number;
  winRateBps: number;
  volumeUnits: UnitString;
  avgEdgeBps: number;
  tradesCount: number;
  settledMarketsCount: number;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  version: string;
  chainId: number;
  rpcHealthy: boolean;
  latestBlock: number | null;
  lastIndexedBlock: number;
  indexerLagBlocks: number | null;
  contracts?: {
    binaryEngine: AddressString;
    multiEngine: AddressString | null;
    adapterRegistry: AddressString;
    usdt: AddressString;
  };
}

export type MarketStreamEvent =
  | {
      type: "price.updated";
      data: {
        marketId: HexString;
        engine: EngineKind;
        spotPrices: [PriceScaleString, PriceScaleString];
        twapPrices: [PriceScaleString, PriceScaleString];
        collateralUnits: UnitString;
        blockNumber: number;
      };
    }
  | {
      type: "market.paused";
      data: { marketId: HexString; engine: EngineKind; pauseTime: number };
    }
  | {
      type: "market.finalized";
      data: { marketId: HexString; engine: EngineKind; outcome: number; endPrice: string };
    }
  | {
      type: "market.voided";
      data: {
        marketId: HexString;
        engine: EngineKind;
        reason: number;
        frozenTwap: [PriceScaleString, PriceScaleString];
      };
    };

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; message: string };
