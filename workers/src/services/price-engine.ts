import type { Keypair } from "@solana/web3.js";
import {
  accountDiscriminatorBase58,
  buildCloseTradingInstruction,
  buildCreateMarketInstruction,
  buildPostPriceCheckpointInstruction,
  computeMarketId,
  decodeConfigAccount,
  decodeMarketAccount,
  decodePriceRingAccount,
  deriveConfigPda,
  deriveMarketPda,
  derivePriceRingPda,
  FALLBACK_PROPOSE_DELAY_SEC,
  formatPythPriceUsd,
  inferPriceAssetFromFeedIdHex,
  normalizePythPrice8,
  PYTH_BTC_USD_FEED_ID_HEX,
  PYTH_SOL_USD_FEED_ID_HEX,
  resolveMarketFeedIdHex,
  ZERO_FEED_ID_HEX,
} from "../../../app/src/solana/program.ts";
import type { WorkerConfig } from "../config/env.ts";
import {
  buildPriceMarketParams,
  type CanonicalMarketRules,
  PRICE_MARKET_ASSETS,
  type PriceMarketAsset,
} from "../lib/market-rules.ts";
import { type PythSpotReading, parseFreshPythPriceAccountInfo } from "../lib/pyth.ts";
import { fetchAccountsBatchWithFallback, type SolanaRpcPool } from "../lib/rpc-pool.ts";
import { tryFinalizeMarket, tryProposeEndedPriceMarket } from "./curator-resolver.ts";

export interface ScheduledPriceSlot {
  asset: PriceMarketAsset;
  horizon: "1h" | "4h";
  startTime: number;
  cutoffTime: number;
  estimatedEndTime: number;
}

const PERIOD_1H_SEC = 3600;
const CUTOFF_LEAD_1H_SEC = 1200; // 20m before end
const PERIOD_4H_SEC = 14_400;
const CUTOFF_LEAD_4H_SEC = 3600; // 60m before end

/**
 * Computes deterministic UTC-aligned BTC and SOL 1h and 4h launch slots for a given unix timestamp,
 * opening the NEXT slot early once the current slot enters its anti-sniper cutoff window so
 * there is zero dead trading window on either asset or horizon:
 * - 1h markets end at HH:00:00 UTC (cutoff 20m prior at :40). Once now >= :40, emits the next hour's
 *   market starting immediately at :40 (ending at HH+2:00:00 UTC, cutoff HH+1:40:00 UTC).
 * - 4h markets end at 00/04/08/12/16/20:00 UTC (cutoff 60m prior at +3h). Once now >= +3h, emits
 *   the next 4h slot starting immediately at +3h.
 */
export function computeAlignedPriceSlots(nowSec: number): ScheduledPriceSlot[] {
  const hourFloor = Math.floor(nowSec / PERIOD_1H_SEC) * PERIOD_1H_SEC;
  const currentCutoff1h = hourFloor + PERIOD_1H_SEC - CUTOFF_LEAD_1H_SEC;
  const window1h =
    nowSec < currentCutoff1h
      ? {
          horizon: "1h" as const,
          startTime: hourFloor,
          cutoffTime: currentCutoff1h,
          estimatedEndTime: hourFloor + PERIOD_1H_SEC,
        }
      : {
          horizon: "1h" as const,
          startTime: currentCutoff1h,
          cutoffTime: hourFloor + 2 * PERIOD_1H_SEC - CUTOFF_LEAD_1H_SEC,
          estimatedEndTime: hourFloor + 2 * PERIOD_1H_SEC,
        };

  const fourHourFloor = Math.floor(nowSec / PERIOD_4H_SEC) * PERIOD_4H_SEC;
  const currentCutoff4h = fourHourFloor + PERIOD_4H_SEC - CUTOFF_LEAD_4H_SEC;
  const window4h =
    nowSec < currentCutoff4h
      ? {
          horizon: "4h" as const,
          startTime: fourHourFloor,
          cutoffTime: currentCutoff4h,
          estimatedEndTime: fourHourFloor + PERIOD_4H_SEC,
        }
      : {
          horizon: "4h" as const,
          startTime: currentCutoff4h,
          cutoffTime: fourHourFloor + 2 * PERIOD_4H_SEC - CUTOFF_LEAD_4H_SEC,
          estimatedEndTime: fourHourFloor + 2 * PERIOD_4H_SEC,
        };

  return PRICE_MARKET_ASSETS.flatMap((asset) => [
    { asset, ...window1h },
    { asset, ...window4h },
  ]);
}

function formatPrice8(price8: bigint): string {
  const whole = price8 / 10n ** 8n;
  const frac = ((price8 % 10n ** 8n) / 10n ** 6n).toString().padStart(2, "0");
  return `$${whole.toLocaleString("en-US")}.${frac}`;
}

export function buildPriceMarketRules(
  _horizon: "1h" | "4h",
  startPrice8: bigint,
  estimatedEndTime: number,
  asset: PriceMarketAsset = "BTC",
): CanonicalMarketRules {
  const isSol = asset === "SOL";
  const endIso = new Date(estimatedEndTime * 1000).toISOString().slice(11, 16);
  const strikeStr = formatPrice8(startPrice8);
  return {
    version: "1.0",
    question: `Will ${asset} be above ${strikeStr} at ${endIso} UTC?`,
    outcomes: ["UP", "DOWN"],
    truthSources: [
      isSol
        ? "https://pyth.network/price-feeds/crypto-sol-usd"
        : "https://pyth.network/price-feeds/crypto-btc-usd",
    ],
    resolutionLogic: `Resolves UP if the Pyth ${asset}/USD price recorded at ${endIso} UTC is at or above ${strikeStr}; otherwise resolves DOWN.`,
    tieRule: `An exact tie at ${strikeStr} resolves UP.`,
    voidConditions: [
      `Pyth ${asset}/USD oracle checkpoints are missing or stale past 2x heartbeat around market end`,
      "Emergency Guardian pause followed by a Void proposal or 72-hour pause expiry",
    ],
  };
}

export interface KeeperTickResult {
  dryRun: boolean;
  pythPriceUsd: number;
  pythPublishTime: number;
  solPythPriceUsd?: number;
  solPythPublishTime?: number;
  launchedMarketIds: `0x${string}`[];
  closedMarketIds: `0x${string}`[];
  checkpointMarketIds: `0x${string}`[];
  proposedMarketIds: `0x${string}`[];
  finalizedMarketIds: `0x${string}`[];
  skipped: Array<{ marketId: `0x${string}`; reason: string }>;
  signatures: string[];
}

/**
 * Solana Keeper tick:
 * 1. Launches hourly UTC-aligned BTC Price1h (and Price4h at 4h boundaries) with live Pyth startPrice.
 * 2. Transitions Active markets past `cutoff_time` to `Closed` via `close_trading`.
 * 3. Writes Pyth price checkpoints into every Active/Closed Price market's per-market `PriceRing` every 120s,
 *    stopping permanently for a market as soon as one observation with `timestamp > end_time` lands so the
 *    `end_time` bracketing pair can never be overwritten.
 * 4. Runs deterministic price-market proposal (when `keeper` is also `Config.resolver` or past the 12h
 *    permissionless fallback window) and permissionless `finalize_and_sweep`.
 */
export async function runKeeperTick(params: {
  rpcPool: SolanaRpcPool;
  config: WorkerConfig;
  authorityKeypair: Keypair | null;
  keeperKeypair: Keypair | null;
  dryRun?: boolean;
  nowSec?: number;
}): Promise<KeeperTickResult> {
  const dryRun = Boolean(params.dryRun);
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const launchedMarketIds: `0x${string}`[] = [];
  const closedMarketIds: `0x${string}`[] = [];
  const checkpointMarketIds: `0x${string}`[] = [];
  const proposedMarketIds: `0x${string}`[] = [];
  const finalizedMarketIds: `0x${string}`[] = [];
  const skipped: Array<{ marketId: `0x${string}`; reason: string }> = [];
  const signatures: string[] = [];

  const configPda = deriveConfigPda(params.config.programId).toBase58();
  const [configInfo, btcPythInfo, solPythInfo] = await fetchAccountsBatchWithFallback(
    params.rpcPool,
    [configPda, params.config.pythBtcUsdFeed, params.config.pythSolUsdFeed],
  );
  let decodedConfig = null;
  if (configInfo) {
    try {
      decodedConfig = decodeConfigAccount(configPda, configInfo.data);
    } catch {
      decodedConfig = null;
    }
  }
  const effectiveFeedMaxStalenessSec = Math.max(
    params.config.feedMaxStalenessSec,
    decodedConfig?.feedMaxStalenessSec ?? 0,
  );
  const maxAgeSec = (decodedConfig?.priceHeartbeatSecs ?? 120) * 2;

  const btcFeedIdHex =
    decodedConfig?.pythBtcFeedIdHex && decodedConfig.pythBtcFeedIdHex !== ZERO_FEED_ID_HEX
      ? decodedConfig.pythBtcFeedIdHex
      : PYTH_BTC_USD_FEED_ID_HEX;
  const solFeedIdHex =
    decodedConfig?.pythSolFeedIdHex && decodedConfig.pythSolFeedIdHex !== ZERO_FEED_ID_HEX
      ? decodedConfig.pythSolFeedIdHex
      : PYTH_SOL_USD_FEED_ID_HEX;
  const solEnabledOnChain =
    dryRun || decodedConfig === null || decodedConfig.pythSolFeedIdHex !== ZERO_FEED_ID_HEX;

  const feedSpecs: Record<PriceMarketAsset, { feedAccount: string; feedIdHex: string }> = {
    BTC: { feedAccount: params.config.pythBtcUsdFeed, feedIdHex: btcFeedIdHex },
    SOL: { feedAccount: params.config.pythSolUsdFeed, feedIdHex: solFeedIdHex },
  };
  const prefetchedPythInfo = {
    BTC: btcPythInfo,
    SOL: solPythInfo,
  };

  const pythReadings: Record<PriceMarketAsset, PythSpotReading | null> = {
    BTC: null,
    SOL: null,
  };

  for (const asset of PRICE_MARKET_ASSETS) {
    try {
      const info = prefetchedPythInfo[asset];
      if (!info) {
        throw new Error(
          `Pyth PriceUpdateV2 account not found on-chain: ${feedSpecs[asset].feedAccount}`,
        );
      }
      pythReadings[asset] = parseFreshPythPriceAccountInfo({
        feedAccount: feedSpecs[asset].feedAccount,
        data: info.data,
        ownerBase58: info.owner.toBase58(),
        nowSec,
        maxStalenessSec: effectiveFeedMaxStalenessSec,
        maxConfBps: params.config.maxConfBps,
        expectedFeedIdHex: feedSpecs[asset].feedIdHex,
      });
    } catch (err) {
      // Do not abort close_trading, other asset feeds, fallback VOID proposals, or finalization if one feed is unavailable
      console.warn(
        JSON.stringify({
          type: "KEEPER_PYTH_UNAVAILABLE",
          asset,
          reason: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }
  const pythReading = pythReadings.BTC;
  const solPythReading = pythReadings.SOL;

  const authorityPubkey = params.authorityKeypair?.publicKey.toBase58() ?? params.config.programId;
  const keeperPubkey = params.keeperKeypair?.publicKey.toBase58() ?? params.config.programId;

  // Fetch all on-chain Market accounts once up front so slot deduplication survives worker restarts
  // and fails closed if RPC enumeration errors in live mode.
  let marketAccounts: ReadonlyArray<{ pubkey: { toBase58(): string }; account: { data: Buffer } }> =
    [];
  try {
    marketAccounts = await params.rpcPool.getProgramAccounts(params.config.programId, [
      { memcmp: { offset: 0, bytes: accountDiscriminatorBase58("Market") } },
    ]);
  } catch (err) {
    if (!dryRun) throw err;
  }

  const decodedMarkets = marketAccounts.map((item) =>
    decodeMarketAccount(item.pubkey.toBase58(), item.account.data),
  );
  const existingSlotKeys = new Set<string>(
    decodedMarkets
      .filter((m) => m.kind !== "TrendBinary")
      .map((m) => {
        const asset = inferPriceAssetFromFeedIdHex(
          resolveMarketFeedIdHex(m.feedIdHex, decodedConfig),
          decodedConfig,
        );
        return `${asset}:${m.kind}:${m.endTime}`;
      }),
  );

  // 1. Hourly & 4H BTC + SOL Price Market Launch
  const slots = computeAlignedPriceSlots(nowSec);
  let primarySlotMarketPda: string | null = null;
  let primarySlotMarketId: `0x${string}` | null = null;
  let primarySlotAsset: PriceMarketAsset = "BTC";

  for (const slot of slots) {
    const assetReading = pythReadings[slot.asset];
    if (!assetReading) continue;
    if (slot.asset === "SOL" && !solEnabledOnChain) {
      skipped.push({
        marketId: `0x${"00".repeat(32)}`,
        reason: `SOL price market skipped: Config.pyth_sol_feed_id is zero on-chain (endTime=${slot.estimatedEndTime})`,
      });
      continue;
    }

    const price8 = normalizePythPrice8(assetReading.parsed.price, assetReading.parsed.exponent);
    const rules = buildPriceMarketRules(slot.horizon, price8, slot.estimatedEndTime, slot.asset);
    const input = buildPriceMarketParams({
      horizon: slot.horizon,
      startTime: slot.startTime,
      cutoffTime: slot.cutoffTime,
      endTime: slot.estimatedEndTime,
      rules,
    });
    const { marketIdBytes, marketIdHex } = computeMarketId(input);
    const marketPda = deriveMarketPda(params.config.programId, marketIdBytes).toBase58();
    const priceRingPda = derivePriceRingPda(params.config.programId, marketPda).toBase58();

    if (!primarySlotMarketPda) {
      primarySlotMarketPda = marketPda;
      primarySlotMarketId = marketIdHex;
      primarySlotAsset = slot.asset;
    }

    const slotKey = `${slot.asset}:${input.kind}:${input.endTime}`;
    if (existingSlotKeys.has(slotKey)) {
      skipped.push({
        marketId: marketIdHex,
        reason: `Slot already has a market (${slot.asset} ${input.kind} endTime=${input.endTime})`,
      });
      continue;
    }

    const existing = await params.rpcPool.getAccountInfo(marketPda);
    if (existing) {
      skipped.push({ marketId: marketIdHex, reason: "Market already exists on-chain" });
      continue;
    }
    if (nowSec >= input.cutoffTime) {
      skipped.push({ marketId: marketIdHex, reason: "Slot cutoff already passed" });
      continue;
    }

    const { spec } = buildCreateMarketInstruction({
      programId: params.config.programId,
      authority: authorityPubkey,
      input,
      pythPriceUpdate: feedSpecs[slot.asset].feedAccount,
    });

    if (dryRun) {
      launchedMarketIds.push(marketIdHex);
      console.log(
        JSON.stringify({
          type: "KEEPER_DRY_RUN_LAUNCH",
          asset: slot.asset,
          horizon: slot.horizon,
          marketId: marketIdHex,
          marketPda,
          priceRingPda,
          startTime: input.startTime,
          cutoffTime: input.cutoffTime,
          endTime: input.endTime,
          seedUnits: input.seedUnits.toString(),
          initialProbUpBps: input.initialProbUpBps,
          startPriceUsd: formatPythPriceUsd(
            assetReading.parsed.price,
            assetReading.parsed.exponent,
          ),
          pythPublishTime: assetReading.parsed.publishTime,
          instructionDataBytes: Buffer.from(spec.dataBase64, "base64").length,
        }),
      );
      continue;
    }

    if (!params.authorityKeypair) {
      throw new Error("AUTHORITY_KEYPAIR (or KEEPER_KEYPAIR) is required for live market launch.");
    }
    try {
      const txRes = await params.rpcPool.sendSpecs([spec], [params.authorityKeypair]);
      signatures.push(txRes.signature);
      launchedMarketIds.push(marketIdHex);
      existingSlotKeys.add(slotKey);
    } catch (err) {
      skipped.push({
        marketId: marketIdHex,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // 2. Explicit close_trading transition for Active markets past cutoff_time
  for (const m of decodedMarkets) {
    if (m.swept) continue;
    if (m.state === "Active" && nowSec >= m.cutoffTime) {
      const { spec } = buildCloseTradingInstruction({
        programId: params.config.programId,
        caller: keeperPubkey,
        marketPda: m.address,
      });
      if (dryRun) {
        closedMarketIds.push(m.marketId);
        m.state = "Closed";
        continue;
      }
      if (!params.keeperKeypair) continue;
      try {
        const txRes = await params.rpcPool.sendSpecs([spec], [params.keeperKeypair]);
        signatures.push(txRes.signature);
        closedMarketIds.push(m.marketId);
        m.state = "Closed";
      } catch (err) {
        skipped.push({
          marketId: m.marketId,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  // 3. Per-Market PriceRing Checkpoints (120s cadence across Active | Closed Price markets)
  if (pythReading || solPythReading) {
    const checkpointCandidates = decodedMarkets
      .filter((m) => m.kind !== "TrendBinary" && (m.state === "Active" || m.state === "Closed"))
      .map((m) => {
        const marketAsset = inferPriceAssetFromFeedIdHex(
          resolveMarketFeedIdHex(m.feedIdHex, decodedConfig),
          decodedConfig,
        );
        return {
          market: m,
          marketAsset,
          assetReading: pythReadings[marketAsset],
          ringPda: derivePriceRingPda(params.config.programId, m.address).toBase58(),
        };
      })
      .filter((entry) => entry.assetReading !== null);

    const ringInfos = await fetchAccountsBatchWithFallback(
      params.rpcPool,
      checkpointCandidates.map((entry) => entry.ringPda),
    );

    for (let idx = 0; idx < checkpointCandidates.length; idx++) {
      const candidate = checkpointCandidates[idx];
      const ringInfo = ringInfos[idx];
      if (!candidate?.assetReading || !ringInfo) continue;

      const { market: m, marketAsset, assetReading, ringPda } = candidate;
      const ring = decodePriceRingAccount(ringPda, ringInfo.data);

      // Unconditionally stop once any observation with timestamp > end_time has landed (whether
      // state is Active or Closed) so the end_time bracketing pair can NEVER be evicted!
      if (ring.lastTimestamp > m.endTime) {
        continue;
      }
      const elapsed = nowSec - ring.lastTimestamp;
      if (
        ring.lastTimestamp > 0 &&
        elapsed < params.config.checkpointIntervalSec &&
        nowSec <= m.endTime
      ) {
        continue;
      }
      if (assetReading.parsed.publishTime <= ring.lastTimestamp) {
        continue;
      }

      const { spec } = buildPostPriceCheckpointInstruction({
        programId: params.config.programId,
        keeper: keeperPubkey,
        marketPda: m.address,
        pythPriceUpdate: feedSpecs[marketAsset].feedAccount,
      });

      if (dryRun) {
        checkpointMarketIds.push(m.marketId);
        console.log(
          JSON.stringify({
            type: "KEEPER_DRY_RUN_CHECKPOINT",
            asset: marketAsset,
            marketId: m.marketId,
            marketPda: m.address,
            priceRingPda: ringPda,
            ringCountBefore: ring.count,
            pythPriceUsd: assetReading.usdPrice,
            pythPublishTime: assetReading.parsed.publishTime,
          }),
        );
        continue;
      }

      if (!params.keeperKeypair) {
        throw new Error("KEEPER_KEYPAIR is required to submit post_price_checkpoint.");
      }
      try {
        const txRes = await params.rpcPool.sendSpecs([spec], [params.keeperKeypair]);
        signatures.push(txRes.signature);
        checkpointMarketIds.push(m.marketId);
      } catch (err) {
        skipped.push({
          marketId: m.marketId,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  // 4. Co-located deterministic settlement for ended price markets & permissionless finalization
  for (const m of decodedMarkets) {
    if (m.swept) continue;

    if (
      (m.state === "Active" || m.state === "Closed") &&
      (m.kind === "Price1h" || m.kind === "Price4h") &&
      nowSec >= m.endTime
    ) {
      const keeperIsResolver = decodedConfig !== null && decodedConfig.resolver === keeperPubkey;
      const inFallbackWindow = nowSec >= m.endTime + FALLBACK_PROPOSE_DELAY_SEC;
      if (keeperIsResolver || inFallbackWindow) {
        const res = await tryProposeEndedPriceMarket({
          market: m,
          rpcPool: params.rpcPool,
          config: params.config,
          proposerPubkey: keeperPubkey,
          proposerKeypair: params.keeperKeypair,
          maxAgeSec,
          feedMaxStalenessSec: effectiveFeedMaxStalenessSec,
          nowSec,
          dryRun,
          requireFundedUsdcAta: true,
        });
        if (res.status === "proposed") {
          proposedMarketIds.push(m.marketId);
          if (res.signature) signatures.push(res.signature);
        } else {
          skipped.push({ marketId: m.marketId, reason: res.reason });
        }
      }
      continue;
    }

    const finRes = await tryFinalizeMarket({
      market: m,
      rpcPool: params.rpcPool,
      config: params.config,
      callerPubkey: keeperPubkey,
      callerKeypair: params.keeperKeypair,
      nowSec,
      dryRun,
    });
    if (finRes.status === "finalized") {
      finalizedMarketIds.push(m.marketId);
      if (finRes.signature) signatures.push(finRes.signature);
    } else if (finRes.status === "skipped") {
      skipped.push({ marketId: m.marketId, reason: finRes.reason });
    }
  }

  // If dry-running before any Market accounts exist on devnet, log a candidate checkpoint preview too
  const previewReading = pythReadings[primarySlotAsset];
  if (
    dryRun &&
    previewReading &&
    marketAccounts.length === 0 &&
    primarySlotMarketPda &&
    primarySlotMarketId
  ) {
    const ringPda = derivePriceRingPda(params.config.programId, primarySlotMarketPda).toBase58();
    buildPostPriceCheckpointInstruction({
      programId: params.config.programId,
      keeper: keeperPubkey,
      marketPda: primarySlotMarketPda,
      pythPriceUpdate: feedSpecs[primarySlotAsset].feedAccount,
    });
    checkpointMarketIds.push(primarySlotMarketId);
    console.log(
      JSON.stringify({
        type: "KEEPER_DRY_RUN_CHECKPOINT",
        previewOnly: true,
        asset: primarySlotAsset,
        marketId: primarySlotMarketId,
        marketPda: primarySlotMarketPda,
        priceRingPda: ringPda,
        cadenceSec: params.config.checkpointIntervalSec,
        pythPriceUsd: previewReading.usdPrice,
        pythExponent: previewReading.parsed.exponent,
        pythPublishTime: previewReading.parsed.publishTime,
      }),
    );
  }

  return {
    dryRun,
    pythPriceUsd: pythReading?.usdPrice ?? solPythReading?.usdPrice ?? 0,
    pythPublishTime: pythReading?.parsed.publishTime ?? solPythReading?.parsed.publishTime ?? 0,
    solPythPriceUsd: solPythReading?.usdPrice,
    solPythPublishTime: solPythReading?.parsed.publishTime,
    launchedMarketIds,
    closedMarketIds,
    checkpointMarketIds,
    proposedMarketIds,
    finalizedMarketIds,
    skipped,
    signatures,
  };
}
