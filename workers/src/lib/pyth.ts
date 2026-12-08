import {
  type DecodedPriceCheckpoint,
  type DecodedPriceRing,
  formatPythPriceUsd,
  normalizePythPrice8,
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
 * Reads and validates a live Pyth `PriceUpdateV2` account on Solana against owner,
 * discriminator, VerificationLevel::Full, feed ID, staleness, future skew, and confidence bounds.
 */
export async function readFreshPythBtcPrice(params: {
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
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const parsed = validatePythPrice(
    parsePythPriceUpdateV2(
      info.data,
      info.owner.toBase58(),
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
