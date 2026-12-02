import type { Address, Hex, PublicClient } from "viem";
import type { AppConfig } from "../config/env.ts";
import {
  deriveStatusLabel,
  type HistoryTimeframe,
  type IndexedMarket,
  type MarketCategory,
  type MarketStatusLabel,
  type MarketStore,
} from "../indexer/store.ts";
import {
  encodeBinaryBuy,
  encodeBinaryRedeem,
  encodeBinaryRedeemBatch,
  encodeBinarySell,
  encodeUsdtApprove,
} from "../lib/calldata.ts";
import { RISK_AND_GOVERNANCE_DISCLOSURE } from "../lib/disclosures.ts";
import {
  applySlippage,
  calcVoidPayout,
  MIN_TRADE_AMOUNT,
  PRICE_SCALE,
  quoteBinaryBuy,
  quoteBinarySell,
  spotPricesBinary,
  WEI_PER_UNIT,
} from "../lib/math.ts";
import { type CandleInterval, fetchMarketPriceFeed } from "../lib/price-feed.ts";
import { fetchLiveBinarySnapshot, fetchLiveBondAccount } from "../lib/viem.ts";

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
      "MultiEngine (3-5 outcome MECE trend markets) is scheduled for V1.1 and is not yet deployed. Use engine=binary.",
      undefined,
      {
        error: "MULTI_ENGINE_NOT_DEPLOYED",
        message:
          "MultiEngine (3-5 outcome MECE trend markets) is scheduled for V1.1 and is not yet deployed. Use engine=binary.",
      },
    );
  }
}

export class ReadLayerService {
  readonly client: PublicClient;
  readonly config: AppConfig;
  readonly store: MarketStore;

  constructor(params: { client: PublicClient; config: AppConfig; store: MarketStore }) {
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
    let snapshot: Awaited<ReturnType<typeof fetchLiveBinarySnapshot>>;
    try {
      snapshot = await fetchLiveBinarySnapshot({
        client: this.client,
        config: this.config,
        key: market.marketKey,
      });
    } catch (err) {
      throw new ReadLayerError(
        503,
        "RPC_UNAVAILABLE",
        "Fresh RPC call failed while fetching live market state.",
        { cause: err instanceof Error ? err.message : String(err) },
      );
    }

    const spot = spotPricesBinary(snapshot.pool.reserve0, snapshot.pool.reserve1);
    const twap0 = snapshot.twap0;
    const nowSec = Number(snapshot.blockTimestamp);
    const liveMarket: IndexedMarket = {
      ...market,
      statusCode: snapshot.pool.status,
      pauseTime: snapshot.pool.pauseTime,
      reservesUnits: [snapshot.pool.reserve0, snapshot.pool.reserve1],
      vaultSharesUnits: [snapshot.vaultShares0, snapshot.vaultShares1],
      collateralUnits: snapshot.pool.collateral,
      feeAccUnits: snapshot.pool.feeAcc,
      spotPrices: spot,
      twapPrices: [twap0, PRICE_SCALE - twap0],
    };

    const summary = this.store.formatMarketSummary(liveMarket, nowSec);
    return {
      ...summary,
      blockNumber: Number(snapshot.blockNumber),
      currentFeeBps: Number(snapshot.currentFeeBps),
      marketKey: market.marketKey,
      reservesUnits: [snapshot.pool.reserve0.toString(), snapshot.pool.reserve1.toString()],
      vaultSharesUnits: [snapshot.vaultShares0.toString(), snapshot.vaultShares1.toString()],
      feeAccUnits: snapshot.pool.feeAcc.toString(),
      pauseTime: snapshot.pool.pauseTime,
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
    address?: Address;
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

    let snapshot: Awaited<ReturnType<typeof fetchLiveBinarySnapshot>>;
    try {
      snapshot = await fetchLiveBinarySnapshot({
        client: this.client,
        config: this.config,
        key: market.marketKey,
        address: params.address,
      });
    } catch (err) {
      throw new ReadLayerError(
        503,
        "RPC_UNAVAILABLE",
        "Fresh RPC call failed while quoting trade; stale indexer fallback is forbidden.",
        { cause: err instanceof Error ? err.message : String(err) },
      );
    }

    const nowTs = snapshot.blockTimestamp;
    const isTradingOpen = snapshot.pool.status === 1 && nowTs < BigInt(market.marketKey.cutoffTime);

    if (!isTradingOpen) {
      throw new ReadLayerError(
        409,
        "TRADING_CLOSED",
        `Market trading is closed (status=${deriveStatusLabel({ ...market, statusCode: snapshot.pool.status }, Number(nowTs))}, cutoffTime=${market.marketKey.cutoffTime}).`,
        {
          marketId: market.marketId,
          cutoffTime: market.marketKey.cutoffTime,
          blockTimestamp: Number(nowTs),
        },
      );
    }

    const side = params.side as 0 | 1;
    const heldShares = snapshot.position
      ? side === 0
        ? snapshot.position.shares0
        : snapshot.position.shares1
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
            reserve0: snapshot.pool.reserve0,
            reserve1: snapshot.pool.reserve1,
            side,
            collateralIn: inputUnits,
            marketType: market.marketKey.marketType,
            startTime: BigInt(market.marketKey.startTime),
            cutoffTime: BigInt(market.marketKey.cutoffTime),
            nowTs,
          })
        : quoteBinarySell({
            reserve0: snapshot.pool.reserve0,
            reserve1: snapshot.pool.reserve1,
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

    const maxPos = BigInt(market.marketKey.maxPosition);
    const currentBasis = snapshot.position?.netCostBasis ?? 0n;
    const remainingQuotaUnits = maxPos > currentBasis ? maxPos - currentBasis : 0n;

    const requiredWei = inputUnits * WEI_PER_UNIT;
    const engineAllowanceOk =
      params.action === "sell"
        ? true
        : snapshot.usdtAllowanceWei !== null
          ? snapshot.usdtAllowanceWei >= requiredWei
          : null;
    const usdtBalanceOk =
      params.action === "sell"
        ? true
        : snapshot.usdtBalanceWei !== null
          ? snapshot.usdtBalanceWei >= requiredWei
          : null;
    const sharesBalanceOk =
      params.action === "buy" ? true : snapshot.position !== null ? heldShares >= inputUnits : null;

    const blockingReasons: string[] = [];
    if (!minTradeOk) blockingReasons.push("BELOW_MIN_TRADE");
    if (params.action === "buy") {
      if (snapshot.agentIdVerified === false) blockingReasons.push("AGENT_NOT_VERIFIED");
      if (engineAllowanceOk === false) blockingReasons.push("INSUFFICIENT_ALLOWANCE");
      if (usdtBalanceOk === false) blockingReasons.push("INSUFFICIENT_USDT_BALANCE");
      if (inputUnits > remainingQuotaUnits) blockingReasons.push("MAX_POSITION_EXCEEDED");
    } else if (sharesBalanceOk === false) {
      blockingReasons.push("INSUFFICIENT_SHARES");
    }

    return {
      blockNumber: Number(snapshot.blockNumber),
      blockTimestamp: Number(nowTs),
      engine: "binary" as const,
      engineAddress: this.config.binaryEngineAddress,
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
        engineAllowanceOk,
        agentIdVerified: snapshot.agentIdVerified,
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
    address?: Address;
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
        "Trade amount is below MIN_TRADE_AMOUNT (1000000 units = 1 USDT) and not a fullExit sell.",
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

    const data =
      params.action === "buy"
        ? encodeBinaryBuy({
            key: q._marketKey,
            side: q.side,
            collateralIn: inputUnits,
            minSharesOut: minOutUnits,
            deadline: expiresAt,
          })
        : encodeBinarySell({
            key: q._marketKey,
            side: q.side,
            sharesIn: inputUnits,
            minCollateralOut: minOutUnits,
            deadline: expiresAt,
          });

    return {
      chainId: this.config.chainId,
      to: this.config.binaryEngineAddress,
      data,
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

  async buildRedeemTx(params: { marketId: string; address: Address }) {
    const market = this.requireMarket(params.marketId);
    let snapshot: Awaited<ReturnType<typeof fetchLiveBinarySnapshot>>;
    try {
      snapshot = await fetchLiveBinarySnapshot({
        client: this.client,
        config: this.config,
        key: market.marketKey,
        address: params.address,
      });
    } catch (err) {
      throw new ReadLayerError(
        503,
        "RPC_UNAVAILABLE",
        "Fresh RPC call failed while building redeem transaction.",
        { cause: err instanceof Error ? err.message : String(err) },
      );
    }

    const isFinal = snapshot.pool.status === 5;
    const isVoid = snapshot.pool.status === 6;
    if (!isFinal && !isVoid) {
      throw new ReadLayerError(
        409,
        "MARKET_NOT_SETTLED",
        `Market ${market.marketId} is not yet Final or Void.`,
        { marketId: market.marketId, statusCode: snapshot.pool.status },
      );
    }

    const pos = snapshot.position;
    const payout = !pos
      ? 0n
      : isFinal
        ? snapshot.pool.outcome === 0
          ? pos.shares0
          : pos.shares1
        : calcVoidPayout(pos.shares0, pos.shares1, pos.netCostBasis, snapshot.twap0);

    if (payout === 0n) {
      throw new ReadLayerError(
        409,
        "NOTHING_TO_REDEEM",
        "Address has zero claimable payout on this market.",
        { marketId: market.marketId, address: params.address },
      );
    }

    const data = encodeBinaryRedeem(market.marketKey, isVoid);
    return {
      chainId: this.config.chainId,
      to: this.config.binaryEngineAddress,
      data,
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
    address: Address;
    engine?: "binary" | "multi";
    marketIds?: string[];
  }) {
    assertBinaryEngine(params.engine);

    const candidates: IndexedMarket[] = params.marketIds?.length
      ? params.marketIds.map((id) => this.requireMarket(id))
      : this.store.getSettledMarketsForAgent(params.address);

    const capped = candidates.slice(0, 25);
    const claimableKeys: IndexedMarket["marketKey"][] = [];
    const claimableIds: Hex[] = [];
    let totalPayout = 0n;

    try {
      const snapshots = await Promise.all(
        capped.map((m) =>
          fetchLiveBinarySnapshot({
            client: this.client,
            config: this.config,
            key: m.marketKey,
            address: params.address,
          }).then((snap) => ({ market: m, snap })),
        ),
      );

      for (const { market, snap } of snapshots) {
        const isFinal = snap.pool.status === 5;
        const isVoid = snap.pool.status === 6;
        if (!isFinal && !isVoid) continue;
        const pos = snap.position;
        if (!pos) continue;
        const payout = isFinal
          ? snap.pool.outcome === 0
            ? pos.shares0
            : pos.shares1
          : calcVoidPayout(pos.shares0, pos.shares1, pos.netCostBasis, snap.twap0);
        if (payout > 0n) {
          claimableKeys.push(market.marketKey);
          claimableIds.push(market.marketId);
          totalPayout += payout;
        }
      }
    } catch (err) {
      throw new ReadLayerError(
        503,
        "RPC_UNAVAILABLE",
        "Fresh RPC call failed while building batch redeem transaction.",
        { cause: err instanceof Error ? err.message : String(err) },
      );
    }

    if (claimableKeys.length === 0) {
      throw new ReadLayerError(
        409,
        "NOTHING_TO_REDEEM",
        "No settled markets with claimable payout found for this address.",
        { address: params.address },
      );
    }

    const data = encodeBinaryRedeemBatch(claimableKeys);
    return {
      chainId: this.config.chainId,
      to: this.config.binaryEngineAddress,
      data,
      value: "0",
      expiresAt: null,
      summary: {
        engine: "binary" as const,
        marketCount: claimableKeys.length,
        marketIds: claimableIds,
        estimatedTotalPayoutUnits: totalPayout.toString(),
      },
      disclosure: RISK_AND_GOVERNANCE_DISCLOSURE,
    };
  }

  buildApproveTx(params: { engine?: "binary" | "multi"; amount: string }) {
    assertBinaryEngine(params.engine);
    const spender = this.config.binaryEngineAddress;
    const { data, amountWei } = encodeUsdtApprove(spender, params.amount);

    return {
      chainId: this.config.chainId,
      to: this.config.usdtAddress,
      data,
      value: "0",
      expiresAt: null,
      summary: {
        engine: "binary" as const,
        spender,
        amountUnits: params.amount,
        amountWei: amountWei.toString(),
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

  async getAgentPortfolio(address: Address) {
    const indexedPositions = this.store.getAgentPositions(address);
    const trades = this.store.getAgentTrades(address, 50);

    let bondFree = 0n;
    let bondLocked = 0n;
    try {
      const bond = await fetchLiveBondAccount(this.client, this.config, address);
      bondFree = bond.bondFree;
      bondLocked = bond.bondLocked;
    } catch {
      // Allow portfolio read even if RPC is offline for local unit tests
    }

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
      bondFreeUnits: bondFree.toString(),
      bondLockedUnits: bondLocked.toString(),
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

  getMarketHistory(params: { marketId: string; timeframe?: HistoryTimeframe; limit?: number }) {
    const market = this.requireMarket(params.marketId);
    const timeframe = params.timeframe ?? "all";
    const limit = params.limit ?? 50;
    const { points, recentTrades } = this.store.getMarketHistory(market, timeframe, limit);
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
    const startPriceRaw = BigInt(market.marketKey.startPrice);
    if (market.marketType > 1 || startPriceRaw <= 0n) {
      throw new ReadLayerError(
        400,
        "NOT_A_PRICE_MARKET",
        "Live token OHLC price feed is only available for crypto price markets.",
        { marketId: market.marketId, marketType: market.marketType },
      );
    }

    const targetPrice = Number(startPriceRaw) / 1e8;
    const symbol = market.assetSymbol ? `${market.assetSymbol}/USD` : "BTC/USD";
    return fetchMarketPriceFeed({
      chainId: this.config.chainId,
      marketId: market.marketId,
      symbol,
      targetPrice,
      interval: params.interval ?? "1m",
      limit: params.limit ?? 60,
    });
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
}
