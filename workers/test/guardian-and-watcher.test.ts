import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BN } from "@anchor-lang/core";
import { AccountLayout, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { type AccountInfo, Keypair, PublicKey } from "@solana/web3.js";
import {
  BORSH_CODER,
  DEFAULT_DEVNET_USDC_MINT,
  DEFAULT_PROGRAM_ID,
  type DecodedConfig,
  type DecodedMarket,
  deriveConfigPda,
  deriveUsdcAta,
  deriveVaultPda,
  PYTH_BTC_USD_FEED_ID_HEX,
  type SerializedInstructionSpec,
  ZERO_FEED_ID_HEX,
} from "../../app/src/solana/program.ts";
import { loadWorkerConfig } from "../src/config/env.ts";
import { writeWorkerHeartbeat } from "../src/lib/heartbeat.ts";
import type { FetchFn } from "../src/lib/llm-client.ts";
import type { SolanaRpcPool } from "../src/lib/rpc-pool.ts";
import { runGuardianTick } from "../src/services/guardian.ts";
import {
  checkGlobalSolvency,
  dispatchAlerts,
  evaluateSolvencyState,
  type WatcherAlert,
} from "../src/services/solvency-watcher.ts";

function buildSplTokenBuffer(mint: PublicKey, owner: PublicKey, amount: bigint): Buffer {
  const buf = Buffer.alloc(AccountLayout.span);
  AccountLayout.encode(
    {
      mint,
      owner,
      amount,
      delegateOption: 0,
      delegate: PublicKey.default,
      state: 1,
      isNativeOption: 0,
      isNative: 0n,
      delegatedAmount: 0n,
      closeAuthorityOption: 0,
      closeAuthority: PublicKey.default,
    },
    buf,
  );
  return buf;
}

function makeConfig(overrides?: Partial<DecodedConfig>): DecodedConfig {
  const kp = Keypair.generate().publicKey.toBase58();
  return {
    address: Keypair.generate().publicKey.toBase58(),
    authority: kp,
    keeper: kp,
    resolver: kp,
    arbiter: kp,
    guardian: kp,
    usdcMint: DEFAULT_DEVNET_USDC_MINT,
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
    marketId: `0x${"33".repeat(32)}`,
    config: Keypair.generate().publicKey.toBase58(),
    rulesHash: `0x${"44".repeat(32)}`,
    kind: "Price1h",
    marketType: 0,
    state: "Active",
    startTime: 1_765_000_000,
    cutoffTime: 1_765_002_400,
    endTime: 1_765_003_600,
    disputeWindow: 86_400,
    sourceTimeout: 86_400,
    twapWindow: 1800,
    seedUnits: 30_000_000n,
    maxPositionUnits: 45_000_000n,
    initialProbUpBps: 5000,
    reserveUpUnits: 30_000_000n,
    reserveDownUnits: 30_000_000n,
    vaultSharesUpUnits: 0n,
    vaultSharesDownUnits: 0n,
    sharesOutstandingUpUnits: 0n,
    sharesOutstandingDownUnits: 0n,
    collateralUnits: 44_750_000n,
    feesCollectedUnits: 250_000n,
    volumeUnits: 15_000_000n,
    totalNetCostBasisUnits: 14_750_000n,
    voidPoolUnits: 0n,
    voidTotalBasisUnits: 0n,
    startPrice: 95_000_00_000_000n,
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
    bump: 254,
    feedIdHex: ZERO_FEED_ID_HEX,
    evidenceHash: "",
    counterEvidenceHash: "",
    ...overrides,
  };
}

describe("P4 Guardian Auto-Pause & Extended Operational Watcher Alerts", () => {
  test("runGuardianTick sends pause() via private RPC ONLY on INV-1 solvency deficit or ledger drift", async () => {
    const authority = Keypair.generate();
    const keeper = Keypair.generate();
    const resolver = Keypair.generate();
    const arbiter = Keypair.generate();
    const guardian = Keypair.generate();
    const mintPk = new PublicKey(DEFAULT_DEVNET_USDC_MINT);
    const configPda = deriveConfigPda(DEFAULT_PROGRAM_ID);
    const vaultPda = deriveVaultPda(DEFAULT_PROGRAM_ID);
    const programPk = new PublicKey(DEFAULT_PROGRAM_ID);
    const feedBytes = Array.from(Buffer.from(PYTH_BTC_USD_FEED_ID_HEX.slice(2), "hex"));
    const resolverAta = deriveUsdcAta(resolver.publicKey, mintPk).toBase58();
    const nowSec = 1_800_000_000;

    let paused = false;
    let pausedAt = 0;
    let publicSendCount = 0;
    const privateSentInstructions: string[] = [];

    const encodeConfig = async () =>
      BORSH_CODER.accounts.encode("Config", {
        authority: authority.publicKey,
        keeper: keeper.publicKey,
        resolver: resolver.publicKey,
        arbiter: arbiter.publicKey,
        guardian: guardian.publicKey,
        usdc_mint: mintPk,
        vault_token_account: vaultPda,
        pyth_btc_feed_id: feedBytes,
        vault_balance: new BN(1_000_000_000),
        bond_balance: new BN(0),
        total_fees_collected: new BN(0),
        total_market_collateral: new BN(0),
        max_outflow_per_window: new BN(500_000_000),
        max_seed_per_market: new BN(100_000_000),
        leak_used_outflow: new BN(0),
        leak_last_updated: new BN(nowSec),
        feed_max_staleness: new BN(120),
        price_heartbeat_secs: new BN(120),
        max_conf_bps: 100,
        paused,
        paused_at: new BN(pausedAt),
        bump: 255,
        vault_bump: 254,
        event_seq: new BN(1),
        pyth_sol_feed_id: new Array(32).fill(0),
      });

    let vaultTokenUnits = 1_000_000_000n;
    const makePool = (isPrivate: boolean): SolanaRpcPool => ({
      endpoints: [isPrivate ? "https://private-rpc.local" : "https://public-rpc.local"],
      connections: [],
      call: async () => {
        throw new Error("unused");
      },
      getAccountInfo: async (address: string): Promise<AccountInfo<Buffer> | null> => {
        if (address === configPda.toBase58()) {
          return {
            data: await encodeConfig(),
            executable: false,
            lamports: 1_000_000,
            owner: programPk,
          };
        }
        if (address === resolverAta) {
          return {
            data: buildSplTokenBuffer(mintPk, resolver.publicKey, 100_000_000n),
            executable: false,
            lamports: 2_000_000,
            owner: TOKEN_PROGRAM_ID,
          };
        }
        return null;
      },
      getMultipleAccountsInfo: async (addresses) =>
        Promise.all(
          addresses.map(async (addr) => {
            if (addr === configPda.toBase58()) {
              return {
                data: await encodeConfig(),
                executable: false,
                lamports: 1_000_000,
                owner: programPk,
              };
            }
            if (addr === vaultPda.toBase58()) {
              return {
                data: buildSplTokenBuffer(mintPk, configPda, vaultTokenUnits),
                executable: false,
                lamports: 2_000_000,
                owner: TOKEN_PROGRAM_ID,
              };
            }
            return null;
          }),
        ),
      getProgramAccounts: async () => [],
      getSlot: async () => 99,
      getBalance: async () => 5_000_000_000n,
      sendSpecs: async (specs: SerializedInstructionSpec[]) => {
        if (!isPrivate) {
          publicSendCount += specs.length;
          throw new Error("Guardian must never broadcast over public RPC pool!");
        }
        for (const spec of specs) {
          const decoded = BORSH_CODER.instruction.decode(Buffer.from(spec.dataBase64, "base64"));
          if (decoded) privateSentInstructions.push(decoded.name);
        }
        paused = true;
        pausedAt = nowSec;
        return { signature: `priv-pause-${privateSentInstructions.length}`, logs: [] };
      },
    });

    const publicRpcPool = makePool(false);
    const privateRpcPool = makePool(true);
    const webhookBodies: unknown[] = [];
    const mockFetch: FetchFn = async (_input, init) => {
      if (init?.body) webhookBodies.push(JSON.parse(String(init.body)));
      return new Response("ok", { status: 200 });
    };

    const cfg = loadWorkerConfig("guardian", {
      CHAIN_ID: "devnet",
      GUARDIAN_KEYPAIR_JSON: JSON.stringify(Array.from(guardian.secretKey)),
      PRIVATE_RPC_URL: "https://private-rpc.local",
      ALERT_WEBHOOK_URL: "https://hooks.example.test/alert",
    });

    // 1. Healthy state -> zero pauses even with low warning settings
    const healthy = await runGuardianTick({
      publicRpcPool,
      privateRpcPool,
      config: cfg,
      guardianKeypair: guardian,
      nowSec,
      fetchImpl: mockFetch,
    });
    expect(healthy.status).toBe("healthy");
    expect(privateSentInstructions).toHaveLength(0);
    expect(publicSendCount).toBe(0);

    // 2. INV-1 solvency deficit -> sends pause() exclusively through privateRpcPool and posts alert
    vaultTokenUnits = 950_000_000n;
    const deficit = await runGuardianTick({
      publicRpcPool,
      privateRpcPool,
      config: cfg,
      guardianKeypair: guardian,
      nowSec,
      fetchImpl: mockFetch,
    });
    expect(deficit.status).toBe("paused_tx_sent");
    expect(deficit.triggerCodes).toContain("INV1_SOLVENCY_DEFICIT");
    expect(privateSentInstructions).toEqual(["pause"]);
    expect(publicSendCount).toBe(0);
    expect(webhookBodies).toHaveLength(1);

    // 3. Subsequent tick while already paused -> does not spam duplicate pause txs
    const secondTick = await runGuardianTick({
      publicRpcPool,
      privateRpcPool,
      config: cfg,
      guardianKeypair: guardian,
      nowSec: nowSec + 15,
      fetchImpl: mockFetch,
    });
    expect(secondTick.status).toBe("already_paused");
    expect(privateSentInstructions).toEqual(["pause"]);
  });

  test("evaluateSolvencyState & checkGlobalSolvency emit resolver, faucet, stuck, disputed, and heartbeat alerts", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "am-p4-hb-"));
    try {
      const nowSec = 1_800_000_000;
      const cfg = makeConfig({
        vaultBalanceUnits: 1_000_000_000n,
        bondBalanceUnits: 0n,
        totalFeesCollectedUnits: 250_000n,
        totalMarketCollateralUnits: 89_500_000n,
      });

      const stuckClosedMarket = makeMarket({
        marketId: `0x${"55".repeat(32)}`,
        state: "Closed",
        endTime: nowSec - 3600,
        collateralUnits: 44_750_000n,
        feesCollectedUnits: 125_000n,
      });
      const disputedEventMarket = makeMarket({
        marketId: `0x${"66".repeat(32)}`,
        kind: "TrendBinary",
        state: "Disputed",
        arbitrated: false,
        endTime: nowSec - 600,
        collateralUnits: 44_750_000n,
        feesCollectedUnits: 125_000n,
      });

      writeWorkerHeartbeat(tmpDir, {
        mode: "keeper",
        pid: 123,
        gitSha: "abc1234",
        startedAtIso: new Date((nowSec - 1000) * 1000).toISOString(),
        lastTickAtSec: nowSec - 40,
        lastTickAtIso: new Date((nowSec - 40) * 1000).toISOString(),
        status: "ok",
      });
      writeWorkerHeartbeat(tmpDir, {
        mode: "resolver",
        pid: 124,
        gitSha: "abc1234",
        startedAtIso: new Date((nowSec - 1000) * 1000).toISOString(),
        lastTickAtSec: nowSec - 600,
        lastTickAtIso: new Date((nowSec - 600) * 1000).toISOString(),
        status: "ok",
      });

      const report = evaluateSolvencyState({
        slot: 777,
        config: cfg,
        vaultTokenUnits: 1_089_750_000n,
        markets: [stuckClosedMarket, disputedEventMarket],
        keeperLamports: 1_000_000_000n,
        minKeeperSolLamports: 50_000_000n,
        resolverLamports: 10_000_000n,
        minResolverSolLamports: 50_000_000n,
        resolverUsdcUnits: 5_000_000n,
        minResolverUsdcUnits: 30_000_000n,
        faucetStatus: { status: "ready", walletClaimsCapacity: 2 },
        faucetMinClaimsAlert: 5,
        stuckMarketGraceSec: 1800,
        expectedWorkers: ["keeper", "resolver", "arbiter"],
        workerHeartbeats: {
          keeper: {
            mode: "keeper",
            pid: 123,
            gitSha: "abc1234",
            startedAtIso: new Date().toISOString(),
            lastTickAtSec: nowSec - 40,
            lastTickAtIso: new Date().toISOString(),
            status: "ok",
          },
          resolver: {
            mode: "resolver",
            pid: 124,
            gitSha: "abc1234",
            startedAtIso: new Date().toISOString(),
            lastTickAtSec: nowSec - 600,
            lastTickAtIso: new Date().toISOString(),
            status: "ok",
          },
        },
        workerHeartbeatStaleSec: 300,
        nowSec,
      });

      const codes = report.alerts.map((a) => a.code);
      expect(report.solvencyOk).toBe(true);
      expect(codes).toContain("RESOLVER_SOL_LOW");
      expect(codes).toContain("RESOLVER_USDC_LOW");
      expect(codes).toContain("FAUCET_BALANCE_LOW");
      expect(codes).toContain("MARKET_STUCK");
      expect(codes).toContain("MARKET_DISPUTED_PENDING_ARBITER");
      // resolver is stale (>300s) and arbiter is missing
      const hbAlerts = report.alerts.filter((a) => a.code === "WORKER_HEARTBEAT_STALE");
      expect(hbAlerts).toHaveLength(2);

      // Verify dispatchAlerts sends all alerts cleanly
      let dispatchedAlertCount = 0;
      await dispatchAlerts(report.alerts, "https://hooks.example.test/ops", async (_url, init) => {
        const parsed = JSON.parse(String(init?.body)) as { alerts: WatcherAlert[] };
        dispatchedAlertCount = parsed.alerts.length;
        return new Response("ok", { status: 200 });
      });
      expect(dispatchedAlertCount).toBe(report.alerts.length);
      expect(typeof checkGlobalSolvency).toBe("function");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("regression: concurrent create_market / buy torn reads and lagging RPC index never trigger false MARKET_LEDGER_DRIFT or auto-pause", async () => {
    const authority = Keypair.generate();
    const guardian = Keypair.generate();
    const programPk = new PublicKey(DEFAULT_PROGRAM_ID);
    const mintPk = new PublicKey(DEFAULT_DEVNET_USDC_MINT);
    const configPda = deriveConfigPda(DEFAULT_PROGRAM_ID);
    const vaultPda = deriveVaultPda(DEFAULT_PROGRAM_ID);
    const feedBytes = Array.from(Buffer.from(PYTH_BTC_USD_FEED_ID_HEX.replace(/^0x/, ""), "hex"));
    const nowSec = 1_800_000_000;

    const encodeCfg = async (opts: {
      vaultBalance: bigint;
      totalMarketCollateral: bigint;
      totalFees: bigint;
      eventSeq: bigint;
      paused?: boolean;
    }) =>
      BORSH_CODER.accounts.encode("Config", {
        authority: authority.publicKey,
        keeper: authority.publicKey,
        resolver: authority.publicKey,
        arbiter: authority.publicKey,
        guardian: guardian.publicKey,
        usdc_mint: mintPk,
        vault_token_account: vaultPda,
        pyth_btc_feed_id: feedBytes,
        vault_balance: new BN(opts.vaultBalance.toString()),
        bond_balance: new BN(0),
        total_fees_collected: new BN(opts.totalFees.toString()),
        total_market_collateral: new BN(opts.totalMarketCollateral.toString()),
        max_outflow_per_window: new BN(500_000_000),
        max_seed_per_market: new BN(100_000_000),
        leak_used_outflow: new BN(0),
        leak_last_updated: new BN(nowSec),
        feed_max_staleness: new BN(120),
        price_heartbeat_secs: new BN(120),
        max_conf_bps: 100,
        paused: Boolean(opts.paused),
        paused_at: new BN(0),
        bump: 255,
        vault_bump: 254,
        event_seq: new BN(opts.eventSeq.toString()),
        pyth_sol_feed_id: new Array(32).fill(0),
      });

    const encodeMkt = async (idByte: number, collateral: bigint, fees: bigint) => ({
      pubkey: Keypair.generate().publicKey,
      account: {
        executable: false,
        lamports: 1_000_000,
        owner: programPk,
        data: await BORSH_CODER.accounts.encode("Market", {
          market_id: new Array(32).fill(idByte),
          config: configPda,
          rules_hash: new Array(32).fill(idByte),
          kind: { Price1h: {} },
          state: { Active: {} },
          start_time: new BN(nowSec - 600),
          cutoff_time: new BN(nowSec + 1800),
          end_time: new BN(nowSec + 3000),
          dispute_window: new BN(86_400),
          source_timeout: new BN(86_400),
          twap_window: new BN(1800),
          seed: new BN(15_000_000),
          max_position: new BN(45_000_000),
          initial_prob_up_bps: 5000,
          reserve_up: new BN(15_000_000),
          reserve_down: new BN(15_000_000),
          vault_shares_up: new BN(0),
          vault_shares_down: new BN(0),
          shares_outstanding_up: new BN(0),
          shares_outstanding_down: new BN(0),
          collateral: new BN(collateral.toString()),
          fees_collected: new BN(fees.toString()),
          volume: new BN(0),
          total_net_cost_basis: new BN(0),
          void_pool: new BN(0),
          void_total_basis: new BN(0),
          start_price: new BN(5_000_000_000_000),
          start_price_expo: -8,
          end_price: new BN(0),
          twap_cum_up: new BN(0),
          twap_last_ts: new BN(nowSec),
          frozen_twap_up: new BN(0),
          pause_time: new BN(0),
          proposed_outcome: 255,
          resolved_outcome: 255,
          proposer: authority.publicKey,
          disputer: authority.publicKey,
          arbiter: authority.publicKey,
          proposed_at: new BN(0),
          dispute_deadline: new BN(0),
          dispute_time: new BN(0),
          proposal_bond: new BN(0),
          dispute_bond: new BN(0),
          is_fallback_proposal: false,
          is_rapid_void: false,
          arbitrated: false,
          swept: false,
          bump: 255,
          feed_id: new Array(32).fill(0),
          _reserved: new Array(32).fill(0),
          evidence_hash: "",
          counter_evidence_hash: "",
        }),
      },
    });

    // Scenario A: Torn read right as two 15 USDC markets launch between Config read and getProgramAccounts(Market)
    const m1 = await encodeMkt(1, 30_000_000n, 0n);
    const m2 = await encodeMkt(2, 15_000_000n, 0n);
    const m3 = await encodeMkt(3, 15_000_000n, 0n);
    let currentConfigCollateral = 30_000_000n;
    let currentVaultBalance = 970_000_000n;
    let currentSeq = 10n;
    let configReadCount = 0;

    const racePool: SolanaRpcPool = {
      endpoints: ["https://public-rpc.local"],
      connections: [],
      call: async () => {
        throw new Error("unused");
      },
      getAccountInfo: async (address) => {
        if (address === configPda.toBase58()) {
          return {
            data: await encodeCfg({
              vaultBalance: currentVaultBalance,
              totalMarketCollateral: currentConfigCollateral,
              totalFees: 0n,
              eventSeq: currentSeq,
            }),
            executable: false,
            lamports: 1_000_000,
            owner: programPk,
          };
        }
        return null;
      },
      getMultipleAccountsInfo: async (addresses) => {
        configReadCount += 1;
        return Promise.all(
          addresses.map(async (addr) => {
            if (addr === configPda.toBase58()) {
              return {
                data: await encodeCfg({
                  vaultBalance: currentVaultBalance,
                  totalMarketCollateral: currentConfigCollateral,
                  totalFees: 0n,
                  eventSeq: currentSeq,
                }),
                executable: false,
                lamports: 1_000_000,
                owner: programPk,
              };
            }
            if (addr === vaultPda.toBase58()) {
              return {
                data: buildSplTokenBuffer(mintPk, configPda, 1_000_000_000n),
                executable: false,
                lamports: 2_000_000,
                owner: TOKEN_PROGRAM_ID,
              };
            }
            return null;
          }),
        );
      },
      getProgramAccounts: async () => {
        // Right as getProgramAccounts runs on the initial read, two new 15 USDC markets land on-chain
        if (configReadCount === 1) {
          currentVaultBalance = 940_000_000n;
          currentConfigCollateral = 60_000_000n;
          currentSeq = 12n;
        }
        return [m1, m2, m3];
      },
      getSlot: async () => 100 + configReadCount,
      getBalance: async () => 5_000_000_000n,
      sendSpecs: async () => {
        throw new Error("Guardian must not broadcast over public pool");
      },
    };

    const cfg = loadWorkerConfig("guardian", {
      CHAIN_ID: "devnet",
      GUARDIAN_KEYPAIR_JSON: JSON.stringify(Array.from(guardian.secretKey)),
      PRIVATE_RPC_URL: "https://private-rpc.local",
      ALERT_WEBHOOK_URL: "https://hooks.example.test/alert",
    });

    const raceSolvent = await checkGlobalSolvency({
      rpcPool: racePool,
      programId: DEFAULT_PROGRAM_ID,
      driftRetryDelayMs: 5,
    });
    expect(raceSolvent.solvencyOk).toBe(true);
    expect(raceSolvent.alerts.some((a) => a.code === "MARKET_LEDGER_DRIFT")).toBe(false);

    // Scenario B: Stale getProgramAccounts index on Pass 1 catches up before Pass 2 confirmation -> zero pause
    let gpiPhase = 0;
    let privatePausedCount = 0;
    const webhookAlerts: unknown[] = [];
    const staleIndexPool: SolanaRpcPool = {
      ...racePool,
      getMultipleAccountsInfo: async (addresses) =>
        Promise.all(
          addresses.map(async (addr) => {
            if (addr === configPda.toBase58()) {
              return {
                data: await encodeCfg({
                  vaultBalance: 940_000_000n,
                  totalMarketCollateral: 60_000_000n,
                  totalFees: 0n,
                  eventSeq: 20n,
                }),
                executable: false,
                lamports: 1_000_000,
                owner: programPk,
              };
            }
            if (addr === vaultPda.toBase58()) {
              return {
                data: buildSplTokenBuffer(mintPk, configPda, 1_000_000_000n),
                executable: false,
                lamports: 2_000_000,
                owner: TOKEN_PROGRAM_ID,
              };
            }
            return null;
          }),
        ),
      getProgramAccounts: async () => {
        gpiPhase += 1;
        // First check's calls see only [m1] (index behind Config), Pass 2 sees all [m1, m2, m3]
        return gpiPhase <= 4 ? [m1] : [m1, m2, m3];
      },
    };
    const privatePool: SolanaRpcPool = {
      ...staleIndexPool,
      sendSpecs: async () => {
        privatePausedCount += 1;
        return { signature: `priv-${privatePausedCount}`, logs: [] };
      },
    };
    const mockFetch: FetchFn = async (_url, init) => {
      if (init?.body) webhookAlerts.push(JSON.parse(String(init.body)));
      return new Response("ok", { status: 200 });
    };

    const guardianRes = await runGuardianTick({
      publicRpcPool: staleIndexPool,
      privateRpcPool: privatePool,
      config: cfg,
      guardianKeypair: guardian,
      nowSec,
      confirmDelayMs: 5,
      driftRetryDelayMs: 2,
      fetchImpl: mockFetch,
    });
    expect(guardianRes.status).toBe("healthy");
    expect(guardianRes.triggerCodes).toEqual([]);
    expect(privatePausedCount).toBe(0);
    expect(webhookAlerts).toHaveLength(0);

    // Scenario C: Genuine persistent MARKET_LEDGER_DRIFT across consistent snapshots STILL pauses immediately
    const genuineDriftPool: SolanaRpcPool = {
      ...staleIndexPool,
      getProgramAccounts: async () => [m1], // Permanently 30 USDC instead of 60 USDC
    };
    const driftPause = await runGuardianTick({
      publicRpcPool: genuineDriftPool,
      privateRpcPool: privatePool,
      config: cfg,
      guardianKeypair: guardian,
      nowSec,
      confirmDelayMs: 5,
      driftRetryDelayMs: 2,
      fetchImpl: mockFetch,
    });
    expect(driftPause.status).toBe("paused_tx_sent");
    expect(driftPause.triggerCodes).toEqual(["MARKET_LEDGER_DRIFT"]);
    expect(privatePausedCount).toBe(1);
    expect(webhookAlerts).toHaveLength(1);
  });
});
