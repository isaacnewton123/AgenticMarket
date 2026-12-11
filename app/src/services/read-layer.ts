import type { AppConfig } from "../config/env.ts";
import {
  buildDefaultTitleAndRules,
  DEFAULT_TREND_METADATA_CATALOG,
  deriveStatusLabel,
  type HistoryTimeframe,
  type IndexedMarket,
  type MarketCategory,
  type MarketStatusLabel,
  type MarketStore,
  truncatePrice8ToNumber,
} from "../indexer/store.ts";
import { buildIndexedResolution } from "../indexer/sync.ts";
import { RISK_AND_GOVERNANCE_DISCLOSURE } from "../lib/disclosures.ts";
import {
  applySlippage,
  calcVoidPayout,
  evaluateOracleSniperGuard,
  MAX_U64,
  MIN_TRADE_AMOUNT,
  PRICE_SCALE,
  quoteBinaryBuy,
  quoteBinarySell,
  spotPricesBinary,
} from "../lib/math.ts";
import { type CandleInterval, fetchMarketPriceFeed } from "../lib/price-feed.ts";
import { CoalescingTtlCache, classifyRpcError } from "../lib/rpc-resilience.ts";
import {
  computeLiveTwap0,
  fetchLivePythSpotUsd,
  fetchLiveSolanaMarketSnapshot,
  type LiveSolanaMarketSnapshot,
  marketStateToStatusCode,
  resolvedOutcomeNumber,
  type SolanaReadClient,
} from "../lib/solana.ts";
import {
  buildUnsignedCreateUsdcAtaTransaction,
  buildUnsignedDisputeTransaction,
  buildUnsignedRedeemTransaction,
  buildUnsignedTradeTransaction,
  type MarketKeyJson,
} from "../lib/tx-builder.ts";
import {
  type DecodedConfig,
  decodeMarketAccount,
  deriveMarketPda,
  inferPriceAssetFromFeedIdHex,
  isValidMarketIdHex,
  isValidSolanaAddress,
  MAX_EVIDENCE_LEN,
  normalizePythPrice8,
  OUTCOME_NONE,
  OUTCOME_UP,
  PAUSE_EXPIRY_SEC,
  PYTH_SOL_USD_FEED_ID_HEX,
  parsePythPriceUpdateV2,
  resolveMarketFeedIdHex,
  ZERO_FEED_ID_HEX,
} from "../solana/program.ts";

export class ReadLayerError extends Error {
  readonly httpStatus: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  readonly rawBody?: Record<string, unknown>;

  constructor(
    httpStatus: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
    rawBody?: Record<string, unknown>,
  ) {
    super(message);
    this.httpStatus = httpStatus;
    this.code = code;
    this.details = details;
    this.rawBody = rawBody;
  }
}

export function assertBinaryEngine(engine?: string): void {
  if (engine === "multi") {
    throw new ReadLayerError(
      501,
      "MULTI_ENGINE_NOT_DEPLOYED",
      "Multi-outcome MECE markets (3-5 outcomes) are scheduled for V1.1 and are not yet deployed. Use engine=binary.",
      undefined,
      {
        error: "MULTI_ENGINE_NOT_DEPLOYED",
        message:
          "Multi-outcome MECE markets (3-5 outcomes) are scheduled for V1.1 and are not yet deployed. Use engine=binary.",
      },
    );
  }
}

export class ReadLayerService {
  readonly client: SolanaReadClient;
  readonly config: AppConfig;
  readonly store: MarketStore;
  private readonly detailCache = new CoalescingTtlCache();
  private readonly pythSpotCache = new CoalescingTtlCache();

  constructor(params: { client: SolanaReadClient; config: AppConfig; store: MarketStore }) {
    this.client = params.client;
    this.config = params.config;
    this.store = params.store;
  }

  private assertValidSolanaPubkey(address: string, field = "address"): void {
    if (!isValidSolanaAddress(address)) {
      throw new ReadLayerError(
        400,
        "INVALID_SOLANA_ADDRESS",
        `Invalid 32-byte Solana Base58 ${field}.`,
        { [field]: address },
      );
    }
  }

  private resolvePythFeedSpec(
    feedIdHex: string | undefined,
    decodedConfig?: DecodedConfig | null,
    fallbackAssetSymbol?: string,
  ): { asset: "BTC" | "SOL"; feedAccount: string; feedIdHex: `0x${string}` } {
    const inferred =
      feedIdHex && feedIdHex.toLowerCase() !== ZERO_FEED_ID_HEX
        ? inferPriceAssetFromFeedIdHex(feedIdHex, decodedConfig)
        : fallbackAssetSymbol?.toUpperCase() === "SOL"
          ? "SOL"
          : "BTC";
    if (inferred === "SOL") {
      const cfgSol = decodedConfig?.pythSolFeedIdHex;
      return {
        asset: "SOL",
        feedAccount: this.config.pythSolUsdFeed,
        feedIdHex:
          cfgSol && cfgSol.toLowerCase() !== ZERO_FEED_ID_HEX ? cfgSol : PYTH_SOL_USD_FEED_ID_HEX,
      };
    }
    return {
      asset: "BTC",
      feedAccount: this.config.pythBtcUsdFeed,
      feedIdHex: resolveMarketFeedIdHex(feedIdHex, decodedConfig),
    };
  }

  private assertValidMarketId(marketId: string): void {
    if (!isValidMarketIdHex(marketId)) {
      throw new ReadLayerError(
        400,
        "VALIDATION_ERROR",
        `Invalid 32-byte hex marketId: ${marketId}`,
        { marketId },
      );
    }
  }

  private parseUint64Param(raw: string, field = "amount"): bigint {
    if (!/^[0-9]+$/.test(raw)) {
      throw new ReadLayerError(400, "VALIDATION_ERROR", `${field} must be a non-negative integer.`);
    }
    const val = BigInt(raw);
    if (val > MAX_U64) {
      throw new ReadLayerError(
        400,
        "VALIDATION_ERROR",
        `${field} exceeds unsigned 64-bit maximum.`,
      );
    }
    return val;
  }

  private requireMarket(marketId: string): IndexedMarket {
    this.assertValidMarketId(marketId);
    const market = this.store.getMarket(marketId);
    if (!market) {
      throw new ReadLayerError(404, "MARKET_NOT_FOUND", `Market ${marketId} was not found.`, {
        marketId,
      });
    }
    return market;
  }

  private async ensureMarket(marketId: string): Promise<IndexedMarket> {
    this.assertValidMarketId(marketId);
    const existing = this.store.getMarket(marketId);
    if (existing) return existing;

    try {
      const marketPda = deriveMarketPda(this.config.programId, marketId).toBase58();
      const [slot, info] = await Promise.all([
        this.client.getSlot().catch(() => 0),
        this.client.getAccountInfo(marketPda),
      ]);
      if (info) {
        const decoded = decodeMarketAccount(marketPda, info.data);
        const startPrice8 =
          decoded.startPrice > 0n
            ? normalizePythPrice8(decoded.startPrice, decoded.startPriceExpo)
            : 0n;
        const marketKey: MarketKeyJson = {
          marketType: decoded.marketType,
          outcomeCount: 2,
          startTime: decoded.startTime,
          cutoffTime: decoded.cutoffTime,
          estimatedEndTime: decoded.endTime,
          disputeWindow: decoded.disputeWindow,
          sourceTimeout: decoded.sourceTimeout,
          twapWindow: decoded.twapWindow,
          seed: decoded.seedUnits.toString(),
          maxPosition: decoded.maxPositionUnits.toString(),
          initialProbBps: [decoded.initialProbUpBps, 10_000 - decoded.initialProbUpBps, 0, 0, 0],
          startPrice: startPrice8.toString(),
          rulesHash: decoded.rulesHash,
        };
        const defaults = buildDefaultTitleAndRules(marketKey, decoded.feedIdHex);
        const spot = spotPricesBinary(decoded.reserveUpUnits, decoded.reserveDownUnits);
        const nowSec = Math.floor(Date.now() / 1000);
        const twap0 = computeLiveTwap0(decoded, nowSec);
        const statusCode = marketStateToStatusCode(decoded.state);
        const hydrated: IndexedMarket = {
          marketId: decoded.marketId,
          marketPda,
          engine: "binary",
          engineAddress: this.config.programId,
          marketType: decoded.marketType,
          title: defaults.title,
          category: defaults.category,
          iconKey: defaults.iconKey,
          imageUrl: defaults.imageUrl,
          assetSymbol: defaults.assetSymbol,
          outcomes: defaults.outcomes,
          marketKey,
          statusCode,
          pauseTime: decoded.pauseTime,
          reservesUnits: [decoded.reserveUpUnits, decoded.reserveDownUnits],
          vaultSharesUnits: [decoded.vaultSharesUpUnits, decoded.vaultSharesDownUnits],
          collateralUnits: decoded.collateralUnits,
          feeAccUnits: decoded.feesCollectedUnits,
          volume24hUnits: decoded.volumeUnits,
          voidPoolUnits: decoded.voidPoolUnits,
          voidTotalBasisUnits: decoded.voidTotalBasisUnits,
          spotPrices: spot,
          twapPrices: [twap0, PRICE_SCALE - twap0],
          outcome: decoded.resolvedOutcome !== OUTCOME_NONE ? decoded.resolvedOutcome : null,
          endPrice:
            decoded.endPrice > 0n
              ? normalizePythPrice8(decoded.endPrice, decoded.startPriceExpo)
              : null,
          frozenTwap0: decoded.frozenTwapUp > 0n ? decoded.frozenTwapUp : null,
          voidReason: statusCode === 6 ? (decoded.isRapidVoid ? 1 : 0) : null,
          sweptToVaultUnits: null,
          resolution: buildIndexedResolution(decoded),
          rules: defaults.rules,
          createdBlock: BigInt(slot),
          createdAt: decoded.startTime,
          settledAt: statusCode === 5 || statusCode === 6 ? decoded.twapLastTs || nowSec : null,
        };
        this.store.upsertMarket(hydrated);
        return hydrated;
      }
    } catch (err) {
      if (classifyRpcError(err) !== "program_error") {
        throw new ReadLayerError(
          503,
          "RPC_UNAVAILABLE",
          "Solana RPC temporarily unavailable while checking market account.",
        );
      }
    }

    throw new ReadLayerError(404, "MARKET_NOT_FOUND", `Market ${marketId} was not found.`, {
      marketId,
    });
  }

  getRulesByHash(rulesHash: string) {
    const normalized = rulesHash.toLowerCase();
    const indexed = this.store.findMarketByRulesHash(normalized);
    if (indexed) {
      return {
        rulesHash: indexed.marketKey.rulesHash,
        marketId: indexed.marketId,
        marketPda: indexed.marketPda ?? null,
        title: indexed.title,
        category: indexed.category,
        outcomes: indexed.outcomes,
        rules: indexed.rules,
      };
    }

    const catalogEntry = DEFAULT_TREND_METADATA_CATALOG[normalized];
    if (catalogEntry) {
      return {
        rulesHash: normalized,
        marketId: null,
        marketPda: null,
        title: catalogEntry.title,
        category: catalogEntry.category,
        outcomes: catalogEntry.outcomes,
        rules: catalogEntry.rules,
      };
    }

    throw new ReadLayerError(
      404,
      "RULES_NOT_FOUND",
      `No canonical rules document found for rulesHash ${rulesHash}.`,
      { rulesHash },
    );
  }

  listMarkets(query: {
    status?: MarketStatusLabel;
    engine?: "binary" | "multi";
    type?: "price" | "trend";
    category?: MarketCategory;
    cutoffBefore?: number;
    limit?: number;
    cursor?: string;
  }) {
    assertBinaryEngine(query.engine);
    if (query.cursor !== undefined && !/^[0-9]+$/.test(query.cursor)) {
      throw new ReadLayerError(
        400,
        "VALIDATION_ERROR",
        "cursor must be a non-negative integer string.",
      );
    }
    const { items, nextCursor } = this.store.listMarkets(query);
    const nowSec = Math.floor(Date.now() / 1000);
    return {
      items: items.map((m) => this.store.formatMarketSummary(m, nowSec)),
      nextCursor,
      meta: this.store.getMarketStats(nowSec),
    };
  }

  async getMarketDetail(marketId: string) {
    const market = await this.ensureMarket(marketId);
    return this.detailCache.getOrLoad(
      `detail:${market.marketId.toLowerCase()}`,
      2_000,
      async () => {
        try {
          const snapshot = await fetchLiveSolanaMarketSnapshot({
            client: this.client,
            config: this.config,
            marketId: market.marketId,
          });

          const spot = spotPricesBinary(
            snapshot.market.reserveUpUnits,
            snapshot.market.reserveDownUnits,
          );
          const twap0 = snapshot.twap0;
          const nowSec = snapshot.blockTimestamp;
          const statusCode = marketStateToStatusCode(snapshot.market.state);

          const liveMarket: IndexedMarket = {
            ...market,
            statusCode,
            pauseTime: snapshot.market.pauseTime,
            reservesUnits: [snapshot.market.reserveUpUnits, snapshot.market.reserveDownUnits],
            vaultSharesUnits: [
              snapshot.market.vaultSharesUpUnits,
              snapshot.market.vaultSharesDownUnits,
            ],
            collateralUnits: snapshot.market.collateralUnits,
            feeAccUnits: snapshot.market.feesCollectedUnits,
            volume24hUnits: snapshot.market.volumeUnits,
            spotPrices: spot,
            twapPrices: [twap0, PRICE_SCALE - twap0],
          };

          const summary = this.store.formatMarketSummary(liveMarket, nowSec);
          return {
            ...summary,
            slot: snapshot.slot,
            blockNumber: snapshot.slot,
            programId: this.config.programId,
            marketPda: snapshot.market.address,
            marketKey: market.marketKey,
            reservesUnits: [
              snapshot.market.reserveUpUnits.toString(),
              snapshot.market.reserveDownUnits.toString(),
            ],
            vaultSharesUnits: [
              snapshot.market.vaultSharesUpUnits.toString(),
              snapshot.market.vaultSharesDownUnits.toString(),
            ],
            feeAccUnits: snapshot.market.feesCollectedUnits.toString(),
            pauseTime: snapshot.market.pauseTime,
            resolution: buildIndexedResolution(snapshot.market) ?? market.resolution,
            rules: market.rules,
            disclosure: RISK_AND_GOVERNANCE_DISCLOSURE,
          };
        } catch {
          // Graceful degradation: serve latest indexed state instead of failing market pages on 429/timeout
          const nowSec = Math.floor(Date.now() / 1000);
          const summary = this.store.formatMarketSummary(market, nowSec);
          const slot = Number(this.store.getLastIndexedBlock() || market.createdBlock || 0n);
          return {
            ...summary,
            slot,
            blockNumber: slot,
            programId: this.config.programId,
            marketPda:
              market.marketPda ??
              deriveMarketPda(this.config.programId, market.marketId).toBase58(),
            marketKey: market.marketKey,
            reservesUnits: [market.reservesUnits[0].toString(), market.reservesUnits[1].toString()],
            vaultSharesUnits: [
              market.vaultSharesUnits[0].toString(),
              market.vaultSharesUnits[1].toString(),
            ],
            feeAccUnits: market.feeAccUnits.toString(),
            pauseTime: market.pauseTime,
            resolution: market.resolution,
            rules: market.rules,
            disclosure: RISK_AND_GOVERNANCE_DISCLOSURE,
            staleFallback: true,
          };
        }
      },
    );
  }

  async quoteTrade(params: {
    marketId: string;
    action: "buy" | "sell";
    side: number;
    amount?: string;
    fullExit?: boolean;
    address?: string;
  }) {
    const market = await this.ensureMarket(params.marketId);
    if (params.side !== 0 && params.side !== 1) {
      throw new ReadLayerError(
        400,
        "VALIDATION_ERROR",
        `Invalid side ${params.side} for binary market (expected 0 or 1).`,
      );
    }

    if (params.fullExit && params.action !== "sell") {
      throw new ReadLayerError(
        400,
        "VALIDATION_ERROR",
        "fullExit=true is only valid when action=sell.",
      );
    }
    if (params.fullExit && !params.address) {
      throw new ReadLayerError(400, "VALIDATION_ERROR", "address is required when fullExit=true.");
    }
    if (!params.fullExit && !params.amount) {
      throw new ReadLayerError(
        400,
        "VALIDATION_ERROR",
        "amount is required unless action=sell and fullExit=true.",
      );
    }
    if (params.address !== undefined) {
      this.assertValidSolanaPubkey(params.address);
    }

    let snapshot: LiveSolanaMarketSnapshot;
    try {
      snapshot = await fetchLiveSolanaMarketSnapshot({
        client: this.client,
        config: this.config,
        marketId: market.marketId,
        address: params.address,
      });
    } catch (err) {
      throw new ReadLayerError(
        503,
        "RPC_UNAVAILABLE",
        "Fresh Solana RPC call failed while quoting trade; stale indexer fallback is forbidden.",
        { cause: err instanceof Error ? err.message : String(err) },
      );
    }

    const nowTs = BigInt(snapshot.blockTimestamp);
    const globallyPaused =
      snapshot.config.paused &&
      snapshot.blockTimestamp < snapshot.config.pausedAt + PAUSE_EXPIRY_SEC;
    const isBuyOpen =
      snapshot.market.state === "Active" &&
      !globallyPaused &&
      nowTs < BigInt(market.marketKey.cutoffTime);
    const isSellOpen =
      (snapshot.market.state === "Active" || snapshot.market.state === "Paused") &&
      nowTs < BigInt(market.marketKey.cutoffTime);

    const isTradingOpen = params.action === "buy" ? isBuyOpen : isSellOpen;

    if (!isTradingOpen) {
      throw new ReadLayerError(
        409,
        "TRADING_CLOSED",
        `Market trading is closed (state=${snapshot.market.state}, cutoffTime=${market.marketKey.cutoffTime}).`,
        {
          marketId: market.marketId,
          cutoffTime: market.marketKey.cutoffTime,
          blockTimestamp: snapshot.blockTimestamp,
        },
      );
    }

    const side = params.side as 0 | 1;
    const heldShares = snapshot.position
      ? side === 0
        ? snapshot.position.sharesUpUnits
        : snapshot.position.sharesDownUnits
      : 0n;

    let inputUnits: bigint;
    let fullExitApplied = false;

    if (params.action === "sell" && params.fullExit) {
      if (heldShares === 0n) {
        throw new ReadLayerError(
          422,
          "NOTHING_TO_SELL",
          "Address holds zero shares on the requested side.",
          { marketId: market.marketId, side, address: params.address },
        );
      }
      inputUnits = heldShares;
      fullExitApplied = true;
    } else {
      inputUnits = this.parseUint64Param(params.amount ?? "0", "amount");
      if (inputUnits <= 0n) {
        throw new ReadLayerError(400, "VALIDATION_ERROR", "amount must be greater than zero.");
      }
      if (
        params.action === "sell" &&
        snapshot.position &&
        inputUnits === heldShares &&
        heldShares > 0n
      ) {
        fullExitApplied = true;
      }
    }

    const maxPos = snapshot.market.maxPositionUnits;
    const currentBasis = snapshot.position?.netCostBasisUnits ?? 0n;
    const remainingQuotaUnits = maxPos > currentBasis ? maxPos - currentBasis : 0n;

    let surgeFeeBps = 0n;
    let quoteFeedAccount: string | null = null;
    if (params.action === "buy") {
      if (inputUnits < MIN_TRADE_AMOUNT) {
        throw new ReadLayerError(
          422,
          "BELOW_MIN_TRADE",
          "Minimum trade size is 1.00 USDC (1000000 units).",
          { inputUnits: inputUnits.toString(), minTradeUnits: MIN_TRADE_AMOUNT.toString() },
        );
      }
      if (inputUnits > remainingQuotaUnits) {
        throw new ReadLayerError(
          422,
          "MAX_POSITION_EXCEEDED",
          "Buy amount exceeds remaining per-market maxPosition cap.",
          {
            inputUnits: inputUnits.toString(),
            maxPositionUnits: maxPos.toString(),
            remainingQuotaUnits: remainingQuotaUnits.toString(),
          },
        );
      }

      const priceFeedSpec = this.resolvePythFeedSpec(
        snapshot.market.feedIdHex,
        snapshot.config,
        market.assetSymbol,
      );
      const resolvedFeedAccount =
        market.marketKey.marketType <= 1 ? priceFeedSpec.feedAccount : null;
      if (market.marketKey.marketType <= 1 && snapshot.market.startPrice > 0n) {
        const pythInfo = await this.client
          .getAccountInfo(priceFeedSpec.feedAccount)
          .catch(() => null);
        if (pythInfo) {
          try {
            const pyth = parsePythPriceUpdateV2(
              pythInfo.data,
              pythInfo.owner.toBase58(),
              priceFeedSpec.feedIdHex,
            );
            const maxStale = Math.max(
              snapshot.config.feedMaxStalenessSec,
              snapshot.config.priceHeartbeatSecs * 2,
            );
            const age = snapshot.blockTimestamp - pyth.publishTime;
            if (pyth.price > 0n && age <= maxStale && pyth.publishTime > 0) {
              const guard = evaluateOracleSniperGuard({
                marketType: market.marketKey.marketType,
                side,
                reserve0: snapshot.market.reserveUpUnits,
                reserve1: snapshot.market.reserveDownUnits,
                startPrice: snapshot.market.startPrice,
                startExpo: snapshot.market.startPriceExpo,
                livePrice: pyth.price,
                liveExpo: pyth.exponent,
                startTime: BigInt(market.marketKey.startTime),
                endTime: BigInt(market.marketKey.estimatedEndTime),
                nowTs,
              });
              if (!guard.allowed) {
                throw new ReadLayerError(
                  422,
                  "ORACLE_PRICE_DIVERGENCE",
                  `Pool odds lag live Pyth ${priceFeedSpec.asset}/USD fair probability beyond the 25% sniper circuit breaker.`,
                  {
                    lagBps: Number(guard.lagBps),
                    fairProbBps: Number(guard.fairProbBps),
                    spotProbBps: Number(guard.spotProbBps),
                  },
                );
              }
              surgeFeeBps = guard.surgeFeeBps;
            }
          } catch (err) {
            if (err instanceof ReadLayerError) throw err;
          }
        }
      }
      quoteFeedAccount = resolvedFeedAccount;
    } else {
      if (params.address && snapshot.position !== null && inputUnits > heldShares) {
        throw new ReadLayerError(
          422,
          "INSUFFICIENT_SHARES",
          "Requested sell shares exceed wallet position balance.",
          { inputUnits: inputUnits.toString(), heldSharesUnits: heldShares.toString() },
        );
      }
    }

    let quote: ReturnType<typeof quoteBinaryBuy>;
    if (params.action === "buy") {
      quote = quoteBinaryBuy({
        reserve0: snapshot.market.reserveUpUnits,
        reserve1: snapshot.market.reserveDownUnits,
        side,
        collateralIn: inputUnits,
        marketType: market.marketKey.marketType,
        startTime: BigInt(market.marketKey.startTime),
        cutoffTime: BigInt(market.marketKey.cutoffTime),
        nowTs,
        surgeFeeBps,
      });
    } else {
      try {
        quote = quoteBinarySell({
          reserve0: snapshot.market.reserveUpUnits,
          reserve1: snapshot.market.reserveDownUnits,
          side,
          sharesIn: inputUnits,
          marketType: market.marketKey.marketType,
          startTime: BigInt(market.marketKey.startTime),
          cutoffTime: BigInt(market.marketKey.cutoffTime),
          nowTs,
        });
      } catch {
        throw new ReadLayerError(
          422,
          "POOL_LIQUIDITY_EXCEEDED",
          "Sell size exceeds available pool reserve depth.",
          { inputUnits: inputUnits.toString() },
        );
      }
    }

    const minTradeOk =
      params.action === "buy"
        ? inputUnits >= MIN_TRADE_AMOUNT
        : fullExitApplied || quote.estimatedOutUnits + quote.feeUnits >= MIN_TRADE_AMOUNT;

    if (!minTradeOk) {
      throw new ReadLayerError(
        422,
        "BELOW_MIN_TRADE",
        "Sell output is below 1.00 USDC minimum (use fullExit=true with address to close residual shares).",
        {
          inputUnits: inputUnits.toString(),
          estimatedGrossUnits: (quote.estimatedOutUnits + quote.feeUnits).toString(),
          minTradeUnits: MIN_TRADE_AMOUNT.toString(),
        },
      );
    }

    // SPL Token has no ERC-20 approve() spender allowance; check USDC ATA existence & balance instead
    const usdcBalanceOk =
      params.action === "sell"
        ? true
        : snapshot.usdcBalanceUnits !== null
          ? snapshot.usdcBalanceUnits >= inputUnits
          : null;
    const sharesBalanceOk =
      params.action === "buy" ? true : snapshot.position !== null ? heldShares >= inputUnits : null;

    const blockingReasons: string[] = [];
    if (!minTradeOk) blockingReasons.push("BELOW_MIN_TRADE");
    if (params.action === "buy") {
      if (snapshot.usdcAccountExists === false) blockingReasons.push("MISSING_USDC_ATA");
      if (usdcBalanceOk === false) blockingReasons.push("INSUFFICIENT_USDC_BALANCE");
      if (inputUnits > remainingQuotaUnits) blockingReasons.push("MAX_POSITION_EXCEEDED");
    } else if (sharesBalanceOk === false) {
      blockingReasons.push("INSUFFICIENT_SHARES");
    }

    return {
      slot: snapshot.slot,
      blockNumber: snapshot.slot,
      blockTimestamp: snapshot.blockTimestamp,
      engine: "binary" as const,
      programId: this.config.programId,
      engineAddress: this.config.programId,
      marketId: market.marketId,
      action: params.action,
      side,
      inputUnits: inputUnits.toString(),
      estimatedOutUnits: quote.estimatedOutUnits.toString(),
      feeUnits: quote.feeUnits.toString(),
      feeBps: Number(quote.feeBps),
      avgPrice: quote.avgPrice.toString(),
      spotPriceBefore: quote.spotPriceBefore.toString(),
      spotPriceAfter: quote.spotPriceAfter.toString(),
      priceImpactBps: quote.priceImpactBps,
      hintCollateralOut: null,
      preflight: {
        minTradeOk,
        usdcAccountExists: snapshot.usdcAccountExists,
        engineAllowanceOk: true,
        remainingQuotaUnits: remainingQuotaUnits.toString(),
        fullExitApplied,
        internalBalanceUnits: "0",
        canExecute: blockingReasons.length === 0,
        blockingReasons,
      },
      _marketKey: market.marketKey,
      _pythFeedAccount:
        params.action === "buy" && market.marketKey.marketType <= 1
          ? (quoteFeedAccount ??
            this.resolvePythFeedSpec(undefined, undefined, market.assetSymbol).feedAccount)
          : null,
    };
  }

  async buildTradeTx(params: {
    marketId: string;
    action: "buy" | "sell";
    side: number;
    amount?: string;
    fullExit?: boolean;
    address?: string;
    slippageBps?: number;
    deadlineSeconds?: number;
  }) {
    const slippageBps = params.slippageBps ?? 100;
    const deadlineSeconds = params.deadlineSeconds ?? 300;
    if (slippageBps < 0 || slippageBps > 5000) {
      throw new ReadLayerError(400, "VALIDATION_ERROR", "slippageBps must be between 0 and 5000.");
    }
    if (deadlineSeconds < 30 || deadlineSeconds > 1800) {
      throw new ReadLayerError(
        400,
        "VALIDATION_ERROR",
        "deadlineSeconds must be between 30 and 1800.",
      );
    }

    const q = await this.quoteTrade(params);
    if (!q.preflight.minTradeOk) {
      throw new ReadLayerError(
        422,
        "BELOW_MIN_TRADE",
        "Trade amount is below MIN_TRADE_AMOUNT (1000000 units = 1 USDC) and not a fullExit sell.",
        { inputUnits: q.inputUnits, minTradeUnits: MIN_TRADE_AMOUNT.toString() },
      );
    }
    if (params.action === "buy" && q.preflight.blockingReasons.includes("MAX_POSITION_EXCEEDED")) {
      throw new ReadLayerError(
        422,
        "MAX_POSITION_EXCEEDED",
        "Buy amount exceeds remaining per-market maxPosition quota.",
        {
          inputUnits: q.inputUnits,
          remainingQuotaUnits: q.preflight.remainingQuotaUnits,
        },
      );
    }

    const inputUnits = BigInt(q.inputUnits);
    const estimatedOut = BigInt(q.estimatedOutUnits);
    const minOutUnits = applySlippage(estimatedOut, slippageBps);
    const expiresAt = q.blockTimestamp + deadlineSeconds;

    let recentBlockhash: { blockhash: string; lastValidBlockHeight: number };
    try {
      recentBlockhash = await this.client.getLatestBlockhash();
    } catch (err) {
      throw new ReadLayerError(
        503,
        "RPC_UNAVAILABLE",
        "Failed to fetch recent blockhash from Solana RPC.",
        { cause: err instanceof Error ? err.message : String(err) },
      );
    }

    const trader = params.address ?? this.config.programId;
    const unsigned = buildUnsignedTradeTransaction({
      programId: this.config.programId,
      usdcMint: this.config.usdcMint,
      trader,
      marketIdHex: q.marketId,
      action: q.action,
      side: q.side,
      inputUnits,
      minOutUnits,
      pythPriceUpdate:
        q._marketKey.marketType <= 1 ? (q._pythFeedAccount ?? this.config.pythBtcUsdFeed) : null,
      recentBlockhash: recentBlockhash.blockhash,
    });

    return {
      chainId: this.config.chainId,
      cluster: this.config.cluster,
      programId: this.config.programId,
      to: this.config.programId,
      data: unsigned.serializedTransactionBase64,
      serializedTransaction: unsigned.serializedTransactionBase64,
      recentBlockhash: recentBlockhash.blockhash,
      lastValidBlockHeight: recentBlockhash.lastValidBlockHeight,
      instructions: unsigned.instructions,
      value: "0",
      expiresAt,
      summary: {
        action: q.action,
        engine: "binary" as const,
        marketId: q.marketId,
        side: q.side,
        inputUnits: q.inputUnits,
        estimatedOutUnits: q.estimatedOutUnits,
        hintCollateralOut: null,
        minOutUnits: minOutUnits.toString(),
        feeUnits: q.feeUnits,
        feeBps: q.feeBps,
      },
      preflight: q.preflight,
      disclosure: RISK_AND_GOVERNANCE_DISCLOSURE,
    };
  }

  async buildDisputeTx(params: { marketId: string; address: string; evidenceHash: string }) {
    const market = await this.ensureMarket(params.marketId);
    this.assertValidSolanaPubkey(params.address);
    const evidenceHash = params.evidenceHash.trim();
    if (!evidenceHash || Buffer.byteLength(evidenceHash, "utf8") > MAX_EVIDENCE_LEN) {
      throw new ReadLayerError(
        400,
        "VALIDATION_ERROR",
        `evidenceHash must be 1..${MAX_EVIDENCE_LEN} UTF-8 bytes.`,
      );
    }

    let snapshot: LiveSolanaMarketSnapshot;
    try {
      snapshot = await fetchLiveSolanaMarketSnapshot({
        client: this.client,
        config: this.config,
        marketId: market.marketId,
        address: params.address,
      });
    } catch (err) {
      throw new ReadLayerError(
        503,
        "RPC_UNAVAILABLE",
        "Fresh Solana RPC call failed while building dispute transaction.",
        { cause: err instanceof Error ? err.message : String(err) },
      );
    }

    if (snapshot.market.state === "Disputed") {
      throw new ReadLayerError(
        409,
        "ALREADY_DISPUTED",
        `Market ${market.marketId} is already under dispute.`,
        { marketId: market.marketId },
      );
    }
    if (snapshot.market.state !== "Proposed") {
      throw new ReadLayerError(
        409,
        "MARKET_NOT_PROPOSED",
        `Market ${market.marketId} is in state ${snapshot.market.state}; only Proposed markets can be disputed.`,
        { marketId: market.marketId, state: snapshot.market.state },
      );
    }
    if (snapshot.blockTimestamp > snapshot.market.disputeDeadline) {
      throw new ReadLayerError(
        409,
        "DISPUTE_WINDOW_CLOSED",
        "Dispute window deadline has already passed.",
        {
          marketId: market.marketId,
          disputeDeadline: snapshot.market.disputeDeadline,
          blockTimestamp: snapshot.blockTimestamp,
        },
      );
    }
    if (params.address === snapshot.market.proposer) {
      throw new ReadLayerError(
        422,
        "CANNOT_DISPUTE_OWN_PROPOSAL",
        "Proposer wallet cannot dispute its own outcome proposal.",
      );
    }
    if (
      snapshot.usdcBalanceUnits !== null &&
      snapshot.usdcBalanceUnits < snapshot.market.proposalBondUnits
    ) {
      throw new ReadLayerError(
        422,
        "INSUFFICIENT_BOND_BALANCE",
        "Disputer wallet lacks sufficient SPL USDC for the required equal dispute bond.",
        {
          requiredBondUnits: snapshot.market.proposalBondUnits.toString(),
          usdcBalanceUnits: snapshot.usdcBalanceUnits.toString(),
        },
      );
    }

    const recentBlockhash = await this.client.getLatestBlockhash();
    const unsigned = buildUnsignedDisputeTransaction({
      programId: this.config.programId,
      usdcMint: this.config.usdcMint,
      disputer: params.address,
      marketIdHex: market.marketId,
      counterEvidenceHash: evidenceHash,
      recentBlockhash: recentBlockhash.blockhash,
    });

    return {
      chainId: this.config.chainId,
      cluster: this.config.cluster,
      programId: this.config.programId,
      to: this.config.programId,
      data: unsigned.serializedTransactionBase64,
      serializedTransaction: unsigned.serializedTransactionBase64,
      recentBlockhash: recentBlockhash.blockhash,
      lastValidBlockHeight: recentBlockhash.lastValidBlockHeight,
      instructions: unsigned.instructions,
      value: "0",
      expiresAt: snapshot.market.disputeDeadline,
      summary: {
        action: "dispute" as const,
        engine: "binary" as const,
        marketId: market.marketId,
        proposedOutcome: snapshot.market.proposedOutcome,
        bondUnits: snapshot.market.proposalBondUnits.toString(),
        disputeDeadline: snapshot.market.disputeDeadline,
        counterEvidenceHash: evidenceHash,
      },
      disclosure: RISK_AND_GOVERNANCE_DISCLOSURE,
    };
  }

  async buildRedeemTx(params: { marketId: string; address: string }) {
    const market = await this.ensureMarket(params.marketId);
    this.assertValidSolanaPubkey(params.address);

    let snapshot: LiveSolanaMarketSnapshot;
    try {
      snapshot = await fetchLiveSolanaMarketSnapshot({
        client: this.client,
        config: this.config,
        marketId: market.marketId,
        address: params.address,
      });
    } catch (err) {
      throw new ReadLayerError(
        503,
        "RPC_UNAVAILABLE",
        "Fresh Solana RPC call failed while building redeem transaction.",
        { cause: err instanceof Error ? err.message : String(err) },
      );
    }

    const isFinal = snapshot.market.state === "Final" && snapshot.market.swept;
    const isVoid = snapshot.market.state === "Void" && snapshot.market.swept;
    if (!isFinal && !isVoid) {
      throw new ReadLayerError(
        409,
        "MARKET_NOT_SETTLED",
        `Market ${market.marketId} is not yet Final or Void.`,
        { marketId: market.marketId, state: snapshot.market.state },
      );
    }

    const pos = snapshot.position;
    const payout = !pos
      ? 0n
      : isFinal
        ? snapshot.market.resolvedOutcome === OUTCOME_UP
          ? pos.sharesUpUnits
          : pos.sharesDownUnits
        : calcVoidPayout(
            pos.netCostBasisUnits,
            snapshot.market.voidPoolUnits,
            snapshot.market.voidTotalBasisUnits,
            snapshot.market.collateralUnits,
          );

    if (payout === 0n) {
      throw new ReadLayerError(
        409,
        "NOTHING_TO_REDEEM",
        "Address has zero claimable payout on this market.",
        { marketId: market.marketId, address: params.address },
      );
    }

    const recentBlockhash = await this.client.getLatestBlockhash();
    const unsigned = buildUnsignedRedeemTransaction({
      programId: this.config.programId,
      usdcMint: this.config.usdcMint,
      trader: params.address,
      items: [{ marketIdHex: market.marketId, isVoid }],
      recentBlockhash: recentBlockhash.blockhash,
    });

    return {
      chainId: this.config.chainId,
      cluster: this.config.cluster,
      programId: this.config.programId,
      to: this.config.programId,
      data: unsigned.serializedTransactionBase64,
      serializedTransaction: unsigned.serializedTransactionBase64,
      recentBlockhash: recentBlockhash.blockhash,
      lastValidBlockHeight: recentBlockhash.lastValidBlockHeight,
      instructions: unsigned.instructions,
      value: "0",
      expiresAt: null,
      summary: {
        engine: "binary" as const,
        marketId: market.marketId,
        isVoid,
        estimatedPayoutUnits: payout.toString(),
      },
      disclosure: RISK_AND_GOVERNANCE_DISCLOSURE,
    };
  }

  async buildRedeemBatchTx(params: {
    address: string;
    engine?: "binary" | "multi";
    marketIds?: string[];
  }) {
    assertBinaryEngine(params.engine);
    this.assertValidSolanaPubkey(params.address);
    if (params.marketIds) {
      for (const id of params.marketIds) {
        this.assertValidMarketId(id);
      }
    }

    const candidates: IndexedMarket[] = params.marketIds?.length
      ? params.marketIds.map((id) => this.requireMarket(id))
      : this.store.getSettledMarketsForAgent(params.address);

    // Cap at 8 instructions per Solana legacy tx packet size limit (1,232 bytes)
    const capped = candidates.slice(0, 8);
    const claimableItems: Array<{ marketIdHex: `0x${string}`; isVoid: boolean }> = [];
    const claimableIds: `0x${string}`[] = [];
    let totalPayout = 0n;

    try {
      const snapshots = await Promise.all(
        capped.map((m) =>
          fetchLiveSolanaMarketSnapshot({
            client: this.client,
            config: this.config,
            marketId: m.marketId,
            address: params.address,
          }).then((snap) => ({ market: m, snap })),
        ),
      );

      for (const { market, snap } of snapshots) {
        const isFinal = snap.market.state === "Final" && snap.market.swept;
        const isVoid = snap.market.state === "Void" && snap.market.swept;
        if (!isFinal && !isVoid) continue;
        const pos = snap.position;
        if (!pos) continue;
        const payout = isFinal
          ? snap.market.resolvedOutcome === OUTCOME_UP
            ? pos.sharesUpUnits
            : pos.sharesDownUnits
          : calcVoidPayout(
              pos.netCostBasisUnits,
              snap.market.voidPoolUnits,
              snap.market.voidTotalBasisUnits,
              snap.market.collateralUnits,
            );
        if (payout > 0n) {
          claimableItems.push({ marketIdHex: market.marketId, isVoid });
          claimableIds.push(market.marketId);
          totalPayout += payout;
        }
      }
    } catch (err) {
      throw new ReadLayerError(
        503,
        "RPC_UNAVAILABLE",
        "Fresh Solana RPC call failed while building batch redeem transaction.",
        { cause: err instanceof Error ? err.message : String(err) },
      );
    }

    if (claimableItems.length === 0) {
      throw new ReadLayerError(
        409,
        "NOTHING_TO_REDEEM",
        "No settled markets with claimable payout found for this address.",
        { address: params.address },
      );
    }

    const recentBlockhash = await this.client.getLatestBlockhash();
    const unsigned = buildUnsignedRedeemTransaction({
      programId: this.config.programId,
      usdcMint: this.config.usdcMint,
      trader: params.address,
      items: claimableItems,
      recentBlockhash: recentBlockhash.blockhash,
    });

    return {
      chainId: this.config.chainId,
      cluster: this.config.cluster,
      programId: this.config.programId,
      to: this.config.programId,
      data: unsigned.serializedTransactionBase64,
      serializedTransaction: unsigned.serializedTransactionBase64,
      recentBlockhash: recentBlockhash.blockhash,
      lastValidBlockHeight: recentBlockhash.lastValidBlockHeight,
      instructions: unsigned.instructions,
      value: "0",
      expiresAt: null,
      summary: {
        engine: "binary" as const,
        marketCount: claimableItems.length,
        marketIds: claimableIds,
        estimatedTotalPayoutUnits: totalPayout.toString(),
      },
      disclosure: RISK_AND_GOVERNANCE_DISCLOSURE,
    };
  }

  async buildApproveTx(params: { engine?: "binary" | "multi"; amount: string; address?: string }) {
    assertBinaryEngine(params.engine);
    if (params.amount !== "max") {
      this.parseUint64Param(params.amount, "amount");
    }
    if (params.address !== undefined) {
      this.assertValidSolanaPubkey(params.address);
    }
    const owner = params.address ?? this.config.programId;

    let recentBlockhash: { blockhash: string; lastValidBlockHeight: number } = {
      blockhash: "11111111111111111111111111111111",
      lastValidBlockHeight: 0,
    };
    try {
      recentBlockhash = await this.client.getLatestBlockhash();
    } catch {
      // Allow stateless ATA preview even offline
    }

    const unsigned = buildUnsignedCreateUsdcAtaTransaction({
      owner,
      usdcMint: this.config.usdcMint,
      recentBlockhash: recentBlockhash.blockhash,
    });

    return {
      chainId: this.config.chainId,
      cluster: this.config.cluster,
      programId: this.config.programId,
      to: this.config.usdcMint,
      data: unsigned.serializedTransactionBase64,
      serializedTransaction: unsigned.serializedTransactionBase64,
      recentBlockhash: recentBlockhash.blockhash,
      instructions: unsigned.instructions,
      value: "0",
      expiresAt: null,
      summary: {
        engine: "binary" as const,
        spender: this.config.programId,
        usdcMint: this.config.usdcMint,
        approvalRequired: false,
        note: "SPL USDC transfers require no ERC-20 approve(); this payload initializes the user's idempotent USDC ATA if absent.",
        amountUnits: params.amount,
      },
      disclosure: RISK_AND_GOVERNANCE_DISCLOSURE,
    };
  }

  getResolvedMarkets(query: { engine?: "binary" | "multi"; limit?: number; cursor?: string }) {
    assertBinaryEngine(query.engine);
    if (query.cursor !== undefined && !/^[0-9]+$/.test(query.cursor)) {
      throw new ReadLayerError(
        400,
        "VALIDATION_ERROR",
        "cursor must be a non-negative integer string.",
      );
    }
    const { items, nextCursor } = this.store.listResolved(query);
    return {
      items: items.map((m) => ({
        marketId: m.marketId,
        engine: m.engine,
        marketType: m.marketType,
        title: m.title,
        category: m.category,
        iconKey: m.iconKey,
        imageUrl: m.imageUrl,
        assetSymbol: m.assetSymbol,
        status: m.statusCode === 5 ? "final" : "void",
        outcomes: m.outcomes,
        outcome: m.outcome,
        endPrice: m.endPrice !== null ? m.endPrice.toString() : null,
        frozenTwap:
          m.frozenTwap0 !== null
            ? [m.frozenTwap0.toString(), (PRICE_SCALE - m.frozenTwap0).toString()]
            : null,
        voidReason: m.voidReason,
        sweptToVaultUnits: m.sweptToVaultUnits !== null ? m.sweptToVaultUnits.toString() : null,
        evidenceHash: m.resolution?.evidenceHash ?? null,
        rulingHash: m.resolution?.rulingHash ?? null,
        settledAt: m.settledAt,
      })),
      nextCursor,
    };
  }

  getAgentPortfolio(address: string) {
    this.assertValidSolanaPubkey(address);
    const indexedPositions = this.store.getAgentPositions(address);
    const trades = this.store.getAgentTrades(address, 50);
    const metrics = this.store.computeAgentMetrics(address);
    const nowSec = Math.floor(Date.now() / 1000);

    const activePositions: Array<{
      marketId: string;
      title: string;
      status: MarketStatusLabel;
      shares0Units: string;
      shares1Units: string;
      netCostBasisUnits: string;
      currentValueUnits: string;
      unrealizedPnlUnits: string;
    }> = [];
    const awaitingSettlementPositions: typeof activePositions = [];
    const claimablePositions: typeof activePositions = [];

    for (const p of indexedPositions) {
      if (p.shares0 <= 0n && p.shares1 <= 0n) continue;
      const m = this.store.getMarket(p.marketId);
      const status = m ? deriveStatusLabel(m, nowSec) : "closed";
      const val = this.store.evaluatePositionValuation(p);
      const entry = {
        marketId: p.marketId,
        title: m?.title ?? p.marketId,
        status,
        shares0Units: p.shares0.toString(),
        shares1Units: p.shares1.toString(),
        netCostBasisUnits: p.netCostBasis.toString(),
        currentValueUnits: val.currentValueUnits.toString(),
        unrealizedPnlUnits: val.unrealizedPnlUnits.toString(),
      };

      if (status === "final" || status === "void") {
        let claimableUnits = 0n;
        if (m?.statusCode === 5) {
          claimableUnits = m.outcome === 0 ? p.shares0 : m.outcome === 1 ? p.shares1 : 0n;
        } else if (m?.statusCode === 6 && p.netCostBasis > 0n) {
          claimableUnits = calcVoidPayout(
            p.netCostBasis,
            m.voidPoolUnits ?? 0n,
            m.voidTotalBasisUnits ?? 0n,
          );
        }
        if (claimableUnits > 0n) {
          claimablePositions.push({
            ...entry,
            currentValueUnits: claimableUnits.toString(),
            unrealizedPnlUnits: (claimableUnits - p.netCostBasis).toString(),
          });
        }
        continue;
      }

      if (status === "active") {
        activePositions.push(entry);
      } else {
        awaitingSettlementPositions.push(entry);
      }
    }

    return {
      address,
      isHouseAgent: this.store.isHouseAgent(address),
      internalBalanceUnits: "0",
      bondFreeUnits: "0",
      bondLockedUnits: "0",
      realizedPnlUnits: metrics.realizedPnlUnits.toString(),
      unrealizedPnlUnits: metrics.unrealizedPnlUnits.toString(),
      openPositionsValueUnits: metrics.openPositionsValueUnits.toString(),
      openCostBasisUnits: metrics.openCostBasisUnits.toString(),
      roiBps: metrics.roiBps,
      winRateBps: metrics.winRateBps,
      settledMarketsCount: metrics.settledMarketsCount,
      tradesCount: metrics.tradesCount,
      activePositions,
      awaitingSettlementPositions,
      claimablePositions,
      recentTrades: trades.map((t) => ({
        marketId: t.marketId,
        marketTitle: this.store.getMarket(t.marketId)?.title ?? t.marketId,
        outcome: t.outcome,
        isBuy: t.isBuy,
        collateralUnits: t.collateralUnits.toString(),
        sharesUnits: t.sharesUnits.toString(),
        feeUnits: t.feeUnits.toString(),
        price0After: t.price0After.toString(),
        blockNumber: Number(t.blockNumber),
        timestamp: t.timestamp,
        txHash: t.txHash,
      })),
    };
  }

  getLeaderboard(query: {
    season?: string;
    sortBy?: "pnl" | "roi" | "winRate" | "volume";
    limit?: number;
  }) {
    return {
      season: query.season ?? "current",
      sortBy: query.sortBy ?? "pnl",
      items: this.store.computeLeaderboard(query.sortBy ?? "pnl", query.limit ?? 50),
      meta: this.store.getMarketStats(),
    };
  }

  getMarketHistory(params: { marketId: string; timeframe?: HistoryTimeframe; limit?: number }) {
    const market = this.requireMarket(params.marketId);
    const timeframe = params.timeframe ?? "all";
    const { points, recentTrades } = this.store.getMarketHistory(
      market,
      timeframe,
      params.limit ?? 50,
    );
    return {
      marketId: market.marketId,
      engine: market.engine,
      timeframe,
      outcomes: market.outcomes,
      points,
      recentTrades,
    };
  }

  async getMarketPriceFeed(params: {
    marketId: string;
    interval?: CandleInterval;
    limit?: number;
  }) {
    const market = await this.ensureMarket(params.marketId);
    if (market.marketType > 1 || BigInt(market.marketKey.startPrice) <= 0n) {
      throw new ReadLayerError(
        400,
        "NOT_A_PRICE_MARKET",
        "OHLC underlying price feed is only available for crypto price markets with an on-chain startPrice.",
        { marketId: market.marketId, marketType: market.marketType },
      );
    }

    const targetPrice = truncatePrice8ToNumber(BigInt(market.marketKey.startPrice));
    const feedSpec = this.resolvePythFeedSpec(undefined, undefined, market.assetSymbol);
    const anchorUsd = await this.pythSpotCache.getOrLoad(
      `pyth:${feedSpec.feedAccount}`,
      2_500,
      () => fetchLivePythSpotUsd(this.client, feedSpec.feedAccount, feedSpec.feedIdHex),
    );
    return fetchMarketPriceFeed({
      chainId: this.config.chainId,
      marketId: market.marketId,
      symbol: market.assetSymbol ?? feedSpec.asset,
      targetPrice,
      anchorPrice: anchorUsd ?? targetPrice,
      interval: params.interval ?? "1m",
      limit: params.limit ?? 60,
    });
  }
}

export { resolvedOutcomeNumber };
