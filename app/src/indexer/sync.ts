import { existsSync, readFileSync, statSync } from "node:fs";
import type { PublicKey } from "@solana/web3.js";
import type { AppConfig } from "../config/env.ts";
import { PRICE_SCALE, spotPricesBinary } from "../lib/math.ts";
import { computeLiveTwap0, marketStateToStatusCode, type SolanaReadClient } from "../lib/solana.ts";
import type { MarketKeyJson } from "../lib/tx-builder.ts";
import {
  ARBITER_TIMEOUT_SEC,
  accountDiscriminatorBase58,
  BORSH_CODER,
  bytesToHex,
  type DecodedMarket,
  decodeMarketAccount,
  decodePositionAccount,
  deriveMarketPda,
  deriveVaultPda,
  normalizePythPrice8,
  OUTCOME_NONE,
} from "../solana/program.ts";
import type { EventBus } from "./event-bus.ts";
import { IndexerPersistence } from "./persistence.ts";
import {
  buildDefaultTitleAndRules,
  DEFAULT_TREND_METADATA_CATALOG,
  defaultIconKeyForCategory,
  type IndexedMarket,
  type IndexedRedemption,
  type IndexedResolution,
  type IndexedTrade,
  type MarketMetadataOverride,
  type MarketRulesJson,
  type MarketStore,
} from "./store.ts";

const ZERO_PUBKEY = "11111111111111111111111111111111";

export function buildIndexedResolution(decoded: DecodedMarket): IndexedResolution | null {
  const hasProposal =
    Boolean(decoded.proposer) && decoded.proposer !== ZERO_PUBKEY && decoded.proposedAt > 0;
  if (!hasProposal) return null;
  const disputeTime = decoded.disputeTime > 0 ? decoded.disputeTime : null;
  return {
    status: decoded.state.toLowerCase(),
    proposer: decoded.proposer,
    proposedOutcome: decoded.proposedOutcome,
    proposalTime: decoded.proposedAt,
    disputeDeadline: decoded.disputeDeadline,
    disputer: decoded.disputer && decoded.disputer !== ZERO_PUBKEY ? decoded.disputer : null,
    disputeTime,
    arbiterDeadline: disputeTime !== null ? disputeTime + ARBITER_TIMEOUT_SEC : null,
    arbitrated: Boolean(decoded.arbitrated),
    arbiter: decoded.arbiter && decoded.arbiter !== ZERO_PUBKEY ? decoded.arbiter : null,
    proposalBondUnits: (decoded.proposalBondUnits ?? 0n).toString(),
    disputeBondUnits: (decoded.disputeBondUnits ?? 0n).toString(),
    ruling: decoded.resolvedOutcome !== OUTCOME_NONE ? decoded.resolvedOutcome : null,
    evidenceHash: decoded.evidenceHash,
    counterEvidenceHash: decoded.counterEvidenceHash || null,
    rulingHash: null,
    isFallback: decoded.isFallbackProposal,
  };
}

function toBigIntField(v: unknown): bigint {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(Math.trunc(v));
  if (v && typeof (v as { toString(): string }).toString === "function") {
    return BigInt((v as { toString(): string }).toString());
  }
  return 0n;
}

function toNumberField(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "bigint") return Number(v);
  if (v && typeof (v as { toString(): string }).toString === "function") {
    return Number((v as { toString(): string }).toString());
  }
  return 0;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function discriminatorHex(name: "Market" | "Position"): string {
  return Buffer.from(BORSH_CODER.accounts.accountDiscriminator(name)).toString("hex");
}

const MARKET_DISC_HEX = discriminatorHex("Market");
const POSITION_DISC_HEX = discriminatorHex("Position");

function sanitizeRulesText(text: string): string {
  return text
    .replace(/\bChainlink\b/gi, "Pyth")
    .replace(/\s*\(outcome [012]\)/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function sanitizeMarketRules(rules: MarketRulesJson): MarketRulesJson {
  return {
    ...rules,
    question: sanitizeRulesText(rules.question),
    truthSources: rules.truthSources.map((src) =>
      src.toLowerCase().includes("chainlink") || src.toLowerCase().includes("data.chain.link")
        ? "https://pyth.network/price-feeds/crypto-btc-usd"
        : src,
    ),
    resolutionLogic: sanitizeRulesText(rules.resolutionLogic),
    tieRule: sanitizeRulesText(rules.tieRule),
    voidConditions: rules.voidConditions.map((cond) => sanitizeRulesText(cond)),
  };
}

export class SolanaProgramIndexer {
  private readonly client: SolanaReadClient;
  private readonly config: AppConfig;
  private readonly store: MarketStore;
  private readonly bus: EventBus;
  private readonly persistence: IndexerPersistence;
  private readonly metadataCatalog: Map<string, MarketMetadataOverride>;
  private readonly processedSignatures: Set<string>;
  private readonly seenInitialSyncSigs = new Set<string>();
  private backfillComplete: boolean;
  private metadataFileMtimeMs = -1;
  private timer: ReturnType<typeof setInterval> | null = null;
  private wsSubId: number | null = null;
  private syncing = false;
  private syncingVaultTxs = false;
  private lastVaultDigest = "";
  private lastVaultSyncAtMs = 0;

  constructor(params: {
    client: SolanaReadClient;
    config: AppConfig;
    store: MarketStore;
    bus: EventBus;
    persistence?: IndexerPersistence;
  }) {
    this.client = params.client;
    this.config = params.config;
    this.store = params.store;
    this.bus = params.bus;
    this.persistence = params.persistence ?? new IndexerPersistence(params.config.indexerDbPath);
    this.metadataCatalog = new Map();
    this.processedSignatures = new Set();
    this.backfillComplete = false;

    this.loadAllMetadataSources();
    this.hydrateFromPersistence();
  }

  getPersistence(): IndexerPersistence {
    return this.persistence;
  }

  private loadAllMetadataSources(): void {
    for (const [k, v] of Object.entries(DEFAULT_TREND_METADATA_CATALOG)) {
      this.metadataCatalog.set(k.toLowerCase(), v);
    }
    for (const persisted of this.persistence.loadAllMetadata()) {
      this.metadataCatalog.set(persisted.rulesHash.toLowerCase(), persisted);
    }
    this.refreshExternalMetadataFile();
  }

  private refreshExternalMetadataFile(): boolean {
    const path = this.config.marketMetadataPath;
    if (!path || !existsSync(path)) return false;
    try {
      const mtimeMs = statSync(path).mtimeMs;
      if (mtimeMs === this.metadataFileMtimeMs) return false;
      this.metadataFileMtimeMs = mtimeMs;
      const parsed = JSON.parse(readFileSync(path, "utf8")) as Record<
        string,
        MarketMetadataOverride
      >;
      for (const [k, v] of Object.entries(parsed)) {
        if (v?.title && v?.category && Array.isArray(v.outcomes) && v.outcomes.length === 2) {
          this.metadataCatalog.set(k.toLowerCase(), v);
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  private hydrateFromPersistence(): void {
    const savedSlot = this.persistence.getMeta("last_indexed_slot");
    if (savedSlot && /^[0-9]+$/.test(savedSlot)) {
      this.store.setLastIndexedBlock(BigInt(savedSlot));
    }
    this.backfillComplete = this.persistence.getMeta("backfill_complete") === "1";

    for (const sig of this.persistence.getProcessedSignatures()) {
      this.processedSignatures.add(sig);
    }

    for (const trade of this.persistence.loadAllTrades()) {
      this.store.recordTrade(trade, { updateMarketAggregates: false });
    }
    for (const redemption of this.persistence.loadAllRedemptions()) {
      this.store.recordRedemption(redemption);
    }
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
    try {
      this.persistence.close();
    } catch {
      // Already closed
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
    const defaults = buildDefaultTitleAndRules(marketKey, decoded.feedIdHex);
    const category = override?.category ?? defaults.category;
    const iconKey =
      override?.iconKey ??
      defaultIconKeyForCategory(category, marketKey.marketType, decoded.feedIdHex);
    const spot = spotPricesBinary(decoded.reserveUpUnits, decoded.reserveDownUnits);
    const nowSec = Math.floor(Date.now() / 1000);
    const twap0 = computeLiveTwap0(decoded, nowSec);
    const statusCode = marketStateToStatusCode(decoded.state);

    const resolution = buildIndexedResolution(decoded);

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
      resolution,
      rules: sanitizeMarketRules(override?.rules ?? defaults.rules),
      createdBlock: BigInt(slot),
      createdAt: decoded.startTime,
      settledAt: statusCode === 5 || statusCode === 6 ? decoded.twapLastTs || nowSec : null,
    };
  }

  private async fetchTransactionWithRetry(signature: string) {
    if (!this.client.getTransaction) return null;
    // OrbitFlare recommends exponential backoff starting at 1s (1s -> 2s -> 4s) on 429
    const delays = [0, 1_000, 2_000, 4_000];
    for (let attempt = 0; attempt < delays.length; attempt++) {
      const waitMs = delays[attempt] ?? 0;
      if (waitMs > 0 && this.config.cluster !== "localnet") await sleep(waitMs);
      try {
        return await this.client.getTransaction(signature);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.includes("429") && attempt === delays.length - 1) {
          throw err;
        }
        if (attempt === delays.length - 1) return null;
      }
    }
    return null;
  }

  private persistVaultTransactionRecord(params: {
    signature: string;
    slot: number;
    blockTime: number | null;
    meta: { err: unknown | null; logMessages?: string[] | null } | null;
    emitLiveEvents: boolean;
  }): number {
    if (params.meta?.err !== null && params.meta?.err !== undefined) {
      this.persistence.recordTransactionEvents({
        signature: params.signature,
        slot: params.slot,
        blockTime: params.blockTime,
        trades: [],
        redemptions: [],
      });
      this.processedSignatures.add(params.signature);
      return 0;
    }

    const decoded = this.decodeEventsFromLogs({
      signature: params.signature,
      slot: params.slot,
      blockTime: params.blockTime,
      logMessages: params.meta?.logMessages ?? [],
    });

    const { insertedTrades, insertedRedemptions } = this.persistence.recordTransactionEvents({
      signature: params.signature,
      slot: params.slot,
      blockTime: params.blockTime,
      trades: decoded.trades,
      redemptions: decoded.redemptions,
    });
    this.processedSignatures.add(params.signature);

    let newlyRecordedTrades = 0;
    for (const tr of insertedTrades) {
      const added = this.store.recordTrade(tr, { updateMarketAggregates: false });
      if (added) {
        newlyRecordedTrades += 1;
        if (params.emitLiveEvents) {
          const market = this.store.getMarket(tr.marketId);
          if (market) {
            this.bus.emit({
              type: "price.updated",
              marketId: tr.marketId,
              engine: "binary",
              timestamp: tr.timestamp,
              data: {
                marketId: tr.marketId,
                engine: "binary",
                spotPrices: [market.spotPrices[0].toString(), market.spotPrices[1].toString()],
                twapPrices: [market.twapPrices[0].toString(), market.twapPrices[1].toString()],
                collateralUnits: market.collateralUnits.toString(),
                blockNumber: Number(tr.blockNumber),
              },
            });
          }
        }
      }
    }

    for (const rd of insertedRedemptions) {
      this.store.recordRedemption(rd);
    }

    return newlyRecordedTrades;
  }

  private decodeEventsFromLogs(params: {
    signature: string;
    slot: number;
    blockTime: number | null;
    logMessages: readonly string[];
  }): { trades: IndexedTrade[]; redemptions: IndexedRedemption[] } {
    const trades: IndexedTrade[] = [];
    const redemptions: IndexedRedemption[] = [];

    for (const line of params.logMessages) {
      if (!line.startsWith("Program data: ")) continue;
      const b64 = line.slice("Program data: ".length).trim();
      if (!b64) continue;
      let decoded: { name: string; data: Record<string, unknown> } | null = null;
      try {
        decoded = BORSH_CODER.events.decode(b64) as {
          name: string;
          data: Record<string, unknown>;
        } | null;
      } catch {
        decoded = null;
      }
      if (!decoded) continue;

      if (decoded.name === "TradeExecuted") {
        const d = decoded.data;
        const marketId = bytesToHex(d.market_id as number[]);
        const trader = (d.trader as PublicKey).toBase58();
        trades.push({
          marketId,
          trader,
          outcome: toNumberField(d.outcome),
          isBuy: Boolean(d.is_buy),
          collateralUnits: toBigIntField(d.collateral_amount),
          sharesUnits: toBigIntField(d.shares_amount),
          feeUnits: toBigIntField(d.fee_amount),
          price0After: toBigIntField(d.price_up_after),
          blockNumber: BigInt(params.slot),
          timestamp:
            toNumberField(d.timestamp) || params.blockTime || Math.floor(Date.now() / 1000),
          txHash: params.signature,
          seq: toBigIntField(d.seq),
        });
      } else if (decoded.name === "PositionRedeemed") {
        const d = decoded.data;
        const marketId = bytesToHex(d.market_id as number[]);
        const trader = (d.trader as PublicKey).toBase58();
        redemptions.push({
          marketId,
          trader,
          payoutUnits: toBigIntField(d.payout),
          isVoid: Boolean(d.is_void),
          blockNumber: BigInt(params.slot),
          timestamp:
            toNumberField(d.timestamp) || params.blockTime || Math.floor(Date.now() / 1000),
          txHash: params.signature,
          seq: toBigIntField(d.seq),
        });
      }
    }

    return { trades, redemptions };
  }

  /**
   * Synchronizes Anchor `TradeExecuted` & `PositionRedeemed` events from Vault PDA transactions.
   * Uses OrbitFlare's single-call `getTransactionsForAddress` (100 full txs per call) when supported
   * and falls back cleanly to archival-paced (`<= 1 RPS`) `getSignaturesForAddress` + `getTransaction`.
   */
  async syncVaultEvents(emitLiveEvents = false): Promise<number> {
    if (
      this.syncingVaultTxs ||
      typeof this.client.getSignaturesForAddress !== "function" ||
      typeof this.client.getTransaction !== "function"
    ) {
      return 0;
    }
    this.syncingVaultTxs = true;
    const archivalPaceMs = this.config.cluster === "localnet" ? 0 : 1_050;

    try {
      const vaultPda = deriveVaultPda(this.config.programId).toBase58();

      // 1. Prefer OrbitFlare's single-call `getTransactionsForAddress` to avoid N+1 archival requests
      if (typeof this.client.getTransactionsForAddress === "function") {
        try {
          const collected: Array<{
            signature: string;
            slot: number;
            blockTime: number | null;
            meta: { err: unknown | null; logMessages?: string[] | null } | null;
          }> = [];
          let paginationToken: string | undefined;
          let reachedHistoryEnd = false;
          let handledByEnriched = false;

          for (let page = 0; page < 3; page++) {
            if (page > 0 && archivalPaceMs > 0) await sleep(archivalPaceMs);
            const enriched = await this.client.getTransactionsForAddress(vaultPda, {
              paginationToken,
              limit: 100,
            });
            if (!enriched) {
              handledByEnriched = false;
              break;
            }
            handledByEnriched = true;
            if (enriched.items.length === 0) {
              reachedHistoryEnd = true;
              break;
            }
            let hitKnown = false;
            for (const row of enriched.items) {
              if (this.processedSignatures.has(row.signature)) {
                hitKnown = true;
                if (this.backfillComplete) break;
                continue;
              }
              collected.push({
                signature: row.signature,
                slot: row.slot,
                blockTime: row.blockTime ?? null,
                meta: row.meta,
              });
            }
            if ((hitKnown && this.backfillComplete) || !enriched.paginationToken) {
              if (!enriched.paginationToken) reachedHistoryEnd = true;
              break;
            }
            paginationToken = enriched.paginationToken;
          }

          if (handledByEnriched) {
            let recorded = 0;
            for (const item of collected.reverse()) {
              recorded += this.persistVaultTransactionRecord({
                signature: item.signature,
                slot: item.slot,
                blockTime: item.blockTime,
                meta: item.meta,
                emitLiveEvents,
              });
            }
            if (reachedHistoryEnd && !this.backfillComplete) {
              this.backfillComplete = true;
              this.persistence.setMeta("backfill_complete", "1");
            }
            return recorded;
          }
        } catch {
          // Fall through cleanly to standard getSignaturesForAddress + getTransaction
        }
      }

      const unseenSignatures: Array<{
        signature: string;
        slot: number;
        blockTime: number | null;
        err: unknown | null;
      }> = [];

      let before: string | undefined;
      let reachedHistoryEnd = false;
      for (let page = 0; page < 20; page++) {
        if (page > 0 && archivalPaceMs > 0) await sleep(archivalPaceMs);
        const batch = await this.client.getSignaturesForAddress(vaultPda, {
          before,
          limit: 100,
        });
        if (batch.length === 0) {
          reachedHistoryEnd = true;
          break;
        }

        let hitKnown = false;
        for (const item of batch) {
          if (this.processedSignatures.has(item.signature)) {
            hitKnown = true;
            if (this.backfillComplete) {
              break;
            }
            continue;
          }
          if (!this.seenInitialSyncSigs.has(item.signature)) {
            this.seenInitialSyncSigs.add(item.signature);
            unseenSignatures.push({
              signature: item.signature,
              slot: item.slot,
              blockTime: item.blockTime ?? null,
              err: item.err ?? null,
            });
          }
        }

        if (hitKnown && this.backfillComplete) {
          break;
        }
        if (batch.length < 100) {
          reachedHistoryEnd = true;
          break;
        }
        before = batch[batch.length - 1]?.signature;
        if (!before) break;
      }

      // Bound per-tick archival tx fetches & pace at <= 1 RPS (respects OrbitFlare 10% archival cap)
      const MAX_TXS_PER_TICK = 10;
      const hasMoreUnseen = unseenSignatures.length > MAX_TXS_PER_TICK;
      const batchToProcess = (
        hasMoreUnseen ? unseenSignatures.slice(0, MAX_TXS_PER_TICK) : unseenSignatures
      ).reverse();

      let newlyRecordedTrades = 0;
      let abortedOnRpc = false;

      for (let idx = 0; idx < batchToProcess.length; idx++) {
        const sigInfo = batchToProcess[idx];
        if (!sigInfo) continue;
        if (sigInfo.err !== null) {
          this.persistence.recordTransactionEvents({
            signature: sigInfo.signature,
            slot: sigInfo.slot,
            blockTime: sigInfo.blockTime,
            trades: [],
            redemptions: [],
          });
          this.processedSignatures.add(sigInfo.signature);
          continue;
        }

        if (idx > 0 && archivalPaceMs > 0) await sleep(archivalPaceMs);
        const tx = await this.fetchTransactionWithRetry(sigInfo.signature);
        if (!tx) {
          this.seenInitialSyncSigs.delete(sigInfo.signature);
          abortedOnRpc = true;
          break;
        }

        newlyRecordedTrades += this.persistVaultTransactionRecord({
          signature: sigInfo.signature,
          slot: tx.slot,
          blockTime: tx.blockTime ?? sigInfo.blockTime,
          meta: tx.meta,
          emitLiveEvents,
        });
      }

      if (reachedHistoryEnd && !this.backfillComplete && !hasMoreUnseen && !abortedOnRpc) {
        const allSaved = batchToProcess.every((s) => this.processedSignatures.has(s.signature));
        if (allSaved) {
          this.backfillComplete = true;
          this.persistence.setMeta("backfill_complete", "1");
        }
      }

      return newlyRecordedTrades;
    } catch {
      return 0;
    } finally {
      this.syncingVaultTxs = false;
    }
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
          } else if (next.statusCode === 3) {
            this.bus.emit({
              type: "market.proposed",
              marketId: next.marketId,
              engine: "binary",
              timestamp: nowSec,
              data: {
                marketId: next.marketId,
                engine: "binary",
                proposedOutcome: next.resolution?.proposedOutcome ?? null,
                disputeDeadline: next.resolution?.disputeDeadline ?? 0,
              },
            });
          } else if (next.statusCode === 4) {
            this.bus.emit({
              type: "market.disputed",
              marketId: next.marketId,
              engine: "binary",
              timestamp: nowSec,
              data: {
                marketId: next.marketId,
                engine: "binary",
                disputer: next.resolution?.disputer ?? null,
                arbiterDeadline: next.resolution?.arbiterDeadline ?? null,
              },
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

  async syncSingleMarketById(marketIdHex: string): Promise<IndexedMarket | null> {
    this.refreshExternalMetadataFile();
    const marketPda = deriveMarketPda(this.config.programId, marketIdHex).toBase58();
    const [slot, info] = await Promise.all([
      this.client.getSlot().catch(() => Number(this.store.getLastIndexedBlock())),
      this.client.getAccountInfo(marketPda).catch(() => null),
    ]);
    if (!info) return null;
    this.handleAccountUpdate(marketPda, info.data, slot);
    return this.store.getMarket(marketIdHex) ?? null;
  }

  async syncOnce(): Promise<bigint> {
    if (this.syncing) return this.store.getLastIndexedBlock();
    this.syncing = true;
    try {
      this.refreshExternalMetadataFile();

      const [slot, marketAccounts, positionAccounts] = await Promise.all([
        this.client.getSlot(),
        this.client.getProgramAccounts(this.config.programId, [
          { memcmp: { offset: 0, bytes: accountDiscriminatorBase58("Market") } },
        ]),
        this.client.getProgramAccounts(this.config.programId, [
          { memcmp: { offset: 0, bytes: accountDiscriminatorBase58("Position") } },
        ]),
      ]);

      const digestParts: string[] = [];
      for (const acc of marketAccounts) {
        const pubkey = acc.pubkey.toBase58();
        this.handleAccountUpdate(pubkey, acc.account.data, slot);
        if (acc.account.data.length >= 8) {
          const discHex = Buffer.from(acc.account.data.subarray(0, 8)).toString("hex");
          if (discHex === MARKET_DISC_HEX) {
            const dec = decodeMarketAccount(pubkey, acc.account.data);
            digestParts.push(
              `${dec.marketId}:${dec.volumeUnits}:${dec.collateralUnits}:${dec.state}`,
            );
          }
        }
      }
      digestParts.push(`pos:${positionAccounts.length}`);
      const vaultDigest = digestParts.join("|");
      const nowMs = Date.now();
      const shouldSyncVault =
        !this.backfillComplete ||
        vaultDigest !== this.lastVaultDigest ||
        nowMs - this.lastVaultSyncAtMs >= 60_000;

      if (shouldSyncVault) {
        this.lastVaultDigest = vaultDigest;
        this.lastVaultSyncAtMs = nowMs;
        // Synchronize historical & new TradeExecuted / PositionRedeemed events via Vault PDA
        await this.syncVaultEvents(this.backfillComplete);
      }

      const seenPositionKeys = new Set<string>();
      for (const acc of positionAccounts) {
        const pubkey = acc.pubkey.toBase58();
        if (acc.account.data.length >= 8) {
          const discHex = Buffer.from(acc.account.data.subarray(0, 8)).toString("hex");
          if (discHex === POSITION_DISC_HEX) {
            const pos = decodePositionAccount(pubkey, acc.account.data);
            const market = this.store.getMarketByPda(pos.market);
            if (market) {
              seenPositionKeys.add(`${market.marketId.toLowerCase()}:${pos.trader}`);
            }
          }
        }
        this.handleAccountUpdate(pubkey, acc.account.data, slot);
      }
      this.store.reconcileActivePositionKeys(seenPositionKeys);

      this.store.setLastIndexedBlock(BigInt(slot));
      this.persistence.setMeta("last_indexed_slot", String(slot));
      return BigInt(slot);
    } catch {
      // Gracefully keep API serving while RPC or program deployment catches up
      return this.store.getLastIndexedBlock();
    } finally {
      this.syncing = false;
    }
  }
}
