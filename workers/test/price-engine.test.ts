import { describe, expect, test } from "bun:test";
import { BN } from "@anchor-lang/core";
import { type AccountInfo, Keypair, PublicKey } from "@solana/web3.js";
import {
  BORSH_CODER,
  DEFAULT_PROGRAM_ID,
  DEFAULT_PYTH_BTC_USD_FEED,
  DEFAULT_PYTH_SOL_USD_FEED,
  deriveMarketPda,
  derivePriceRingPda,
  PYTH_BTC_USD_FEED_ID_HEX,
  PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
  PYTH_RECEIVER_PROGRAM_ID,
  PYTH_SOL_USD_FEED_ID_HEX,
  type SerializedInstructionSpec,
} from "../../app/src/solana/program.ts";
import { loadWorkerConfig, type WorkerConfig } from "../src/config/env.ts";
import type { SolanaRpcPool } from "../src/lib/rpc-pool.ts";
import {
  buildPriceMarketRules,
  computeAlignedPriceSlots,
  runKeeperTick,
} from "../src/services/price-engine.ts";

function buildMockPythBuffer(
  price8: bigint,
  publishTime: number,
  feedIdHex = PYTH_BTC_USD_FEED_ID_HEX,
): Buffer {
  const buf = Buffer.alloc(134);
  Buffer.from(PYTH_PRICE_UPDATE_V2_DISCRIMINATOR).copy(buf, 0);
  buf.writeUInt8(1, 40); // Full verification
  const cleanFeed = feedIdHex.replace(/^0x/, "");
  Buffer.from(cleanFeed, "hex").copy(buf, 41);
  buf.writeBigInt64LE(price8, 73);
  buf.writeBigUInt64LE(price8 / 500n, 81);
  buf.writeInt32LE(-8, 89);
  buf.writeBigInt64LE(BigInt(publishTime), 93);
  return buf;
}

function makeWorkerConfig(): WorkerConfig {
  return {
    ...loadWorkerConfig("keeper", { CHAIN_ID: "devnet" }),
    authorityKeypairRaw: null,
    keeperKeypairRaw: null,
    guardianKeypairRaw: null,
    resolverKeypairRaw: null,
    pollIntervalMs: 15_000,
    checkpointIntervalSec: 120,
    feedMaxStalenessSec: 60,
    maxConfBps: 100,
    minKeeperSolLamports: 50_000_000n,
    activeFloatUnits: 0n,
    alertWebhookUrl: null,
    llmTiers: [],
    llmTimeoutMs: 15_000,
  };
}

async function encodeMockMarketAccount(params: {
  marketIdBytes: number[];
  kind: "Price1h" | "Price4h";
  startTime: number;
  cutoffTime: number;
  endTime: number;
  startPrice8: bigint;
  rulesHashBytes: number[];
  feedIdHex?: string;
}): Promise<Buffer> {
  const pub = Keypair.generate().publicKey;
  return BORSH_CODER.accounts.encode("Market", {
    market_id: params.marketIdBytes,
    config: pub,
    rules_hash: params.rulesHashBytes,
    kind: params.kind === "Price1h" ? { Price1h: {} } : { Price4h: {} },
    state: { Active: {} },
    start_time: new BN(params.startTime),
    cutoff_time: new BN(params.cutoffTime),
    end_time: new BN(params.endTime),
    dispute_window: new BN(0),
    source_timeout: new BN(86_400),
    twap_window: new BN(params.kind === "Price1h" ? 1800 : 3600),
    seed: new BN(30_000_000),
    max_position: new BN(45_000_000),
    initial_prob_up_bps: 5000,
    reserve_up: new BN(30_000_000),
    reserve_down: new BN(30_000_000),
    vault_shares_up: new BN(0),
    vault_shares_down: new BN(0),
    shares_outstanding_up: new BN(0),
    shares_outstanding_down: new BN(0),
    collateral: new BN(30_000_000),
    fees_collected: new BN(0),
    volume: new BN(0),
    total_net_cost_basis: new BN(0),
    void_pool: new BN(0),
    void_total_basis: new BN(0),
    start_price: new BN(params.startPrice8.toString()),
    start_price_expo: -8,
    end_price: new BN(0),
    twap_cum_up: new BN(0),
    twap_last_ts: new BN(params.startTime),
    frozen_twap_up: new BN(0),
    pause_time: new BN(0),
    proposed_outcome: 255,
    resolved_outcome: 255,
    proposer: pub,
    disputer: pub,
    arbiter: pub,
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
    feed_id: Array.from(
      Buffer.from((params.feedIdHex ?? PYTH_BTC_USD_FEED_ID_HEX).replace(/^0x/, ""), "hex"),
    ),
    _reserved: new Array(32).fill(0),
    evidence_hash: "",
    counter_evidence_hash: "",
  });
}

describe("Solana Keeper Price Engine (Slot Idempotency & Title Format)", () => {
  test("launches at most one market per (kind, endTime) slot across Pyth price moves and worker restarts", async () => {
    // 2026-12-08 15:00:00 UTC (endTime = 16:00:00 UTC, non-4h boundary -> Price1h slot only)
    const slotStart = 1_796_742_000;
    let currentPythPrice8 = 46_543_9700_0000n;
    let currentNowSec = slotStart + 10;

    // Simulated on-chain accounts persisting across stateless worker restarts
    const onChainMarkets = new Map<string, Buffer>();
    const launchTxs: SerializedInstructionSpec[] = [];

    const rpcPool: SolanaRpcPool = {
      endpoints: ["https://mock-rpc.local"],
      connections: [],
      call: async () => {
        throw new Error("call() unused in mock");
      },
      getAccountInfo: async (address: string): Promise<AccountInfo<Buffer> | null> => {
        if (address === DEFAULT_PYTH_BTC_USD_FEED) {
          return {
            data: buildMockPythBuffer(currentPythPrice8, currentNowSec - 5),
            executable: false,
            lamports: 1_000_000,
            owner: new PublicKey(PYTH_RECEIVER_PROGRAM_ID),
          };
        }
        const marketBuf = onChainMarkets.get(address);
        if (marketBuf) {
          return {
            data: marketBuf,
            executable: false,
            lamports: 1_000_000,
            owner: new PublicKey(DEFAULT_PROGRAM_ID),
          };
        }
        return null;
      },
      getMultipleAccountsInfo: async () => [],
      getProgramAccounts: async () => {
        return Array.from(onChainMarkets.entries()).map(([addr, data]) => ({
          pubkey: new PublicKey(addr),
          account: {
            data,
            executable: false,
            lamports: 1_000_000,
            owner: new PublicKey(DEFAULT_PROGRAM_ID),
          },
        }));
      },
      getSlot: async () => 1,
      getBalance: async () => 1_000_000_000n,
      sendSpecs: async (specs) => {
        for (const spec of specs) {
          const decoded = BORSH_CODER.instruction.decode(Buffer.from(spec.dataBase64, "base64"));
          if (decoded?.name === "create_market") {
            launchTxs.push(spec);
            const marketPda = spec.accounts[3]?.pubkey;
            const p = (decoded.data as { params: Record<string, unknown> }).params;
            if (marketPda) {
              const kindObj = p.kind as Record<string, unknown>;
              const kind = "Price4h" in kindObj || "price4h" in kindObj ? "Price4h" : "Price1h";
              onChainMarkets.set(
                marketPda,
                await encodeMockMarketAccount({
                  marketIdBytes: p.market_id as number[],
                  kind,
                  startTime: Number((p.start_time as BN).toString()),
                  cutoffTime: Number((p.cutoff_time as BN).toString()),
                  endTime: Number((p.end_time as BN).toString()),
                  startPrice8: currentPythPrice8,
                  rulesHashBytes: p.rules_hash as number[],
                }),
              );
            }
          }
        }
        return { signature: `mock-sig-${launchTxs.length}`, logs: [] };
      },
    };

    const authority = Keypair.generate();
    const keeper = Keypair.generate();
    const config = makeWorkerConfig();

    // Tick 1: First tick at 15:00:10 UTC opens both the 1h (15:00-16:00) AND early 4h (15:00-20:00)
    // slots -> launches 2 markets at $46,543.97
    const tick1 = await runKeeperTick({
      rpcPool,
      config,
      authorityKeypair: authority,
      keeperKeypair: keeper,
      dryRun: false,
      nowSec: currentNowSec,
    });
    expect(tick1.launchedMarketIds).toHaveLength(2);
    expect(launchTxs).toHaveLength(2);

    // Tick 2: 2 minutes later in the SAME slots, fresh invocation (simulating worker restart)
    // with a moved Pyth price ($46,812.40) -> MUST NOT launch duplicate markets
    currentNowSec = slotStart + 130;
    currentPythPrice8 = 46_812_4000_0000n;
    const tick2 = await runKeeperTick({
      rpcPool,
      config,
      authorityKeypair: authority,
      keeperKeypair: keeper,
      dryRun: false,
      nowSec: currentNowSec,
    });

    expect(tick2.launchedMarketIds).toHaveLength(0);
    expect(launchTxs).toHaveLength(2);
    expect(
      tick2.skipped.some((s) => s.reason.toLowerCase().includes("slot already has a market")),
    ).toBe(true);
  });

  test("eliminates dead windows: launches next Price1h at :40 and next Price4h at +3h with zero duplicates across hour boundary", async () => {
    // 2026-12-08 12:00:00 UTC (divisible by 4h -> 12:00..16:00)
    const base4h = 1_796_731_200;
    // At 15:40:00 UTC (+3h40m): 1h current (15:00-16:00) is past :40 cutoff, AND 4h current (12:00-16:00) is past 15:00 cutoff.
    // Both NEXT slots (1h ending 17:00, 4h ending 20:00) must launch immediately at 15:40 and remain covered across 16:05!
    const tAt40 = base4h + 3 * 3600 + 2400; // 15:40:00 UTC
    const slotsAt40 = computeAlignedPriceSlots(tAt40);
    expect(slotsAt40).toHaveLength(4);
    const s1h = slotsAt40.find((s) => s.asset === "BTC" && s.horizon === "1h");
    const s4h = slotsAt40.find((s) => s.asset === "BTC" && s.horizon === "4h");
    const sol1h = slotsAt40.find((s) => s.asset === "SOL" && s.horizon === "1h");
    const sol4h = slotsAt40.find((s) => s.asset === "SOL" && s.horizon === "4h");

    expect(s1h).toEqual({
      asset: "BTC",
      horizon: "1h",
      startTime: base4h + 3 * 3600 + 2400, // 15:40
      cutoffTime: base4h + 4 * 3600 + 2400, // 16:40
      estimatedEndTime: base4h + 5 * 3600, // 17:00
    });
    expect(s4h).toEqual({
      asset: "BTC",
      horizon: "4h",
      startTime: base4h + 3 * 3600, // 15:00
      cutoffTime: base4h + 7 * 3600, // 19:00
      estimatedEndTime: base4h + 8 * 3600, // 20:00
    });
    if (s1h && s4h) {
      expect(sol1h).toEqual({ ...s1h, asset: "SOL" });
      expect(sol4h).toEqual({ ...s4h, asset: "SOL" });
    }

    // At 16:05:00 UTC (after boundary): computeAlignedPriceSlots STILL targets the exact same endTime (17:00 & 20:00),
    // so slot key dedup prevents duplicates!
    const slotsAfterBoundary = computeAlignedPriceSlots(base4h + 4 * 3600 + 300);
    expect(slotsAfterBoundary.find((s) => s.horizon === "1h")?.estimatedEndTime).toBe(
      s1h?.estimatedEndTime,
    );
    expect(slotsAfterBoundary.find((s) => s.horizon === "4h")?.estimatedEndTime).toBe(
      s4h?.estimatedEndTime,
    );

    // 24-hour continuous coverage sweep (every 5 minutes across 24 hours): ZERO dead windows on 1h or 4h!
    for (let offset = 0; offset < 86_400; offset += 300) {
      const t = base4h + offset;
      const slots = computeAlignedPriceSlots(t);
      const h1 = slots.find((s) => s.horizon === "1h");
      const h4 = slots.find((s) => s.horizon === "4h");
      expect(h1).toBeDefined();
      expect(h4).toBeDefined();
      if (h1 && h4) {
        expect(t).toBeGreaterThanOrEqual(h1.startTime);
        expect(t).toBeLessThan(h1.cutoffTime);
        expect(h1.estimatedEndTime % 3600).toBe(0);
        expect(t).toBeGreaterThanOrEqual(h4.startTime);
        expect(t).toBeLessThan(h4.cutoffTime);
        expect(h4.estimatedEndTime % 14_400).toBe(0);
      }
    }
  });

  test("formats price-market titles cleanly as 'Will BTC be above $... at HH:MM UTC?'", () => {
    // 2026-12-08 16:00:00 UTC = 1_796_745_600
    const end1h = 1_796_745_600;
    const rules1h = buildPriceMarketRules("1h", 46_543_9700_0000n, end1h);
    expect(rules1h.question).toBe("Will BTC be above $46,543.97 at 16:00 UTC?");
    expect(rules1h.question).not.toMatch(/1H|4H|>=|≥/);

    // 2026-12-08 20:00:00 UTC = 1_796_760_000
    const end4h = 1_796_760_000;
    const rules4h = buildPriceMarketRules("4h", 95_000_0000_0000n, end4h);
    expect(rules4h.question).toBe("Will BTC be above $95,000.00 at 20:00 UTC?");
    expect(rules4h.question).not.toMatch(/1H|4H|>=|≥/);
    expect(rules4h.resolutionLogic).not.toContain("outcome 0");
    expect(rules4h.resolutionLogic).not.toContain("startPrice");

    const solRules = buildPriceMarketRules("1h", 5_909_390_617n, end1h, "SOL");
    expect(solRules.question).toBe("Will SOL be above $59.09 at 16:00 UTC?");
    expect(solRules.truthSources).toEqual(["https://pyth.network/price-feeds/crypto-sol-usd"]);
    expect(solRules.resolutionLogic).toContain("Pyth SOL/USD price");
    expect(solRules.question).not.toMatch(/1H|4H|>=|≥/);
  });

  test("enforces anti-sniper cutoffs: 20m before end on 1H and 60m before end on 4H", () => {
    // 2026-12-08 16:00:00 UTC (divisible by 4h -> emits both 1h and 4h slots)
    const boundary4h = 1_796_745_600;
    const slots = computeAlignedPriceSlots(boundary4h + 5);
    const slot1h = slots.find((s) => s.horizon === "1h");
    const slot4h = slots.find((s) => s.horizon === "4h");

    expect(slot1h).toBeDefined();
    expect(slot1h?.estimatedEndTime).toBe(boundary4h + 3600);
    expect(slot1h?.cutoffTime).toBe(boundary4h + 3600 - 1200); // 20m before end

    expect(slot4h).toBeDefined();
    expect(slot4h?.estimatedEndTime).toBe(boundary4h + 14_400);
    expect(slot4h?.cutoffTime).toBe(boundary4h + 14_400 - 3600); // 60m before end
  });

  test("launches and checkpoints BTC/USD and SOL/USD markets concurrently with per-asset slot idempotency", async () => {
    const slotStart = 1_796_742_000;
    let currentNowSec = slotStart + 10;
    let btcPrice8 = 48_500_0000_0000n;
    let solPrice8 = 59_0939_0617n;

    const onChainAccounts = new Map<string, Buffer>();
    const launchSpecs: SerializedInstructionSpec[] = [];
    const checkpointSpecs: SerializedInstructionSpec[] = [];

    const rpcPool: SolanaRpcPool = {
      endpoints: ["https://mock-rpc.local"],
      connections: [],
      call: async () => {
        throw new Error("unused");
      },
      getAccountInfo: async (address: string): Promise<AccountInfo<Buffer> | null> => {
        if (address === DEFAULT_PYTH_BTC_USD_FEED) {
          return {
            data: buildMockPythBuffer(btcPrice8, currentNowSec - 3, PYTH_BTC_USD_FEED_ID_HEX),
            executable: false,
            lamports: 1_000_000,
            owner: new PublicKey(PYTH_RECEIVER_PROGRAM_ID),
          };
        }
        if (address === DEFAULT_PYTH_SOL_USD_FEED) {
          return {
            data: buildMockPythBuffer(solPrice8, currentNowSec - 3, PYTH_SOL_USD_FEED_ID_HEX),
            executable: false,
            lamports: 1_000_000,
            owner: new PublicKey(PYTH_RECEIVER_PROGRAM_ID),
          };
        }
        const raw = onChainAccounts.get(address);
        return raw
          ? {
              data: raw,
              executable: false,
              lamports: 1_000_000,
              owner: new PublicKey(DEFAULT_PROGRAM_ID),
            }
          : null;
      },
      getMultipleAccountsInfo: async () => [],
      getProgramAccounts: async () => {
        const marketDisc = Buffer.from(BORSH_CODER.accounts.accountDiscriminator("Market"));
        return Array.from(onChainAccounts.entries())
          .filter(([, data]) => data.subarray(0, 8).equals(marketDisc))
          .map(([addr, data]) => ({
            pubkey: new PublicKey(addr),
            account: {
              data,
              executable: false,
              lamports: 1_000_000,
              owner: new PublicKey(DEFAULT_PROGRAM_ID),
            },
          }));
      },
      getSlot: async () => 1,
      getBalance: async () => 1_000_000_000n,
      sendSpecs: async (specs) => {
        for (const spec of specs) {
          const decoded = BORSH_CODER.instruction.decode(Buffer.from(spec.dataBase64, "base64"));
          if (decoded?.name === "create_market") {
            launchSpecs.push(spec);
            const marketPda = spec.accounts[3]?.pubkey;
            const pythAcc = spec.accounts[5]?.pubkey;
            const isSol = pythAcc === DEFAULT_PYTH_SOL_USD_FEED;
            const p = (decoded.data as { params: Record<string, unknown> }).params;
            if (marketPda) {
              const kindObj = p.kind as Record<string, unknown>;
              const kind = "Price4h" in kindObj || "price4h" in kindObj ? "Price4h" : "Price1h";
              onChainAccounts.set(
                marketPda,
                await encodeMockMarketAccount({
                  marketIdBytes: p.market_id as number[],
                  kind,
                  startTime: Number((p.start_time as BN).toString()),
                  cutoffTime: Number((p.cutoff_time as BN).toString()),
                  endTime: Number((p.end_time as BN).toString()),
                  startPrice8: isSol ? solPrice8 : btcPrice8,
                  rulesHashBytes: p.rules_hash as number[],
                  feedIdHex: isSol ? PYTH_SOL_USD_FEED_ID_HEX : PYTH_BTC_USD_FEED_ID_HEX,
                }),
              );
              const ringPda = derivePriceRingPda(DEFAULT_PROGRAM_ID, marketPda).toBase58();
              const ringBuf = Buffer.alloc(1427);
              Buffer.from(BORSH_CODER.accounts.accountDiscriminator("PriceRing")).copy(ringBuf, 0);
              new PublicKey(marketPda).toBuffer().copy(ringBuf, 8);
              Keypair.generate().publicKey.toBuffer().copy(ringBuf, 40);
              Buffer.from(
                (isSol ? PYTH_SOL_USD_FEED_ID_HEX : PYTH_BTC_USD_FEED_ID_HEX).replace(/^0x/, ""),
                "hex",
              ).copy(ringBuf, 72);
              ringBuf.writeUInt8(254, 114);
              onChainAccounts.set(ringPda, ringBuf);
            }
          } else if (decoded?.name === "post_price_checkpoint") {
            checkpointSpecs.push(spec);
          }
        }
        return { signature: `mock-sig-${launchSpecs.length}-${checkpointSpecs.length}`, logs: [] };
      },
    };

    const authority = Keypair.generate();
    const keeper = Keypair.generate();
    const config = makeWorkerConfig();

    const tick1 = await runKeeperTick({
      rpcPool,
      config,
      authorityKeypair: authority,
      keeperKeypair: keeper,
      dryRun: false,
      nowSec: currentNowSec,
    });
    // 2 BTC slots (1h, 4h) + 2 SOL slots (1h, 4h) = 4 launches + 4 initial checkpoints
    expect(tick1.skipped).toEqual([]);
    expect(tick1.launchedMarketIds).toHaveLength(4);
    expect(tick1.solPythPriceUsd).toBeCloseTo(59.09, 2);
    expect(
      launchSpecs.filter((s) => s.accounts[5]?.pubkey === DEFAULT_PYTH_BTC_USD_FEED),
    ).toHaveLength(2);
    expect(
      launchSpecs.filter((s) => s.accounts[5]?.pubkey === DEFAULT_PYTH_SOL_USD_FEED),
    ).toHaveLength(2);

    // Tick 2 after spot prices move: must skip all 4 existing (asset, kind, endTime) slots
    // and post checkpoints for all 4 markets with matching BTC vs SOL Pyth feed accounts
    currentNowSec += 150;
    btcPrice8 = 49_000_0000_0000n;
    solPrice8 = 61_5000_0000n;
    const tick2 = await runKeeperTick({
      rpcPool,
      config,
      authorityKeypair: authority,
      keeperKeypair: keeper,
      dryRun: false,
      nowSec: currentNowSec,
    });
    expect(tick2.launchedMarketIds).toHaveLength(0);
    expect(tick2.checkpointMarketIds).toHaveLength(4);
    expect(
      checkpointSpecs.filter((s) => s.accounts.some((a) => a.pubkey === DEFAULT_PYTH_SOL_USD_FEED)),
    ).toHaveLength(2);
    expect(
      checkpointSpecs.filter((s) => s.accounts.some((a) => a.pubkey === DEFAULT_PYTH_BTC_USD_FEED)),
    ).toHaveLength(2);
    expect(
      tick2.skipped.filter((s) => s.reason.includes("Slot already has a market")),
    ).toHaveLength(4);
    const btcLaunched = tick1.launchedMarketIds[0];
    const solLaunched = tick1.launchedMarketIds[2];
    expect(btcLaunched).toBeDefined();
    expect(solLaunched).toBeDefined();
    if (btcLaunched && solLaunched) {
      expect(deriveMarketPda(DEFAULT_PROGRAM_ID, btcLaunched).toBase58()).not.toBe(
        deriveMarketPda(DEFAULT_PROGRAM_ID, solLaunched).toBase58(),
      );
    }
  });
});
