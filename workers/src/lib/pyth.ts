import {
  type DecodedMarket,
  type DecodedPriceCheckpoint,
  type DecodedPriceRing,
  FALLBACK_PROPOSE_DELAY_SEC,
  formatPythPriceUsd,
  normalizePythPrice8,
  OUTCOME_DOWN,
  OUTCOME_UP,
  OUTCOME_VOID,
  type ParsedPythPrice,
  PRICE_RING_SIZE,
  PYTH_BTC_USD_FEED_ID_HEX,
  parsePythPriceUpdateV2,
  validatePythPrice,
} from "../../../app/src/solana/program.ts";
import type { SolanaRpcPool } from "./rpc-pool.ts";

export interface PythSpotReading {
  parsed: ParsedPythPrice;
  usdPrice: number;
  price8: bigint;
}

export interface BracketingCheckpointPair {
  prev: DecodedPriceCheckpoint;
  next: DecodedPriceCheckpoint;
}

/**
 * Parses and validates an already-fetched Pyth `PriceUpdateV2` AccountInfo without making an extra RPC call.
 */
export function parseFreshPythPriceAccountInfo(params: {
  feedAccount: string;
  data: Uint8Array | Buffer;
  ownerBase58: string;
  nowSec?: number;
  maxStalenessSec: number;
  maxConfBps: number;
  expectedFeedIdHex?: string;
}): PythSpotReading {
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const parsed = validatePythPrice(
    parsePythPriceUpdateV2(
      params.data,
      params.ownerBase58,
      params.expectedFeedIdHex ?? PYTH_BTC_USD_FEED_ID_HEX,
    ),
    nowSec,
    params.maxStalenessSec,
    params.maxConfBps,
  );
  return {
    parsed,
    usdPrice: formatPythPriceUsd(parsed.price, parsed.exponent),
    price8: normalizePythPrice8(parsed.price, parsed.exponent),
  };
}

/**
 * Reads and validates a live Pyth `PriceUpdateV2` account on Solana against owner,
 * discriminator, VerificationLevel::Full, feed ID, staleness, future skew, and confidence bounds.
 */
export async function readFreshPythPrice(params: {
  rpcPool: SolanaRpcPool;
  feedAccount: string;
  nowSec?: number;
  maxStalenessSec: number;
  maxConfBps: number;
  expectedFeedIdHex?: string;
}): Promise<PythSpotReading> {
  const info = await params.rpcPool.getAccountInfo(params.feedAccount);
  if (!info) {
    throw new Error(`Pyth PriceUpdateV2 account not found on-chain: ${params.feedAccount}`);
  }
  return parseFreshPythPriceAccountInfo({
    feedAccount: params.feedAccount,
    data: info.data,
    ownerBase58: info.owner.toBase58(),
    nowSec: params.nowSec,
    maxStalenessSec: params.maxStalenessSec,
    maxConfBps: params.maxConfBps,
    expectedFeedIdHex: params.expectedFeedIdHex,
  });
}

/**
 * Backward-compatible alias for reading the BTC/USD Pyth `PriceUpdateV2` account.
 */
export async function readFreshPythBtcPrice(params: {
  rpcPool: SolanaRpcPool;
  feedAccount: string;
  nowSec?: number;
  maxStalenessSec: number;
  maxConfBps: number;
  expectedFeedIdHex?: string;
}): Promise<PythSpotReading> {
  return readFreshPythPrice(params);
}

/**
 * Exact TypeScript port of `PriceRing::find_bracketing` in `program/.../src/state.rs`.
 * Returns the chronological adjacent pair `(prev, next)` where `prev.timestamp <= endTime < next.timestamp`,
 * enforcing `endTime - prev.timestamp <= 2 * priceHeartbeatSecs` and matching `startPriceExpo`.
 */
export function findBracketingCheckpoint(
  ring: DecodedPriceRing,
  endTime: number,
  maxAgeSec: number,
  expectedExpo?: number,
): BracketingCheckpointPair {
  const count = Math.min(ring.count, PRICE_RING_SIZE);
  if (count < 2) {
    throw new Error(`PriceCheckpointNotBracketing: ring has only ${count} checkpoints.`);
  }
  const start = count < PRICE_RING_SIZE ? 0 : ring.head % PRICE_RING_SIZE;

  for (let offset = 0; offset < count - 1; offset++) {
    const prev = ring.checkpoints[(start + offset) % PRICE_RING_SIZE];
    const next = ring.checkpoints[(start + offset + 1) % PRICE_RING_SIZE];
    if (!prev || !next) continue;
    if (prev.timestamp <= endTime && next.timestamp > endTime) {
      const age = endTime - prev.timestamp;
      if (age < 0 || age > maxAgeSec) {
        throw new Error(
          `PythPriceStale: bracketing checkpoint age=${age}s exceeds maxAge=${maxAgeSec}s.`,
        );
      }
      if (prev.price <= 0n) {
        throw new Error(`PythInvalidPrice: prev.price=${prev.price}`);
      }
      if (expectedExpo !== undefined && prev.expo !== expectedExpo) {
        throw new Error(
          `PythInvalidPrice: expo ${prev.expo} != market startPriceExpo ${expectedExpo}`,
        );
      }
      return { prev, next };
    }
  }

  throw new Error(`PriceCheckpointNotBracketing: no checkpoint pair brackets endTime=${endTime}.`);
}

export type PriceMarketResolutionDecision =
  | {
      action: "propose";
      outcome: 0 | 1 | 2;
      includePriceRing: boolean;
      endPrice: bigint;
      evidenceHash: string;
      isVoidFallback: boolean;
      reason?: string;
    }
  | {
      action: "wait";
      reason: string;
    };

/**
 * Evaluates an ended `Price1h` / `Price4h` market (`nowSec >= market.endTime`):
 * - Proposes `OUTCOME_UP` (`0`) or `OUTCOME_DOWN` (`1`) with `includePriceRing = true` when a valid
 *   `(prev, next)` bracketing pair exists around `market.endTime` within `2 * priceHeartbeatSecs`.
 * - Waits briefly right after `endTime` when a fresh `prev <= endTime` is present and only the
 *   post-`endTime` (`next`) checkpoint has not landed yet.
 * - Falls back automatically to `OUTCOME_VOID` (`2`) (`includePriceRing = false`) whenever a valid
 *   bracketing pair is permanently impossible (e.g. `ring.lastTimestamp > endTime` without a valid
 *   bracketing pair, pre-`endTime` staleness window expired with no fresh `prev`, missing ring, or
 *   post-`endTime` checkpoint timeout reached), guaranteeing no market can ever stay stuck `"closed"`.
 */
export function evaluatePriceMarketResolution(params: {
  market: Pick<DecodedMarket, "endTime" | "startPrice" | "startPriceExpo" | "sourceTimeout">;
  ring: DecodedPriceRing | null;
  nowSec: number;
  maxAgeSec: number;
  feedMaxStalenessSec: number;
}): PriceMarketResolutionDecision {
  const { market, ring, nowSec, maxAgeSec, feedMaxStalenessSec } = params;

  if (!ring) {
    return {
      action: "propose",
      outcome: OUTCOME_VOID,
      includePriceRing: false,
      endPrice: 0n,
      evidenceHash: `void:missing_price_ring:${market.endTime}`,
      isVoidFallback: true,
      reason: "Missing per-market PriceRing account",
    };
  }

  try {
    const { prev } = findBracketingCheckpoint(
      ring,
      market.endTime,
      maxAgeSec,
      market.startPriceExpo,
    );
    const outcome: 0 | 1 = prev.price >= market.startPrice ? OUTCOME_UP : OUTCOME_DOWN;
    return {
      action: "propose",
      outcome,
      includePriceRing: true,
      endPrice: prev.price,
      evidenceHash: `pyth:${prev.timestamp}:${prev.price.toString()}`,
      isVoidFallback: false,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);

    const postEndAlreadyLanded = ring.count > 0 && ring.lastTimestamp > market.endTime;
    const hasFreshPreEndCandidate =
      ring.count > 0 &&
      ring.lastTimestamp <= market.endTime &&
      market.endTime - ring.lastTimestamp <= maxAgeSec;
    const preEndWindowExpired =
      !hasFreshPreEndCandidate &&
      nowSec > market.endTime + Math.max(feedMaxStalenessSec, maxAgeSec);

    const fallbackTimeoutSec =
      market.sourceTimeout > 0
        ? Math.min(FALLBACK_PROPOSE_DELAY_SEC, market.sourceTimeout)
        : FALLBACK_PROPOSE_DELAY_SEC;
    const postEndTimedOut = nowSec >= market.endTime + fallbackTimeoutSec;

    if (postEndAlreadyLanded || preEndWindowExpired || postEndTimedOut) {
      const tag =
        postEndTimedOut && !postEndAlreadyLanded && !preEndWindowExpired
          ? "pyth_timeout"
          : "pyth_unbracketable";
      return {
        action: "propose",
        outcome: OUTCOME_VOID,
        includePriceRing: false,
        endPrice: 0n,
        evidenceHash: `void:${tag}:${market.endTime}`,
        isVoidFallback: true,
        reason,
      };
    }

    return {
      action: "wait",
      reason: `Awaiting post-endTime Pyth checkpoint to complete bracketing pair (${reason})`,
    };
  }
}
