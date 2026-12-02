import type { Address, Hex, PublicClient, WalletClient } from "viem";
import { BinaryEngineAbi } from "../../../app/src/abi/BinaryEngine.ts";
import {
  createViemChainlinkReader,
  findBracketingRound,
  readFreshStartPrice,
} from "../lib/chainlink.ts";
import {
  buildPriceMarketKey,
  type CanonicalMarketRules,
  computeMarketId,
  type MarketKeyTuple,
} from "../lib/market-rules.ts";

export const MAX_LAUNCH_BATCH = 10;
export const MAX_RESOLVE_BATCH = 15;

export interface ScheduledPriceSlot {
  horizon: "1h" | "4h";
  startTime: number;
  cutoffTime: number;
  estimatedEndTime: number;
}

/**
 * Computes deterministic UTC-aligned BTC 1h and 4h launch slots for a given unix timestamp.
 * - 1h markets align to HH:00:00 UTC (cutoff +55m, end +60m)
 * - 4h markets align to 00/04/08/12/16/20:00 UTC (cutoff +3h45m, end +4h)
 */
export function computeAlignedPriceSlots(nowSec: number): ScheduledPriceSlot[] {
  const hourFloor = Math.floor(nowSec / 3600) * 3600;
  const slots: ScheduledPriceSlot[] = [
    {
      horizon: "1h",
      startTime: hourFloor,
      cutoffTime: hourFloor + 3300,
      estimatedEndTime: hourFloor + 3600,
    },
  ];

  const utcHour = new Date(hourFloor * 1000).getUTCHours();
  if (utcHour % 4 === 0) {
    slots.push({
      horizon: "4h",
      startTime: hourFloor,
      cutoffTime: hourFloor + 13_500,
      estimatedEndTime: hourFloor + 14_400,
    });
  }
  return slots;
}

function formatPrice8(price: bigint): string {
  const whole = price / 10n ** 8n;
  const frac = ((price % 10n ** 8n) / 10n ** 6n).toString().padStart(2, "0");
  return `$${whole.toLocaleString("en-US")}.${frac}`;
}

export function buildPriceMarketRules(
  horizon: "1h" | "4h",
  startPrice: bigint,
  estimatedEndTime: number,
): CanonicalMarketRules {
  const label = horizon === "1h" ? "1H" : "4H";
  const endIso = new Date(estimatedEndTime * 1000).toISOString().slice(11, 16);
  return {
    version: "1.0",
    question: `BTC/USD ${label} >= ${formatPrice8(startPrice)} at ${endIso} UTC?`,
    outcomes: ["UP", "DOWN"],
    truthSources: ["https://data.chain.link/feeds/bsc/mainnet/btc-usd"],
    resolutionLogic: `Resolves UP (outcome 0) if the bracketing Chainlink BTC/USD round at or before ${endIso} UTC has answer >= startPrice (${startPrice.toString()}); otherwise DOWN (outcome 1).`,
    tieRule: "Exact tie (endPrice == startPrice) resolves UP (outcome 0).",
    voidConditions: [
      "Chainlink feed remains stale past sourceTimeout (24h)",
      "Emergency Guardian pause followed by Rapid VOID or pause expiry",
    ],
  };
}

export interface BatchSubmitResult {
  submittedIds: Hex[];
  skippedIds: Array<{ marketId: Hex; reason: string }>;
  txHashes: Hex[];
}

/**
 * Pre-simulates a batch of MarketKeys for launchPriceMarketBatch (max 10/tx).
 * If a batch simulation reverts, isolates valid keys individually so one stale/duplicate
 * key never stalls the entire launch queue.
 */
export async function launchPriceMarketsSafe(params: {
  publicClient: PublicClient;
  walletClient: WalletClient;
  binaryEngineAddress: Address;
  keys: MarketKeyTuple[];
}): Promise<BatchSubmitResult> {
  const submittedIds: Hex[] = [];
  const skippedIds: Array<{ marketId: Hex; reason: string }> = [];
  const txHashes: Hex[] = [];
  const account = params.walletClient.account;
  if (!account) throw new Error("Keeper walletClient requires a configured account.");

  for (let i = 0; i < params.keys.length; i += MAX_LAUNCH_BATCH) {
    const chunk = params.keys.slice(i, i + MAX_LAUNCH_BATCH);
    try {
      await params.publicClient.simulateContract({
        address: params.binaryEngineAddress,
        abi: BinaryEngineAbi,
        functionName: "launchPriceMarketBatch",
        args: [chunk],
        account,
      });
      const hash = await params.walletClient.writeContract({
        address: params.binaryEngineAddress,
        abi: BinaryEngineAbi,
        functionName: "launchPriceMarketBatch",
        args: [chunk],
        account,
        chain: params.walletClient.chain,
      });
      txHashes.push(hash);
      for (const k of chunk) submittedIds.push(computeMarketId(k));
    } catch {
      // Isolate individual keys so one bad/already-launched market does not block valid keys
      const validKeys: MarketKeyTuple[] = [];
      for (const key of chunk) {
        const marketId = computeMarketId(key);
        try {
          await params.publicClient.simulateContract({
            address: params.binaryEngineAddress,
            abi: BinaryEngineAbi,
            functionName: "launchPriceMarket",
            args: [key],
            account,
          });
          validKeys.push(key);
        } catch (err) {
          skippedIds.push({
            marketId,
            reason: err instanceof Error ? err.message : String(err),
          });
        }
      }
      if (validKeys.length > 0) {
        const hash = await params.walletClient.writeContract({
          address: params.binaryEngineAddress,
          abi: BinaryEngineAbi,
          functionName: "launchPriceMarketBatch",
          args: [validKeys],
          account,
          chain: params.walletClient.chain,
        });
        txHashes.push(hash);
        for (const k of validKeys) submittedIds.push(computeMarketId(k));
      }
    }
  }

  return { submittedIds, skippedIds, txHashes };
}

/**
 * Deterministic zero-AI BTC 1h/4h price market launch tick.
 */
export async function runPriceEngineLaunchTick(params: {
  publicClient: PublicClient;
  walletClient: WalletClient;
  binaryEngineAddress: Address;
  btcUsdFeedAddress: Address;
  feedMaxStalenessSec: number;
  nowSec?: number;
}): Promise<BatchSubmitResult> {
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const reader = createViemChainlinkReader(params.publicClient, params.btcUsdFeedAddress);
  const fresh = await readFreshStartPrice(
    reader,
    BigInt(nowSec),
    BigInt(params.feedMaxStalenessSec),
  );

  const slots = computeAlignedPriceSlots(nowSec);
  const keys = slots.map((slot) =>
    buildPriceMarketKey({
      horizon: slot.horizon,
      startTime: slot.startTime,
      startPrice: fresh.answer,
      rules: buildPriceMarketRules(slot.horizon, fresh.answer, slot.estimatedEndTime),
    }),
  );

  return launchPriceMarketsSafe({
    publicClient: params.publicClient,
    walletClient: params.walletClient,
    binaryEngineAddress: params.binaryEngineAddress,
    keys,
  });
}

/**
 * Resolves ready BTC price markets via Chainlink historical bracketing + batchResolvePriceMarketAndSweep
 * (max 15 keys/tx), bisecting/isolating any market whose round is not yet finalized or stale.
 */
export async function resolveDuePriceMarketsSafe(params: {
  publicClient: PublicClient;
  walletClient: WalletClient;
  binaryEngineAddress: Address;
  btcUsdFeedAddress: Address;
  feedMaxStalenessSec: number;
  dueKeys: MarketKeyTuple[];
}): Promise<BatchSubmitResult> {
  const submittedIds: Hex[] = [];
  const skippedIds: Array<{ marketId: Hex; reason: string }> = [];
  const txHashes: Hex[] = [];
  const account = params.walletClient.account;
  if (!account) throw new Error("Keeper walletClient requires a configured account.");

  const reader = createViemChainlinkReader(params.publicClient, params.btcUsdFeedAddress);
  const ready: Array<{ key: MarketKeyTuple; roundId: bigint; isRollover: boolean }> = [];

  for (const key of params.dueKeys) {
    const marketId = computeMarketId(key);
    try {
      const bracket = await findBracketingRound(
        reader,
        BigInt(key.estimatedEndTime),
        BigInt(params.feedMaxStalenessSec),
      );
      ready.push({ key, roundId: bracket.roundId, isRollover: bracket.isRollover });
    } catch (err) {
      skippedIds.push({
        marketId,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  for (let i = 0; i < ready.length; i += MAX_RESOLVE_BATCH) {
    const chunk = ready.slice(i, i + MAX_RESOLVE_BATCH);
    const keys = chunk.map((c) => c.key);
    const roundIds = chunk.map((c) => c.roundId);
    const isRollovers = chunk.map((c) => c.isRollover);

    try {
      await params.publicClient.simulateContract({
        address: params.binaryEngineAddress,
        abi: BinaryEngineAbi,
        functionName: "batchResolvePriceMarketAndSweep",
        args: [keys, roundIds, isRollovers],
        account,
      });
      const hash = await params.walletClient.writeContract({
        address: params.binaryEngineAddress,
        abi: BinaryEngineAbi,
        functionName: "batchResolvePriceMarketAndSweep",
        args: [keys, roundIds, isRollovers],
        account,
        chain: params.walletClient.chain,
      });
      txHashes.push(hash);
      for (const item of chunk) submittedIds.push(computeMarketId(item.key));
    } catch {
      for (const item of chunk) {
        const marketId = computeMarketId(item.key);
        try {
          await params.publicClient.simulateContract({
            address: params.binaryEngineAddress,
            abi: BinaryEngineAbi,
            functionName: "resolvePriceMarketAndSweep",
            args: [item.key, item.roundId, item.isRollover],
            account,
          });
          const hash = await params.walletClient.writeContract({
            address: params.binaryEngineAddress,
            abi: BinaryEngineAbi,
            functionName: "resolvePriceMarketAndSweep",
            args: [item.key, item.roundId, item.isRollover],
            account,
            chain: params.walletClient.chain,
          });
          txHashes.push(hash);
          submittedIds.push(marketId);
        } catch (err) {
          skippedIds.push({
            marketId,
            reason: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }
  }

  return { submittedIds, skippedIds, txHashes };
}
