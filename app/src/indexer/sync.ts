import { existsSync, readFileSync } from "node:fs";
import type { AppConfig } from "../config/env.ts";
import { PRICE_SCALE, spotPricesBinary } from "../lib/math.ts";
import { computeLiveTwap0, marketStateToStatusCode, type SolanaReadClient } from "../lib/solana.ts";
import type { MarketKeyJson } from "../lib/tx-builder.ts";
import {
  accountDiscriminatorBase58,
  BORSH_CODER,
  type DecodedMarket,
  decodeMarketAccount,
  decodePositionAccount,
  normalizePythPrice8,
  OUTCOME_NONE,
} from "../solana/program.ts";
import type { EventBus } from "./event-bus.ts";
import {
  buildDefaultTitleAndRules,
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

function discriminatorHex(name: "Market" | "Position"): string {
  return Buffer.from(BORSH_CODER.accounts.accountDiscriminator(name)).toString("hex");
}

const MARKET_DISC_HEX = discriminatorHex("Market");
const POSITION_DISC_HEX = discriminatorHex("Position");

export class SolanaProgramIndexer {
  private readonly client: SolanaReadClient;
  private readonly config: AppConfig;
  private readonly store: MarketStore;
  private readonly bus: EventBus;
  private readonly metadataCatalog: Map<string, MarketMetadataOverride>;
  private timer: ReturnType<typeof setInterval> | null = null;
  private wsSubId: number | null = null;
  private syncing = false;

  constructor(params: {
    client: SolanaReadClient;
    config: AppConfig;
    store: MarketStore;
    bus: EventBus;
  }) {
    this.client = params.client;
    this.config = params.config;
    this.store = params.store;
    this.bus = params.bus;
    this.metadataCatalog = loadMetadataCatalog(params.config.marketMetadataPath);
  }

  start(): void {
    if (!this.config.indexerEnabled) return;
    if (this.timer) return;

    void this.syncOnce();
    this.timer = setInterval(() => {
      void this.syncOnce();
    }, this.config.indexerPollIntervalMs);

    try {
      this.wsSubId = this.client.onProgramAccountChange(
        this.config.programId,
        (pubkey, data, slot) => {
          this.handleAccountUpdate(pubkey, data, slot);
        },
      );
    } catch {
      // Fall back cleanly to polling when WS endpoint is unavailable
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.wsSubId !== null) {
      const id = this.wsSubId;
      this.wsSubId = null;
      void this.client.removeProgramAccountChangeListener(id).catch(() => {});
    }
  }

  private toIndexedMarket(decoded: DecodedMarket, slot: number): IndexedMarket {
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

    const override = this.metadataCatalog.get(decoded.rulesHash.toLowerCase());
    const defaults = buildDefaultTitleAndRules(marketKey);
    const category = override?.category ?? defaults.category;
    const iconKey = override?.iconKey ?? defaultIconKeyForCategory(category, marketKey.marketType);
    const spot = spotPricesBinary(decoded.reserveUpUnits, decoded.reserveDownUnits);
    const nowSec = Math.floor(Date.now() / 1000);
    const twap0 = computeLiveTwap0(decoded, nowSec);
    const statusCode = marketStateToStatusCode(decoded.state);

    const zeroPk = "11111111111111111111111111111111";
    const hasProposal = decoded.proposer !== zeroPk && decoded.proposedAt > 0;
    const resolution = hasProposal
      ? {
          status: decoded.state.toLowerCase(),
          proposer: decoded.proposer,
          proposedOutcome: decoded.proposedOutcome,
          proposalTime: decoded.proposedAt,
          disputeDeadline: decoded.disputeDeadline,
          disputer: decoded.disputer !== zeroPk ? decoded.disputer : null,
          ruling: decoded.resolvedOutcome !== OUTCOME_NONE ? decoded.resolvedOutcome : null,
          evidenceHash: decoded.evidenceHash,
          counterEvidenceHash: decoded.counterEvidenceHash || null,
          rulingHash: null,
          isFallback: decoded.isFallbackProposal,
        }
      : null;

    return {
      marketId: decoded.marketId,
      marketPda: decoded.address,
      engine: "binary",
      engineAddress: this.config.programId,
      marketType: decoded.marketType,
      title: override?.title ?? defaults.title,
      category,
      iconKey,
      imageUrl: override?.imageUrl ?? defaults.imageUrl,
      assetSymbol: override?.assetSymbol ?? defaults.assetSymbol,
      outcomes: override?.outcomes ?? defaults.outcomes,
      marketKey,
      statusCode,
      pauseTime: decoded.pauseTime,
      reservesUnits: [decoded.reserveUpUnits, decoded.reserveDownUnits],
      vaultSharesUnits: [decoded.vaultSharesUpUnits, decoded.vaultSharesDownUnits],
      collateralUnits: decoded.collateralUnits,
      feeAccUnits: decoded.feesCollectedUnits,
      volume24hUnits: decoded.volumeUnits,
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
      resolution,
      rules: override?.rules ?? defaults.rules,
      createdBlock: BigInt(slot),
      createdAt: decoded.startTime,
      settledAt: statusCode === 5 || statusCode === 6 ? decoded.twapLastTs || nowSec : null,
    };
  }

  private handleAccountUpdate(pubkey: string, data: Uint8Array, slot: number): void {
    if (data.length < 8) return;
    const discHex = Buffer.from(data.subarray(0, 8)).toString("hex");
    const nowSec = Math.floor(Date.now() / 1000);

    if (discHex === MARKET_DISC_HEX) {
      const decoded = decodeMarketAccount(pubkey, data);
      const prev = this.store.getMarket(decoded.marketId);
      const next = this.toIndexedMarket(decoded, slot);
      this.store.upsertMarket(next);

      if (!prev) {
        this.bus.emit({
          type: "market.created",
          marketId: next.marketId,
          engine: "binary",
          timestamp: nowSec,
          data: { marketId: next.marketId, marketPda: pubkey, title: next.title },
        });
      } else {
        if (
          prev.spotPrices[0] !== next.spotPrices[0] ||
          prev.collateralUnits !== next.collateralUnits
        ) {
          this.bus.emit({
            type: "price.updated",
            marketId: next.marketId,
            engine: "binary",
            timestamp: nowSec,
            data: {
              marketId: next.marketId,
              engine: "binary",
              spotPrices: [next.spotPrices[0].toString(), next.spotPrices[1].toString()],
              twapPrices: [next.twapPrices[0].toString(), next.twapPrices[1].toString()],
              collateralUnits: next.collateralUnits.toString(),
              blockNumber: slot,
            },
          });
        }
        if (prev.statusCode !== next.statusCode) {
          if (next.statusCode === 2) {
            this.bus.emit({
              type: "market.paused",
              marketId: next.marketId,
              engine: "binary",
              timestamp: nowSec,
              data: { marketId: next.marketId, engine: "binary", pauseTime: next.pauseTime },
            });
          } else if (next.statusCode === 5) {
            this.bus.emit({
              type: "market.finalized",
              marketId: next.marketId,
              engine: "binary",
              timestamp: nowSec,
              data: {
                marketId: next.marketId,
                engine: "binary",
                outcome: next.outcome,
                endPrice: next.endPrice?.toString() ?? "0",
              },
            });
          } else if (next.statusCode === 6) {
            this.bus.emit({
              type: "market.voided",
              marketId: next.marketId,
              engine: "binary",
              timestamp: nowSec,
              data: {
                marketId: next.marketId,
                engine: "binary",
                reason: next.voidReason ?? 0,
                frozenTwap: [next.twapPrices[0].toString(), next.twapPrices[1].toString()],
              },
            });
          }
        }
      }
      this.store.setLastIndexedBlock(BigInt(slot));
      return;
    }

    if (discHex === POSITION_DISC_HEX) {
      const pos = decodePositionAccount(pubkey, data);
      const market = this.store.getMarketByPda(pos.market);
      if (market) {
        this.store.upsertOnChainPosition({
          marketId: market.marketId,
          trader: pos.trader,
          shares0: pos.sharesUpUnits,
          shares1: pos.sharesDownUnits,
          netCostBasis: pos.netCostBasisUnits,
        });
      }
      this.store.setLastIndexedBlock(BigInt(slot));
    }
  }

  async syncOnce(): Promise<bigint> {
    if (this.syncing) return this.store.getLastIndexedBlock();
    this.syncing = true;
    try {
      const [slot, marketAccounts, positionAccounts] = await Promise.all([
        this.client.getSlot(),
        this.client.getProgramAccounts(this.config.programId, [
          { memcmp: { offset: 0, bytes: accountDiscriminatorBase58("Market") } },
        ]),
        this.client.getProgramAccounts(this.config.programId, [
          { memcmp: { offset: 0, bytes: accountDiscriminatorBase58("Position") } },
        ]),
      ]);

      for (const acc of marketAccounts) {
        this.handleAccountUpdate(acc.pubkey.toBase58(), acc.account.data, slot);
      }
      for (const acc of positionAccounts) {
        this.handleAccountUpdate(acc.pubkey.toBase58(), acc.account.data, slot);
      }
      this.store.setLastIndexedBlock(BigInt(slot));
      return BigInt(slot);
    } catch {
      // Gracefully keep API serving while RPC or program deployment catches up
      return this.store.getLastIndexedBlock();
    } finally {
      this.syncing = false;
    }
  }
}
