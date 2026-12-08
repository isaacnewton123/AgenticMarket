import { describe, expect, test } from "bun:test";
import {
  computeBondUnits,
  computeMarketId,
  type DecodedPriceCheckpoint,
  type DecodedPriceRing,
  deriveConfigPda,
  deriveMarketPda,
  derivePriceRingPda,
  PRICE_RING_SIZE,
  PYTH_BTC_USD_FEED_ID_HEX,
  PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
  PYTH_RECEIVER_PROGRAM_ID,
  parsePythPriceUpdateV2,
  validatePythPrice,
} from "../../app/src/solana/program.ts";
import { evaluatePriceMarketResolution, findBracketingCheckpoint } from "../src/lib/pyth.ts";

function buildMockPythBuffer(opts: {
  verificationTag?: number;
  feedIdHex?: string;
  price?: bigint;
  conf?: bigint;
  exponent?: number;
  publishTime?: number;
}): Buffer {
  const buf = Buffer.alloc(134);
  Buffer.from(PYTH_PRICE_UPDATE_V2_DISCRIMINATOR).copy(buf, 0);
  buf.writeUInt8(opts.verificationTag ?? 1, 40);
  const cleanFeed = (opts.feedIdHex ?? PYTH_BTC_USD_FEED_ID_HEX).replace(/^0x/, "");
  Buffer.from(cleanFeed, "hex").copy(buf, 41);
  buf.writeBigInt64LE(opts.price ?? 95_000_0000_0000n, 73);
  buf.writeBigUInt64LE(opts.conf ?? 25_0000_0000n, 81);
  buf.writeInt32LE(opts.exponent ?? -8, 89);
  buf.writeBigInt64LE(BigInt(opts.publishTime ?? 1_765_000_000), 93);
  return buf;
}

describe("Solana Pyth Oracle & Per-Market PriceRing Bracketing", () => {
  test("parses and validates verified Pyth PriceUpdateV2 buffer", () => {
    const now = 1_765_000_010;
    const buf = buildMockPythBuffer({
      price: 95_420_5000_0000n,
      conf: 10_0000_0000n,
      exponent: -8,
      publishTime: 1_765_000_000,
    });
    const parsed = parsePythPriceUpdateV2(buf, PYTH_RECEIVER_PROGRAM_ID);
    const verified = validatePythPrice(parsed, now, 60, 100);
    expect(verified.price).toBe(95_420_5000_0000n);
    expect(verified.exponent).toBe(-8);
    expect(verified.publishTime).toBe(1_765_000_000);
  });

  test("rejects wrong owner, partial verification, stale timestamps, and wide confidence", () => {
    const now = 1_765_001_000;
    const valid = buildMockPythBuffer({ publishTime: now - 10 });

    expect(() => parsePythPriceUpdateV2(valid, deriveConfigPda().toBase58())).toThrow(
      /InvalidPythOwner/,
    );
    expect(() =>
      parsePythPriceUpdateV2(buildMockPythBuffer({ verificationTag: 0 }), PYTH_RECEIVER_PROGRAM_ID),
    ).toThrow(/PythNotFullyVerified/);

    const stale = parsePythPriceUpdateV2(
      buildMockPythBuffer({ publishTime: now - 120 }),
      PYTH_RECEIVER_PROGRAM_ID,
    );
    expect(() => validatePythPrice(stale, now, 60, 100)).toThrow(/PythPriceStale/);

    const wide = parsePythPriceUpdateV2(
      buildMockPythBuffer({ price: 100_000n, conf: 5_000n, publishTime: now }),
      PYTH_RECEIVER_PROGRAM_ID,
    );
    expect(() => validatePythPrice(wide, now, 60, 100)).toThrow(/PythConfidenceTooWide/);
  });

  test("finds bracketing checkpoints in linear and wrapped 64-entry circular PriceRing", () => {
    const emptyCp: DecodedPriceCheckpoint = { timestamp: 0, price: 0n, expo: -8 };
    const checkpoints: DecodedPriceCheckpoint[] = Array.from({ length: PRICE_RING_SIZE }, () => ({
      ...emptyCp,
    }));
    // Simulate a wrapped circular buffer where head = 2 (indices 2..63 then 0..1 are chronological)
    let ts = 1_765_000_000;
    for (let step = 0; step < PRICE_RING_SIZE; step++) {
      const idx = (2 + step) % PRICE_RING_SIZE;
      ts += 120;
      checkpoints[idx] = {
        timestamp: ts,
        price: 95_000_0000_0000n + BigInt(step) * 100_0000_0000n,
        expo: -8,
      };
    }

    // end_time falls cleanly between step 62 (idx 0) and step 63 (idx 1) across the wrap boundary
    const ring: DecodedPriceRing = {
      address: derivePriceRingPda(
        "6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP",
        deriveConfigPda(),
      ).toBase58(),
      market: deriveConfigPda().toBase58(),
      config: deriveConfigPda().toBase58(),
      feedIdHex: PYTH_BTC_USD_FEED_ID_HEX,
      head: 2,
      count: PRICE_RING_SIZE,
      lastTimestamp: ts,
      bump: 255,
      checkpoints,
    };

    const [firstCheckpoint, secondCheckpoint] = checkpoints;
    if (!firstCheckpoint || !secondCheckpoint) {
      throw new Error("expected at least two checkpoints");
    }
    const endTime = firstCheckpoint.timestamp + 30;
    const { prev, next } = findBracketingCheckpoint(ring, endTime, 240, -8);
    expect(prev.timestamp).toBe(firstCheckpoint.timestamp);
    expect(next.timestamp).toBe(secondCheckpoint.timestamp);
    expect(prev.timestamp <= endTime && endTime < next.timestamp).toBe(true);
  });

  test("computes deterministic Commit-to-ID PDAs and V5.0 bond bounds", () => {
    const { marketIdBytes, marketIdHex } = computeMarketId({
      kind: "Price1h",
      startTime: 1_765_008_000,
      cutoffTime: 1_765_011_300,
      endTime: 1_765_011_600,
      disputeWindow: 0,
      sourceTimeout: 86_400,
      twapWindow: 1800,
      seedUnits: 30_000_000n,
      initialProbUpBps: 5000,
      rulesHashHex: `0x${"11".repeat(32)}`,
    });
    expect(marketIdHex.length).toBe(66);
    const mPda = deriveMarketPda("6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP", marketIdBytes);
    const ringPda = derivePriceRingPda("6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP", mPda);
    expect(mPda.toBase58()).not.toBe(ringPda.toBase58());

    expect(computeBondUnits(0n)).toBe(10_000_000n);
    expect(computeBondUnits(500_000_000n)).toBe(10_000_000n);
    expect(computeBondUnits(5_000_000_000n)).toBe(50_000_000n);
    expect(computeBondUnits(50_000_000_000n)).toBe(250_000_000n);
  });

  test("evaluatePriceMarketResolution handles normal UP/DOWN, post-end wait, and unbracketable VOID fallbacks", () => {
    const emptyCp: DecodedPriceCheckpoint = { timestamp: 0, price: 0n, expo: 0 };
    const makeRing = (cps: DecodedPriceCheckpoint[]): DecodedPriceRing => {
      const slots = Array.from({ length: PRICE_RING_SIZE }, (_, idx) => cps[idx] ?? emptyCp);
      const last = cps[cps.length - 1];
      return {
        address: deriveConfigPda().toBase58(),
        market: deriveConfigPda().toBase58(),
        config: deriveConfigPda().toBase58(),
        feedIdHex: PYTH_BTC_USD_FEED_ID_HEX,
        head: cps.length % PRICE_RING_SIZE,
        count: cps.length,
        lastTimestamp: last?.timestamp ?? 0,
        bump: 255,
        checkpoints: slots,
      };
    };

    const endTime = 1_796_752_800;
    const market = {
      endTime,
      startPrice: 46_800_0000_0000n,
      startPriceExpo: -8,
      sourceTimeout: 86_400,
    };

    // 1. Fresh pre-endTime checkpoint only (15s after endTime) -> wait for post-endTime checkpoint
    const waitDecision = evaluatePriceMarketResolution({
      market,
      ring: makeRing([{ timestamp: endTime - 45, price: 46_900_0000_0000n, expo: -8 }]),
      nowSec: endTime + 15,
      maxAgeSec: 360,
      feedMaxStalenessSec: 300,
    });
    expect(waitDecision.action).toBe("wait");

    // 2. Valid bracketing pair -> normal UP (0) or DOWN (1)
    const upDecision = evaluatePriceMarketResolution({
      market,
      ring: makeRing([
        { timestamp: endTime - 45, price: 46_900_0000_0000n, expo: -8 },
        { timestamp: endTime + 12, price: 46_950_0000_0000n, expo: -8 },
      ]),
      nowSec: endTime + 20,
      maxAgeSec: 360,
      feedMaxStalenessSec: 300,
    });
    expect(upDecision).toMatchObject({
      action: "propose",
      outcome: 0,
      includePriceRing: true,
      isVoidFallback: false,
    });

    const downDecision = evaluatePriceMarketResolution({
      market,
      ring: makeRing([
        { timestamp: endTime - 45, price: 46_700_0000_0000n, expo: -8 },
        { timestamp: endTime + 12, price: 46_750_0000_0000n, expo: -8 },
      ]),
      nowSec: endTime + 20,
      maxAgeSec: 360,
      feedMaxStalenessSec: 300,
    });
    expect(downDecision).toMatchObject({
      action: "propose",
      outcome: 1,
      includePriceRing: true,
      isVoidFallback: false,
    });

    // 3. Only post-endTime checkpoints in PriceRing -> permanently unbracketable -> immediate VOID (2)
    const postOnlyDecision = evaluatePriceMarketResolution({
      market,
      ring: makeRing([{ timestamp: endTime + 1800, price: 47_000_0000_0000n, expo: -8 }]),
      nowSec: endTime + 1900,
      maxAgeSec: 360,
      feedMaxStalenessSec: 300,
    });
    expect(postOnlyDecision).toMatchObject({
      action: "propose",
      outcome: 2,
      includePriceRing: false,
      isVoidFallback: true,
      evidenceHash: `void:pyth_unbracketable:${endTime}`,
    });

    // 4. Empty ring past pre-end staleness window -> permanently unbracketable -> VOID (2)
    const emptyExpiredDecision = evaluatePriceMarketResolution({
      market,
      ring: makeRing([]),
      nowSec: endTime + 400,
      maxAgeSec: 360,
      feedMaxStalenessSec: 300,
    });
    expect(emptyExpiredDecision).toMatchObject({
      action: "propose",
      outcome: 2,
      includePriceRing: false,
      isVoidFallback: true,
    });

    // 5. Dangling fresh pre-end checkpoint that timed out waiting 12h for dead feed -> VOID (2)
    const timeoutDecision = evaluatePriceMarketResolution({
      market,
      ring: makeRing([{ timestamp: endTime - 45, price: 46_900_0000_0000n, expo: -8 }]),
      nowSec: endTime + 43_200,
      maxAgeSec: 360,
      feedMaxStalenessSec: 300,
    });
    expect(timeoutDecision).toMatchObject({
      action: "propose",
      outcome: 2,
      includePriceRing: false,
      isVoidFallback: true,
      evidenceHash: `void:pyth_timeout:${endTime}`,
    });
  });
});
