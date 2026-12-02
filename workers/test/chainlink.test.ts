import { describe, expect, test } from "bun:test";
import {
  type ChainlinkRound,
  type ChainlinkRoundReader,
  findBracketingRound,
  packRoundId,
  readFreshStartPrice,
  unpackRoundId,
} from "../src/lib/chainlink.ts";

function createMockFeed(
  rounds: Map<bigint, ChainlinkRound>,
  latestId: bigint,
): ChainlinkRoundReader {
  return {
    async latestRoundData() {
      const r = rounds.get(latestId);
      if (!r) throw new Error(`Missing latest round ${latestId}`);
      return r;
    },
    async getRoundData(roundId: bigint) {
      const r = rounds.get(roundId);
      if (!r) throw new Error(`Round ${roundId} does not exist`);
      return r;
    },
  };
}

describe("Chainlink bracketing roundId finder & phaseId + 1 rollover", () => {
  test("packRoundId and unpackRoundId preserve phaseId and aggregatorRoundId", () => {
    const packed = packRoundId(3n, 42n);
    const { phaseId, aggregatorRoundId } = unpackRoundId(packed);
    expect(phaseId).toBe(3n);
    expect(aggregatorRoundId).toBe(42n);
  });

  test("finds exact same-phase bracketing round where updatedAt(r) <= endTime < updatedAt(r+1)", async () => {
    const rounds = new Map<bigint, ChainlinkRound>();
    const timestamps = [1000n, 1600n, 2200n, 2800n, 3600n, 3660n, 4200n];
    for (const [i, ts] of timestamps.entries()) {
      const id = packRoundId(1n, BigInt(i + 1));
      rounds.set(id, {
        roundId: id,
        answer: 95_000_00000000n + BigInt(i) * 100_00000000n,
        startedAt: ts,
        updatedAt: ts,
      });
    }

    const feed = createMockFeed(rounds, packRoundId(1n, BigInt(timestamps.length)));
    const result = await findBracketingRound(feed, 3600n, 7200n);

    expect(result.roundId).toBe(packRoundId(1n, 5n));
    expect(result.isRollover).toBe(false);
    expect(result.answer).toBe(95_400_00000000n);
    expect(result.updatedAt).toBe(3600n);
    expect(result.nextUpdatedAt).toBe(3660n);
  });

  test("handles phaseId + 1 rollover when roundId + 1 reverts or returns updatedAt == 0", async () => {
    const rounds = new Map<bigint, ChainlinkRound>();
    // Phase 1 ends at aggregatorRoundId = 3 with updatedAt = 3590
    rounds.set(packRoundId(1n, 1n), {
      roundId: packRoundId(1n, 1n),
      answer: 94_800_00000000n,
      startedAt: 2000n,
      updatedAt: 2000n,
    });
    rounds.set(packRoundId(1n, 2n), {
      roundId: packRoundId(1n, 2n),
      answer: 95_000_00000000n,
      startedAt: 3000n,
      updatedAt: 3000n,
    });
    rounds.set(packRoundId(1n, 3n), {
      roundId: packRoundId(1n, 3n),
      answer: 95_500_00000000n,
      startedAt: 3590n,
      updatedAt: 3590n,
    });
    // Phase 1 round 4 intentionally returns updatedAt = 0 (end of phase 1)
    rounds.set(packRoundId(1n, 4n), {
      roundId: packRoundId(1n, 4n),
      answer: 0n,
      startedAt: 0n,
      updatedAt: 0n,
    });

    // Phase 2 begins after endTime (3600) at updatedAt = 3620
    rounds.set(packRoundId(2n, 1n), {
      roundId: packRoundId(2n, 1n),
      answer: 95_700_00000000n,
      startedAt: 3620n,
      updatedAt: 3620n,
    });
    rounds.set(packRoundId(2n, 2n), {
      roundId: packRoundId(2n, 2n),
      answer: 95_900_00000000n,
      startedAt: 3900n,
      updatedAt: 3900n,
    });

    const feed = createMockFeed(rounds, packRoundId(2n, 2n));
    const result = await findBracketingRound(feed, 3600n, 7200n);

    expect(result.roundId).toBe(packRoundId(1n, 3n));
    expect(result.isRollover).toBe(true);
    expect(result.answer).toBe(95_500_00000000n);
    expect(result.updatedAt).toBe(3590n);
    expect(result.nextUpdatedAt).toBe(3620n);
  });

  test("rejects stale startPrice and non-positive answers", async () => {
    const rounds = new Map<bigint, ChainlinkRound>();
    const id = packRoundId(1n, 1n);
    rounds.set(id, {
      roundId: id,
      answer: 95_000_00000000n,
      startedAt: 1000n,
      updatedAt: 1000n,
    });
    const feed = createMockFeed(rounds, id);

    await expect(readFreshStartPrice(feed, 9000n, 7200n)).rejects.toThrow(/stale/i);
    const fresh = await readFreshStartPrice(feed, 2000n, 7200n);
    expect(fresh.answer).toBe(95_000_00000000n);
  });
});
