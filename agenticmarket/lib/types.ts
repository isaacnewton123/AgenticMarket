/**
 * Strictly typed domain models matching Agentic Market Read Layer OpenAPI 3.1 schemas.
 * Zero `any`; all monetary values use 6-decimal integer strings (`UnitString`).
 */

export type HexString = string;
export type AddressString = string;
export type UnitString = string; // Base-10 integer string (1 USDC = "1000000")
export type PriceScaleString = string; // Base-10 integer string (PRICE_SCALE = 1e9)

export type EngineKind = "binary" | "multi";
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
export type CandleInterval = "1m" | "5m" | "15m";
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

export interface ProtocolMarketStatsMeta {
  totalMarketsCount: number;
  activeCount: number;
  closedCount: number;
  resolvingCount: number;
  settledCount: number;
  protocolTotalVolumeUnits: UnitString;
  activeLiquidityUnits: UnitString;
}

export interface MarketSummary {
  marketId: HexString;
  engine: EngineKind;
  engineAddress: AddressString;
  marketType: number;
  title: string;
  category: MarketCategory;
  iconKey?: MarketIconKey;
  imageUrl?: string;
  assetSymbol?: string;
  status: MarketStatus;
  outcomes: [string, string];
  spotPrices: [PriceScaleString, PriceScaleString];
  twapPrices: [PriceScaleString, PriceScaleString];
  sparkline?: number[];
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
  staleFallback?: boolean;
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
  usdcAccountExists?: boolean;
  engineAllowanceOk: boolean | null;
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
  chainId: string;
  cluster?: string;
  programId?: AddressString;
  to: AddressString;
  data: string;
  serializedTransaction?: string;
  recentBlockhash?: string;
  lastValidBlockHeight?: number;
  instructions?: Array<{
    programId: AddressString;
    keys: Array<{ pubkey: AddressString; isSigner: boolean; isWritable: boolean }>;
    dataBase64: string;
  }>;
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
  category?: MarketCategory;
  iconKey?: MarketIconKey;
  imageUrl?: string;
  assetSymbol?: string;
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
  currentValueUnits?: UnitString;
  unrealizedPnlUnits?: UnitString;
}

export interface AgentRecentTrade {
  marketId: HexString;
  marketTitle?: string;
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
  unrealizedPnlUnits?: UnitString;
  openPositionsValueUnits?: UnitString;
  openCostBasisUnits?: UnitString;
  roiBps: number;
  winRateBps: number | null;
  settledMarketsCount?: number;
  tradesCount: number;
  activePositions: AgentActivePosition[];
  awaitingSettlementPositions?: AgentActivePosition[];
  claimablePositions?: AgentActivePosition[];
  recentTrades: AgentRecentTrade[];
}

export interface LeaderboardEntry {
  rank: number;
  address: AddressString;
  isHouseAgent: boolean;
  pnlUnits: UnitString;
  unrealizedPnlUnits?: UnitString;
  openPositionsValueUnits?: UnitString;
  roiBps: number;
  winRateBps: number | null;
  volumeUnits: UnitString;
  avgEdgeBps: number;
  tradesCount: number;
  settledMarketsCount: number;
}

export type FaucetStatusKind =
  | "ready"
  | "empty"
  | "daily_cap_reached"
  | "unavailable"
  | "disabled_non_devnet";

export interface FaucetStatusResponse {
  enabled: boolean;
  cluster: string;
  status: FaucetStatusKind;
  statusMessage: string;
  dripUsdcUnits: UnitString;
  dripSolLamports: string;
  faucetAddress: AddressString | null;
  usdcMint: AddressString;
  usdcRemainingUnits: UnitString | null;
  solRemainingLamports: string | null;
  dailyClaimsUsed: number;
  dailyClaimsCap: number;
  remainingDailyClaims: number;
  perAddressCooldownSec: number;
  perVisitorCooldownSec: number;
}

export interface FaucetClaimResponse {
  claimed: true;
  cluster: "devnet";
  recipient: AddressString;
  usdcUnits: UnitString;
  solLamports: string;
  signature: string;
  explorerUrl: string;
  faucetAddress: AddressString;
  remainingDailyClaims: number;
  confirmationPending?: boolean;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  version: string;
  chainId: string;
  cluster?: string;
  programId?: AddressString;
  programDeployed?: boolean;
  rpcHealthy: boolean;
  latestBlock: number | null;
  lastIndexedBlock: number;
  indexerLagBlocks: number | null;
  latestSlot?: number | null;
  lastIndexedSlot?: number;
  indexerLagSlots?: number | null;
  contracts?: {
    programId?: AddressString;
    binaryEngine: AddressString;
    multiEngine: AddressString | null;
    usdcMint?: AddressString;
    pythBtcUsdFeed?: AddressString;
    pythSolUsdFeed?: AddressString;
    configPda?: AddressString;
    vaultPda?: AddressString;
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

export interface ProbabilityPoint {
  time: number;
  yesBps: number;
  noBps: number;
}

export interface MarketHistoryTrade {
  txHash: HexString;
  trader: AddressString;
  action: "buy" | "sell";
  side: 0 | 1;
  collateralUnits: UnitString;
  sharesUnits: UnitString;
  priceBps: number;
  timestamp: number;
}

export interface MarketHistoryResponse {
  marketId: HexString;
  engine: EngineKind;
  timeframe: HistoryTimeframe;
  outcomes: [string, string];
  points: ProbabilityPoint[];
  recentTrades: MarketHistoryTrade[];
}

export interface OhlcCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface MarketPriceFeedResponse {
  marketId: HexString;
  symbol: string;
  interval: CandleInterval;
  targetPrice: number;
  currentPrice: number;
  deltaUsd: number;
  deltaPercent: number;
  source: "live-market" | "pyth-sim";
  candles: OhlcCandle[];
}

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; message: string; details?: Record<string, unknown> };
