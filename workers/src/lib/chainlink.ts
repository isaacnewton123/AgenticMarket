import type { Address, PublicClient } from "viem";

/**
 * Minimal AggregatorV3Interface ABI (never uses deprecated answeredInRound for freshness).
 */
export const AggregatorV3Abi = [
  {
    type: "function",
    name: "decimals",
    inputs: [],
    outputs: [{ name: "", type: "uint8", internalType: "uint8" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "latestRoundData",
    inputs: [],
    outputs: [
      { name: "roundId", type: "uint80", internalType: "uint80" },
      { name: "answer", type: "int256", internalType: "int256" },
      { name: "startedAt", type: "uint256", internalType: "uint256" },
      { name: "updatedAt", type: "uint256", internalType: "uint256" },
      { name: "answeredInRound", type: "uint80", internalType: "uint80" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getRoundData",
    inputs: [{ name: "_roundId", type: "uint80", internalType: "uint80" }],
    outputs: [
      { name: "roundId", type: "uint80", internalType: "uint80" },
      { name: "answer", type: "int256", internalType: "int256" },
      { name: "startedAt", type: "uint256", internalType: "uint256" },
      { name: "updatedAt", type: "uint256", internalType: "uint256" },
      { name: "answeredInRound", type: "uint80", internalType: "uint80" },
    ],
    stateMutability: "view",
  },
] as const;

export interface ChainlinkRound {
  roundId: bigint;
  answer: bigint;
  startedAt: bigint;
  updatedAt: bigint;
}

export interface ChainlinkRoundReader {
  latestRoundData(): Promise<ChainlinkRound>;
  getRoundData(roundId: bigint): Promise<ChainlinkRound>;
}

export interface BracketingRoundResult {
  roundId: bigint;
  isRollover: boolean;
  answer: bigint;
  updatedAt: bigint;
  nextUpdatedAt: bigint;
}

const AGGREGATOR_MASK = (1n << 64n) - 1n;

export function packRoundId(phaseId: bigint, aggregatorRoundId: bigint): bigint {
  return (phaseId << 64n) | (aggregatorRoundId & AGGREGATOR_MASK);
}

export function unpackRoundId(roundId: bigint): { phaseId: bigint; aggregatorRoundId: bigint } {
  return {
    phaseId: roundId >> 64n,
    aggregatorRoundId: roundId & AGGREGATOR_MASK,
  };
}

export function createViemChainlinkReader(
  client: PublicClient,
  feedAddress: Address,
): ChainlinkRoundReader {
  return {
    async latestRoundData() {
      const [roundId, answer, startedAt, updatedAt] = await client.readContract({
        address: feedAddress,
        abi: AggregatorV3Abi,
        functionName: "latestRoundData",
      });
      return { roundId, answer, startedAt, updatedAt };
    },
    async getRoundData(roundId: bigint) {
      const [id, answer, startedAt, updatedAt] = await client.readContract({
        address: feedAddress,
        abi: AggregatorV3Abi,
        functionName: "getRoundData",
        args: [roundId],
      });
      return { roundId: id, answer, startedAt, updatedAt };
    },
  };
}

async function tryGetRound(
  reader: ChainlinkRoundReader,
  roundId: bigint,
): Promise<ChainlinkRound | null> {
  try {
    const r = await reader.getRoundData(roundId);
    if (r.updatedAt === 0n) return null;
    return r;
  } catch {
    return null;
  }
}

/**
 * Validates fresh startPrice matching BinaryEngine._readFreshStartPrice():
 * answer > 0, updatedAt > 0, updatedAt <= nowSec, and nowSec - updatedAt <= maxStalenessSec.
 */
export async function readFreshStartPrice(
  reader: ChainlinkRoundReader,
  nowSec: bigint,
  maxStalenessSec: bigint,
): Promise<ChainlinkRound> {
  const latest = await reader.latestRoundData();
  if (latest.answer <= 0n) {
    throw new Error(`Invalid Chainlink answer: ${latest.answer.toString()}`);
  }
  if (latest.updatedAt === 0n || latest.updatedAt > nowSec) {
    throw new Error(`Invalid Chainlink updatedAt timestamp: ${latest.updatedAt.toString()}`);
  }
  if (nowSec - latest.updatedAt > maxStalenessSec) {
    throw new Error(
      `Stale Chainlink feed: age ${nowSec - latest.updatedAt}s exceeds max staleness ${maxStalenessSec}s`,
    );
  }
  return latest;
}

/**
 * Finds the last valid aggregatorRoundId in a historical phase (whose tail is unknown)
 * via exponential probing + binary search.
 */
async function findLastValidRoundInPhase(
  reader: ChainlinkRoundReader,
  phaseId: bigint,
): Promise<ChainlinkRound | null> {
  const first = await tryGetRound(reader, packRoundId(phaseId, 1n));
  if (!first) return null;

  let lo = 1n;
  let hi = 2n;
  while (true) {
    const probe = await tryGetRound(reader, packRoundId(phaseId, hi));
    if (!probe) break;
    lo = hi;
    hi *= 2n;
    if (hi > 1n << 40n) break;
  }

  let best = first;
  if (lo > 1n) {
    const loRound = await tryGetRound(reader, packRoundId(phaseId, lo));
    if (loRound) best = loRound;
  }

  while (lo + 1n < hi) {
    const mid = (lo + hi) >> 1n;
    const midRound = await tryGetRound(reader, packRoundId(phaseId, mid));
    if (midRound) {
      lo = mid;
      best = midRound;
    } else {
      hi = mid;
    }
  }
  return best;
}

/**
 * Binary-searches a single phase [1..maxAggRound] for the largest round r with updatedAt <= endTime
 * and verifies that r + 1 has updatedAt > endTime.
 */
async function binarySearchWithinPhase(
  reader: ChainlinkRoundReader,
  phaseId: bigint,
  maxAggRound: bigint,
  endTime: bigint,
): Promise<{ target: ChainlinkRound; next: ChainlinkRound } | null> {
  let lo = 1n;
  let hi = maxAggRound;
  let best: ChainlinkRound | null = null;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1n;
    const r = await tryGetRound(reader, packRoundId(phaseId, mid));
    if (!r) {
      hi = mid - 1n;
      continue;
    }
    if (r.updatedAt <= endTime) {
      best = r;
      lo = mid + 1n;
    } else {
      hi = mid - 1n;
    }
  }

  if (!best) return null;
  const next = await tryGetRound(reader, best.roundId + 1n);
  if (!next || next.updatedAt <= endTime) return null;
  return { target: best, next };
}

/**
 * Deterministic Chainlink historical bracketing roundId finder matching BinaryEngine._resolvePriceMarket().
 * Locates (roundId, isRollover) such that:
 *   - updatedAt(roundId) <= endTime < updatedAt(nextRound)
 *   - answer > 0 and endTime - updatedAt(roundId) <= maxStalenessSec
 *   - Handles phaseId + 1 rollover when roundId + 1 reverts or returns updatedAt == 0.
 */
export async function findBracketingRound(
  reader: ChainlinkRoundReader,
  endTime: bigint,
  maxStalenessSec: bigint,
): Promise<BracketingRoundResult> {
  const latest = await reader.latestRoundData();
  if (latest.updatedAt <= endTime) {
    throw new Error(
      `End time ${endTime} is not yet bracketed (latest updatedAt=${latest.updatedAt}).`,
    );
  }

  let { phaseId, aggregatorRoundId: currentMaxAgg } = unpackRoundId(latest.roundId);

  while (phaseId >= 1n) {
    const firstOfPhase = await tryGetRound(reader, packRoundId(phaseId, 1n));
    if (!firstOfPhase) {
      phaseId -= 1n;
      currentMaxAgg = 0n;
      continue;
    }

    if (firstOfPhase.updatedAt <= endTime) {
      // Target round lives inside `phaseId`
      const maxAgg =
        currentMaxAgg > 0n
          ? currentMaxAgg
          : unpackRoundId((await findLastValidRoundInPhase(reader, phaseId))?.roundId ?? 0n)
              .aggregatorRoundId;
      const match = await binarySearchWithinPhase(reader, phaseId, maxAgg, endTime);
      if (!match) {
        throw new Error(`No bracketing round found inside phase ${phaseId} for endTime=${endTime}`);
      }
      if (match.target.answer <= 0n) {
        throw new Error(`Invalid Chainlink answer at round ${match.target.roundId}`);
      }
      if (endTime - match.target.updatedAt > maxStalenessSec) {
        throw new Error(
          `Bracketing round ${match.target.roundId} is stale (${endTime - match.target.updatedAt}s > ${maxStalenessSec}s)`,
        );
      }
      return {
        roundId: match.target.roundId,
        isRollover: false,
        answer: match.target.answer,
        updatedAt: match.target.updatedAt,
        nextUpdatedAt: match.next.updatedAt,
      };
    }

    // firstOfPhase.updatedAt > endTime: check whether phaseId - 1 rolled over directly into (phaseId, 1)
    if (phaseId === 1n) break;
    const prevPhase = phaseId - 1n;
    const prevTail = await findLastValidRoundInPhase(reader, prevPhase);
    if (!prevTail) {
      phaseId = prevPhase;
      currentMaxAgg = 0n;
      continue;
    }

    if (prevTail.updatedAt <= endTime) {
      // Exact phaseId + 1 rollover boundary!
      const samePhaseNext = await tryGetRound(reader, prevTail.roundId + 1n);
      if (samePhaseNext !== null) {
        throw new Error(
          `Expected end-of-phase at round ${prevTail.roundId}, but round+1 returned updatedAt=${samePhaseNext.updatedAt}`,
        );
      }
      if (prevTail.answer <= 0n) {
        throw new Error(`Invalid Chainlink answer at rollover round ${prevTail.roundId}`);
      }
      if (endTime - prevTail.updatedAt > maxStalenessSec) {
        throw new Error(
          `Rollover round ${prevTail.roundId} is stale (${endTime - prevTail.updatedAt}s > ${maxStalenessSec}s)`,
        );
      }
      return {
        roundId: prevTail.roundId,
        isRollover: true,
        answer: prevTail.answer,
        updatedAt: prevTail.updatedAt,
        nextUpdatedAt: firstOfPhase.updatedAt,
      };
    }

    // Both prevTail and firstOfPhase are > endTime; continue searching inside prevPhase
    phaseId = prevPhase;
    currentMaxAgg = unpackRoundId(prevTail.roundId).aggregatorRoundId;
  }

  throw new Error(`Unable to locate Chainlink bracketing round for endTime=${endTime}`);
}
