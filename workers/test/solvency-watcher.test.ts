import { describe, expect, test } from "bun:test";
import { Keypair } from "@solana/web3.js";
import {
  type DecodedConfig,
  type DecodedMarket,
  PYTH_BTC_USD_FEED_ID_HEX,
  ZERO_FEED_ID_HEX,
} from "../../app/src/solana/program.ts";
import { evaluateSolvencyState } from "../src/services/solvency-watcher.ts";

function makeConfig(overrides?: Partial<DecodedConfig>): DecodedConfig {
  const kp = Keypair.generate().publicKey.toBase58();
  return {
    address: Keypair.generate().publicKey.toBase58(),
    authority: kp,
    keeper: kp,
    resolver: kp,
    arbiter: kp,
    guardian: kp,
    usdcMint: "29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU",
    vaultTokenAccount: Keypair.generate().publicKey.toBase58(),
    pythBtcFeedIdHex: PYTH_BTC_USD_FEED_ID_HEX,
    pythSolFeedIdHex: ZERO_FEED_ID_HEX,
    vaultBalanceUnits: 1_000_000_000n,
    bondBalanceUnits: 10_000_000n,
    totalFeesCollectedUnits: 250_000n,
    totalMarketCollateralUnits: 44_750_000n,
    maxOutflowPerWindowUnits: 500_000_000n,
    maxSeedPerMarketUnits: 100_000_000n,
    leakUsedOutflowUnits: 30_000_000n,
    leakLastUpdated: 1_765_000_000,
    feedMaxStalenessSec: 60,
    priceHeartbeatSecs: 120,
    maxConfBps: 100,
    paused: false,
    pausedAt: 0,
    bump: 255,
    vaultBump: 254,
    eventSeq: 5n,
    ...overrides,
  };
}

function makeMarket(overrides?: Partial<DecodedMarket>): DecodedMarket {
  const pub = Keypair.generate().publicKey.toBase58();
  return {
    address: pub,
    marketId: `0x${"22".repeat(32)}`,
    config: pub,
    rulesHash: `0x${"33".repeat(32)}`,
    kind: "Price1h",
    marketType: 0,
    state: "Active",
    startTime: 1_765_000_000,
    cutoffTime: 1_765_003_300,
    endTime: 1_765_003_600,
    disputeWindow: 0,
    sourceTimeout: 86_400,
    twapWindow: 1800,
    seedUnits: 30_000_000n,
    maxPositionUnits: 45_000_000n,
    initialProbUpBps: 5000,
    reserveUpUnits: 20_084_452n,
    reserveDownUnits: 44_750_000n,
    vaultSharesUpUnits: 0n,
    vaultSharesDownUnits: 0n,
    sharesOutstandingUpUnits: 24_665_548n,
    sharesOutstandingDownUnits: 0n,
    collateralUnits: 44_750_000n,
    feesCollectedUnits: 250_000n,
    volumeUnits: 15_000_000n,
    totalNetCostBasisUnits: 15_000_000n,
    voidPoolUnits: 0n,
    voidTotalBasisUnits: 0n,
    startPrice: 95_000_0000_0000n,
    startPriceExpo: -8,
    endPrice: 0n,
    twapCumUp: 0n,
    twapLastTs: 1_765_000_000,
    frozenTwapUp: 0n,
    pauseTime: 0,
    proposedOutcome: 255,
    resolvedOutcome: 255,
    proposer: pub,
    disputer: pub,
    arbiter: pub,
    proposedAt: 0,
    disputeDeadline: 0,
    disputeTime: 0,
    proposalBondUnits: 0n,
    disputeBondUnits: 0n,
    isFallbackProposal: false,
    isRapidVoid: false,
    arbitrated: false,
    swept: false,
    bump: 255,
    feedIdHex: ZERO_FEED_ID_HEX,
    evidenceHash: "",
    counterEvidenceHash: "",
    ...overrides,
  };
}

describe("Solana INV-1 Global Cross-Market Solvency Watcher (6-decimal SPL USDC)", () => {
  test("passes healthy INV-1 state and triggers P0 / P1 alerts on deficits and operational thresholds", () => {
    const config = makeConfig();
    const market = makeMarket();
    const required =
      config.vaultBalanceUnits +
      config.bondBalanceUnits +
      config.totalMarketCollateralUnits +
      config.totalFeesCollectedUnits;

    const healthy = evaluateSolvencyState({
      slot: 410_000_000,
      config,
      vaultTokenUnits: required,
      markets: [market],
      keeperLamports: 200_000_000n,
      minKeeperSolLamports: 50_000_000n,
      activeFloatUnits: 500_000_000n,
      nowSec: 1_765_000_120,
    });

    expect(healthy.solvencyOk).toBe(true);
    expect(healthy.deficitUnits).toBe(0n);
    expect(healthy.alerts).toHaveLength(0);

    // Simulate vault deficit + low keeper SOL + high leaky bucket
    const degraded = evaluateSolvencyState({
      slot: 410_000_010,
      config: makeConfig({ leakUsedOutflowUnits: 400_000_000n }),
      vaultTokenUnits: required - 5_000_000n,
      markets: [market],
      keeperLamports: 10_000_000n,
      minKeeperSolLamports: 50_000_000n,
      activeFloatUnits: 900_000_000n, // 1.5x = 1.35e9 > 1.0e9 vaultBalance
      nowSec: 1_765_000_010,
    });

    expect(degraded.solvencyOk).toBe(false);
    expect(degraded.deficitUnits).toBe(5_000_000n);
    expect(
      degraded.alerts.some((a) => a.code === "INV1_SOLVENCY_DEFICIT" && a.severity === "P0"),
    ).toBe(true);
    expect(degraded.alerts.some((a) => a.code === "LEAKY_BUCKET_HIGH" && a.severity === "P1")).toBe(
      true,
    );
    expect(degraded.alerts.some((a) => a.code === "VAULT_BUFFER_LOW" && a.severity === "P1")).toBe(
      true,
    );
    expect(degraded.alerts.some((a) => a.code === "KEEPER_SOL_LOW" && a.severity === "P1")).toBe(
      true,
    );
  });
});
