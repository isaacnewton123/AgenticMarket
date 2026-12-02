import { existsSync, readFileSync } from "node:fs";
import { decodeEventLog, type Hex, type PublicClient } from "viem";
import { BinaryEngineAbi } from "../abi/BinaryEngine.ts";
import type { AppConfig } from "../config/env.ts";
import { fromMarketKeyTuple } from "../lib/calldata.ts";
import { PRICE_SCALE } from "../lib/math.ts";
import type { EventBus } from "./event-bus.ts";
import {
  buildDefaultTitleAndRules,
  calcInitialSeedReserves,
  defaultIconKeyForCategory,
  type IndexedMarket,
  type MarketCategory,
  type MarketIconKey,
  type MarketRulesJson,
  type MarketStore,
} from "./store.ts";

interface MarketMetadataOverride {
  title: string;
  category: MarketCategory;
  iconKey?: MarketIconKey;
  imageUrl?: string;
  assetSymbol?: string;
  outcomes: [string, string];
  rules: MarketRulesJson;
}

function loadMetadataCatalog(path: string | null): Map<string, MarketMetadataOverride> {
  const map = new Map<string, MarketMetadataOverride>();
  if (!path || !existsSync(path)) return map;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Record<string, MarketMetadataOverride>;
    for (const [k, v] of Object.entries(parsed)) {
      if (v?.title && v?.category && Array.isArray(v.outcomes) && v.outcomes.length === 2) {
        map.set(k.toLowerCase(), v);
      }
    }
  } catch {
    // Ignore unreadable metadata catalog and fall back to default deterministic titles
  }
  return map;
}

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export class BinaryEngineIndexer {
  private readonly client: PublicClient;
  private readonly config: AppConfig;
  private readonly store: MarketStore;
  private readonly bus: EventBus;
  private readonly metadataCatalog: Map<string, MarketMetadataOverride>;
  private timer: ReturnType<typeof setInterval> | null = null;
  private syncing = false;
  private nextFromBlock: bigint;

  constructor(params: {
    client: PublicClient;
    config: AppConfig;
    store: MarketStore;
    bus: EventBus;
  }) {
    this.client = params.client;
    this.config = params.config;
    this.store = params.store;
    this.bus = params.bus;
    this.metadataCatalog = loadMetadataCatalog(params.config.marketMetadataPath);
    this.nextFromBlock = params.config.indexerStartBlock;
  }

  start(): void {
    if (!this.config.indexerEnabled) return;
    if (this.config.binaryEngineAddress.toLowerCase() === ZERO_ADDRESS) return;
    if (this.timer) return;

    void this.syncOnce();
    this.timer = setInterval(() => {
      void this.syncOnce();
    }, this.config.indexerPollIntervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async syncOnce(): Promise<bigint> {
    if (this.syncing) return this.store.getLastIndexedBlock();
    if (this.config.binaryEngineAddress.toLowerCase() === ZERO_ADDRESS) {
      return this.store.getLastIndexedBlock();
    }

    this.syncing = true;
    try {
      const latestBlock = await this.client.getBlockNumber({ cacheTime: 0 });
      if (latestBlock < this.nextFromBlock) {
        return this.store.getLastIndexedBlock();
      }

      const blockTimestampCache = new Map<bigint, number>();
      const resolveBlockTime = async (blockNumber: bigint | null): Promise<number> => {
        if (blockNumber === null) return Math.floor(Date.now() / 1000);
        const cached = blockTimestampCache.get(blockNumber);
        if (cached !== undefined) return cached;
        try {
          const blk = await this.client.getBlock({ blockNumber });
          const ts = Number(blk.timestamp);
          blockTimestampCache.set(blockNumber, ts);
          return ts;
        } catch {
          return Math.floor(Date.now() / 1000);
        }
      };

      // Process in chunks of up to 2,000 blocks to stay well within BSC RPC log limits
      let cursor = this.nextFromBlock;
      while (cursor <= latestBlock) {
        const toBlock = cursor + 1999n < latestBlock ? cursor + 1999n : latestBlock;
        const logs = await this.client.getLogs({
          address: this.config.binaryEngineAddress,
          fromBlock: cursor,
          toBlock,
        });

        for (const log of logs) {
          const logTs = await resolveBlockTime(log.blockNumber);
          this.processLog(log, logTs);
        }

        this.store.setLastIndexedBlock(toBlock);
        this.nextFromBlock = toBlock + 1n;
        cursor = this.nextFromBlock;
      }

      return this.store.getLastIndexedBlock();
    } finally {
      this.syncing = false;
    }
  }

  private processLog(
    log: {
      data: Hex;
      topics: readonly Hex[];
      blockNumber: bigint | null;
      transactionHash: Hex | null;
    },
    eventTimestamp?: number,
  ): void {
    if (log.topics.length === 0) return;

    let decoded: ReturnType<typeof decodeEventLog<typeof BinaryEngineAbi>>;
    try {
      decoded = decodeEventLog({
        abi: BinaryEngineAbi,
        data: log.data,
        topics: log.topics as [Hex, ...Hex[]],
      });
    } catch {
      return;
    }

    const blockNumber = log.blockNumber ?? 0n;
    const txHash = log.transactionHash ?? ("0x" as Hex);
    const nowSec = eventTimestamp ?? Math.floor(Date.now() / 1000);

    switch (decoded.eventName) {
      case "MarketCreated": {
        const { marketId, marketType, key } = decoded.args;
        const marketKey = fromMarketKeyTuple(key);
        const override = this.metadataCatalog.get(marketKey.rulesHash.toLowerCase());
        const defaults = buildDefaultTitleAndRules(marketKey);
        const title = override?.title ?? defaults.title;
        const category = override?.category ?? defaults.category;
        const outcomes = override?.outcomes ?? defaults.outcomes;
        const rules = override?.rules ?? defaults.rules;
        const iconKey =
          override?.iconKey ?? defaultIconKeyForCategory(category, Number(marketType));
        const imageUrl = override?.imageUrl ?? defaults.imageUrl;
        const assetSymbol = override?.assetSymbol ?? defaults.assetSymbol;
        const { r0, r1, v0, v1, spot } = calcInitialSeedReserves(marketKey);

        const market: IndexedMarket = {
          marketId,
          engine: "binary",
          engineAddress: this.config.binaryEngineAddress,
          marketType: Number(marketType),
          title,
          category,
          iconKey,
          imageUrl,
          assetSymbol,
          outcomes,
          marketKey,
          statusCode: 1,
          pauseTime: 0,
          reservesUnits: [r0, r1],
          vaultSharesUnits: [v0, v1],
          collateralUnits: BigInt(marketKey.seed),
          feeAccUnits: 0n,
          volume24hUnits: 0n,
          spotPrices: spot,
          twapPrices: spot,
          outcome: null,
          endPrice: null,
          frozenTwap0: null,
          voidReason: null,
          sweptToVaultUnits: null,
          resolution: null,
          rules,
          createdBlock: blockNumber,
          createdAt: marketKey.startTime,
          settledAt: null,
        };

        this.store.upsertMarket(market);
        this.bus.emit({
          type: "market.created",
          marketId,
          engine: "binary",
          timestamp: nowSec,
          data: {
            marketId,
            engine: "binary",
            marketType: market.marketType,
            title: market.title,
            cutoffTime: marketKey.cutoffTime,
            spotPrices: [spot[0].toString(), spot[1].toString()],
            seedUnits: marketKey.seed,
          },
        });
        break;
      }

      case "Trade": {
        const { marketId, trader, outcome, isBuy, collateral, shares, fee, price0After } =
          decoded.args;
        const p0 = BigInt(price0After);
        this.store.recordTrade({
          marketId,
          trader,
          outcome: Number(outcome),
          isBuy,
          collateralUnits: BigInt(collateral),
          sharesUnits: BigInt(shares),
          feeUnits: BigInt(fee),
          price0After: p0,
          blockNumber,
          timestamp: nowSec,
          txHash,
        });

        const m = this.store.getMarket(marketId);
        this.bus.emit({
          type: "price.updated",
          marketId,
          engine: "binary",
          timestamp: nowSec,
          data: {
            marketId,
            engine: "binary",
            spotPrices: [p0.toString(), (PRICE_SCALE - p0).toString()],
            twapPrices: m
              ? [m.twapPrices[0].toString(), m.twapPrices[1].toString()]
              : [p0.toString(), (PRICE_SCALE - p0).toString()],
            collateralUnits: m ? m.collateralUnits.toString() : "0",
            blockNumber: Number(blockNumber),
          },
        });
        break;
      }

      case "MarketPaused": {
        const { marketId, pauseTime } = decoded.args;
        const m = this.store.getMarket(marketId);
        if (m) {
          m.statusCode = 2;
          m.pauseTime = Number(pauseTime);
        }
        this.bus.emit({
          type: "market.paused",
          marketId,
          engine: "binary",
          timestamp: nowSec,
          data: { marketId, engine: "binary", pauseTime: Number(pauseTime) },
        });
        break;
      }

      case "OutcomeProposed": {
        const { marketId, proposer, outcome, disputeDeadline, isFallback, evidenceHash } =
          decoded.args;
        const m = this.store.getMarket(marketId);
        if (m) {
          m.statusCode = 3;
          m.resolution = {
            status: "proposed",
            proposer,
            proposedOutcome: Number(outcome),
            proposalTime: nowSec,
            disputeDeadline: Number(disputeDeadline),
            disputer: null,
            ruling: null,
            evidenceHash,
            counterEvidenceHash: null,
            rulingHash: null,
            isFallback,
          };
        }
        this.bus.emit({
          type: "market.proposed",
          marketId,
          engine: "binary",
          timestamp: nowSec,
          data: {
            marketId,
            engine: "binary",
            proposer,
            proposedOutcome: Number(outcome),
            disputeDeadline: Number(disputeDeadline),
            evidenceHash,
          },
        });
        break;
      }

      case "OutcomeDisputed": {
        const { marketId, disputer, counterEvidenceHash } = decoded.args;
        const m = this.store.getMarket(marketId);
        if (m) {
          m.statusCode = 4;
          if (m.resolution) {
            m.resolution.status = "disputed";
            m.resolution.disputer = disputer;
            m.resolution.counterEvidenceHash = counterEvidenceHash;
          }
        }
        this.bus.emit({
          type: "market.disputed",
          marketId,
          engine: "binary",
          timestamp: nowSec,
          data: { marketId, engine: "binary", disputer, disputeTime: nowSec },
        });
        break;
      }

      case "Arbitrated": {
        const { marketId, ruling, rulingHash } = decoded.args;
        const m = this.store.getMarket(marketId);
        if (m?.resolution) {
          m.resolution.ruling = Number(ruling);
          m.resolution.rulingHash = rulingHash;
        }
        break;
      }

      case "MarketFinalized": {
        const { marketId, outcome, endPrice } = decoded.args;
        const m = this.store.getMarket(marketId);
        if (m) {
          m.statusCode = 5;
          m.outcome = Number(outcome);
          m.endPrice = BigInt(endPrice);
          m.settledAt = nowSec;
          if (m.resolution) m.resolution.status = "final";
        }
        this.bus.emit({
          type: "market.finalized",
          marketId,
          engine: "binary",
          timestamp: nowSec,
          data: {
            marketId,
            engine: "binary",
            outcome: Number(outcome),
            endPrice: BigInt(endPrice).toString(),
          },
        });
        break;
      }

      case "MarketVoided": {
        const { marketId, reason, frozenTwap0 } = decoded.args;
        const twap0 = BigInt(frozenTwap0);
        const m = this.store.getMarket(marketId);
        if (m) {
          m.statusCode = 6;
          m.voidReason = Number(reason);
          m.frozenTwap0 = twap0;
          m.twapPrices = [twap0, PRICE_SCALE - twap0];
          m.settledAt = nowSec;
          if (m.resolution) m.resolution.status = "void";
        }
        this.bus.emit({
          type: "market.voided",
          marketId,
          engine: "binary",
          timestamp: nowSec,
          data: {
            marketId,
            engine: "binary",
            reason: Number(reason),
            frozenTwap: [twap0.toString(), (PRICE_SCALE - twap0).toString()],
          },
        });
        break;
      }

      case "Swept": {
        const { marketId, toVault } = decoded.args;
        const m = this.store.getMarket(marketId);
        if (m) {
          m.sweptToVaultUnits = BigInt(toVault);
        }
        break;
      }

      case "Redeemed": {
        const { marketId, trader, payout } = decoded.args;
        this.store.recordRedeem(marketId, trader, BigInt(payout));
        break;
      }

      default:
        break;
    }
  }
}
