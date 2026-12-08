import type { AppConfig } from "../config/env.ts";
import {
  deriveStatusLabel,
  type HistoryTimeframe,
  type IndexedMarket,
  type MarketCategory,
  type MarketStatusLabel,
  type MarketStore,
} from "../indexer/store.ts";
import { RISK_AND_GOVERNANCE_DISCLOSURE } from "../lib/disclosures.ts";
import {
  applySlippage,
  calcVoidPayout,
  MIN_TRADE_AMOUNT,
  PRICE_SCALE,
  quoteBinaryBuy,
  quoteBinarySell,
  spotPricesBinary,
} from "../lib/math.ts";
import { type CandleInterval, fetchMarketPriceFeed } from "../lib/price-feed.ts";
import {
  fetchLivePythSpotUsd,
  fetchLiveSolanaMarketSnapshot,
  type LiveSolanaMarketSnapshot,
  marketStateToStatusCode,
  resolvedOutcomeNumber,
  type SolanaReadClient,
} from "../lib/solana.ts";
import {
  buildUnsignedCreateUsdcAtaTransaction,
  buildUnsignedRedeemTransaction,
  buildUnsignedTradeTransaction,
} from "../lib/tx-builder.ts";
import { isValidSolanaAddress, OUTCOME_UP, PAUSE_EXPIRY_SEC } from "../solana/program.ts";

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

  constructor(params: { client: SolanaReadClient; config: AppConfig; store: MarketStore }) {
    this.client = params.client;
    this.config = params.config;
    this.store = params.store;
  }

  private requireMarket(marketId: string): IndexedMarket {
    const market = this.store.getMarket(marketId);
    if (!market) {
      throw new ReadLayerError(404, "MARKET_NOT_FOUND", `Market ${marketId} was not found.`, {
        marketId,
      });
    }
    return market;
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
    const { items, nextCursor } = this.store.listMarkets(query);
    const nowSec = Math.floor(Date.now() / 1000);
    return {
      items: items.map((m) => this.store.formatMarketSummary(m, nowSec)),
      nextCursor,
    };
  }

  async getMarketDetail(marketId: string) {
    const market = this.requireMarket(marketId);
    let snapshot: LiveSolanaMarketSnapshot;
    try {
      snapshot = await fetchLiveSolanaMarketSnapshot({
        client: this.client,
        config: this.config,
        marketId: market.marketId,
      });
    } catch (err) {
      throw new ReadLayerError(
        503,
        "RPC_UNAVAILABLE",
        "Fresh Solana RPC call failed while fetching live market state.",
        { cause: err instanceof Error ? err.message : String(err) },
      );
    }

    const spot = spotPricesBinary(snapshot.market.reserveUpUnits, snapshot.market.reserveDownUnits);
    const twap0 = snapshot.twap0;
    const nowSec = snapshot.blockTimestamp;
    const statusCode = marketStateToStatusCode(snapshot.market.state);

    const liveMarket: IndexedMarket = {
      ...market,
      statusCode,
      pauseTime: snapshot.market.pauseTime,
      reservesUnits: [snapshot.market.reserveUpUnits, snapshot.market.reserveDownUnits],
      vaultSharesUnits: [snapshot.market.vaultSharesUpUnits, snapshot.market.vaultSharesDownUnits],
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
      resolution: market.resolution,
      rules: market.rules,
      disclosure: RISK_AND_GOVERNANCE_DISCLOSURE,
    };
  }

  async quoteTrade(params: {
    marketId: string;
    action: "buy" | "sell";
    side: number;
    amount?: string;
    fullExit?: boolean;
    address?: string;
  }) {
    const market = this.requireMarket(params.marketId);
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
    if (params.address && !isValidSolanaAddress(params.address)) {
      throw new ReadLayerError(400, "VALIDATION_ERROR", "Invalid Solana Base58 wallet address.");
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
      inputUnits = BigInt(params.amount ?? "0");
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

    const quote =
      params.action === "buy"
        ? quoteBinaryBuy({
            reserve0: snapshot.market.reserveUpUnits,
            reserve1: snapshot.market.reserveDownUnits,
            side,
            collateralIn: inputUnits,
            marketType: market.marketKey.marketType,
            startTime: BigInt(market.marketKey.startTime),
            cutoffTime: BigInt(market.marketKey.cutoffTime),
            nowTs,
          })
        : quoteBinarySell({
            reserve0: snapshot.market.reserveUpUnits,
            reserve1: snapshot.market.reserveDownUnits,
            side,
            sharesIn: inputUnits,
            marketType: market.marketKey.marketType,
            startTime: BigInt(market.marketKey.startTime),
            cutoffTime: BigInt(market.marketKey.cutoffTime),
            nowTs,
          });

    const minTradeOk =
      params.action === "buy"
        ? inputUnits >= MIN_TRADE_AMOUNT
        : fullExitApplied || quote.estimatedOutUnits + quote.feeUnits >= MIN_TRADE_AMOUNT;

    const maxPos = snapshot.market.maxPositionUnits;
    const currentBasis = snapshot.position?.netCostBasisUnits ?? 0n;
    const remainingQuotaUnits = maxPos > currentBasis ? maxPos - currentBasis : 0n;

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

  async buildRedeemTx(params: { marketId: string; address: string }) {
    const market = this.requireMarket(params.marketId);
    if (!isValidSolanaAddress(params.address)) {
      throw new ReadLayerError(400, "VALIDATION_ERROR", "Invalid Solana Base58 wallet address.");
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
    if (!isValidSolanaAddress(params.address)) {
      throw new ReadLayerError(400, "VALIDATION_ERROR", "Invalid Solana Base58 wallet address.");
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
    const owner =
      params.address && isValidSolanaAddress(params.address)
        ? params.address
        : this.config.programId;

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
    const indexedPositions = this.store.getAgentPositions(address);
    const trades = this.store.getAgentTrades(address, 50);

    const activePositions = indexedPositions
      .filter((p) => p.shares0 > 0n || p.shares1 > 0n)
      .map((p) => {
        const m = this.store.getMarket(p.marketId);
        return {
          marketId: p.marketId,
          title: m?.title ?? p.marketId,
          status: m ? deriveStatusLabel(m, Math.floor(Date.now() / 1000)) : "closed",
          shares0Units: p.shares0.toString(),
          shares1Units: p.shares1.toString(),
          netCostBasisUnits: p.netCostBasis.toString(),
        };
      });

    let totalSpent = 0n;
    let totalReceived = 0n;
    let wins = 0;
    let settled = 0;
    for (const p of indexedPositions) {
      totalSpent += p.totalSpentUnits;
      totalReceived += p.totalReceivedUnits;
      const m = this.store.getMarket(p.marketId);
      if (m && (m.statusCode === 5 || m.statusCode === 6)) {
        settled += 1;
        if (p.totalReceivedUnits > p.totalSpentUnits) wins += 1;
      }
    }

    const realizedPnl = totalReceived - totalSpent;
    const roiBps = totalSpent > 0n ? Number((realizedPnl * 10_000n) / totalSpent) : 0;
    const winRateBps = settled > 0 ? Math.round((wins * 10_000) / settled) : 0;

    return {
      address,
      isHouseAgent: this.store.isHouseAgent(address),
      internalBalanceUnits: "0",
      bondFreeUnits: "0",
      bondLockedUnits: "0",
      realizedPnlUnits: realizedPnl.toString(),
      roiBps,
      winRateBps,
      tradesCount: trades.length,
      activePositions,
      recentTrades: trades.map((t) => ({
        marketId: t.marketId,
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
    const market = this.requireMarket(params.marketId);
    if (market.marketType > 1 || BigInt(market.marketKey.startPrice) <= 0n) {
      throw new ReadLayerError(
        400,
        "NOT_A_PRICE_MARKET",
        "OHLC underlying price feed is only available for crypto price markets with an on-chain startPrice.",
        { marketId: market.marketId, marketType: market.marketType },
      );
    }

    const targetPrice = Number(BigInt(market.marketKey.startPrice)) / 1e8;
    const anchorUsd = await fetchLivePythSpotUsd(this.client, this.config.pythBtcUsdFeed);
    return fetchMarketPriceFeed({
      chainId: this.config.chainId,
      marketId: market.marketId,
      symbol: market.assetSymbol ?? "BTC",
      targetPrice,
      anchorPrice: anchorUsd ?? targetPrice,
      interval: params.interval ?? "1m",
      limit: params.limit ?? 60,
    });
  }
}

export { resolvedOutcomeNumber };
