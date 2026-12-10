import { describe, expect, test } from "bun:test";
import { BN } from "@anchor-lang/core";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  ARBITER_TIMEOUT_SEC,
  BORSH_CODER,
  buildArbitrateInstruction,
  DEFAULT_DEVNET_USDC_MINT,
  DEFAULT_PROGRAM_ID,
  deriveConfigPda,
  deriveMarketPda,
  derivePriceRingPda,
  deriveVaultPda,
  OUTCOME_DOWN,
  OUTCOME_UP,
  OUTCOME_VOID,
  PRICE_RING_SIZE,
  PYTH_BTC_USD_FEED_ID_HEX,
  type SerializedInstructionSpec,
} from "../../app/src/solana/program.ts";
import { loadWorkerConfig, type WorkerConfig } from "../src/config/env.ts";
import type { SolanaRpcPool } from "../src/lib/rpc-pool.ts";
import { computeArbitrationBondSplit, runArbiterTick } from "../src/services/arbiter.ts";

function makeArbiterConfig(): WorkerConfig {
  return {
    ...loadWorkerConfig("arbiter", { CHAIN_ID: "devnet" }),
    authorityKeypairRaw: null,
    keeperKeypairRaw: null,
    guardianKeypairRaw: null,
    resolverKeypairRaw: null,
    arbiterKeypairRaw: null,
    feedMaxStalenessSec: 120,
    maxConfBps: 100,
  };
}

function encodeRing(
  configPda: PublicKey,
  marketPk: PublicKey,
  cps: Array<{ timestamp: number; price: bigint; expo: number }>,
): Buffer {
  const feedBytes = Array.from(Buffer.from(PYTH_BTC_USD_FEED_ID_HEX.replace(/^0x/, ""), "hex"));
  const slots = Array.from({ length: PRICE_RING_SIZE }, () => ({
    timestamp: 0,
    price: 0n,
    expo: 0,
  }));
  let head = 0;
  let count = 0;
  let lastTs = 0;
  for (const cp of cps) {
    slots[head] = { timestamp: cp.timestamp, price: cp.price, expo: cp.expo };
    head = (head + 1) % PRICE_RING_SIZE;
    if (count < PRICE_RING_SIZE) count += 1;
    lastTs = cp.timestamp;
  }

  const buf = Buffer.alloc(1427);
  Buffer.from(BORSH_CODER.accounts.accountDiscriminator("PriceRing")).copy(buf, 0);
  marketPk.toBuffer().copy(buf, 8);
  configPda.toBuffer().copy(buf, 40);
  Buffer.from(feedBytes).copy(buf, 72);
  buf.writeUInt8(head & 0xff, 104);
  buf.writeUInt8(count & 0xff, 105);
  buf.writeBigInt64LE(BigInt(lastTs), 106);
  buf.writeUInt8(255, 114);
  for (let i = 0; i < PRICE_RING_SIZE; i++) {
    const cp = slots[i];
    const off = 115 + i * 20;
    buf.writeBigInt64LE(BigInt(cp?.timestamp ?? 0), off);
    buf.writeBigUInt64LE(cp?.price ?? 0n, off + 8);
    buf.writeInt32LE(cp?.expo ?? 0, off + 16);
  }
  return buf;
}

async function encodeDisputedMarket(params: {
  marketIdHex: `0x${string}`;
  kind: "Price1h" | "Price4h" | "TrendBinary";
  arbiter: PublicKey;
  proposer: PublicKey;
  disputer: PublicKey;
  startTime: number;
  cutoffTime: number;
  endTime: number;
  startPrice8: bigint;
  proposedOutcome: number;
  disputeTime: number;
  proposalBondUnits?: bigint;
  disputeBondUnits?: bigint;
  arbitrated?: boolean;
  resolvedOutcome?: number;
  evidenceHash?: string;
  counterEvidenceHash?: string;
}): Promise<{ marketPda: PublicKey; data: Buffer }> {
  const configPda = deriveConfigPda(DEFAULT_PROGRAM_ID);
  const marketPda = deriveMarketPda(DEFAULT_PROGRAM_ID, params.marketIdHex);
  const marketIdBytes = Array.from(Buffer.from(params.marketIdHex.slice(2), "hex"));
  const rulesHashBytes = new Array(32).fill(9);
  const kindVariant =
    params.kind === "Price1h"
      ? { Price1h: {} }
      : params.kind === "Price4h"
        ? { Price4h: {} }
        : { TrendBinary: {} };

  const data = await BORSH_CODER.accounts.encode("Market", {
    market_id: marketIdBytes,
    config: configPda,
    rules_hash: rulesHashBytes,
    kind: kindVariant,
    state: { Disputed: {} },
    start_time: new BN(params.startTime),
    cutoff_time: new BN(params.cutoffTime),
    end_time: new BN(params.endTime),
    dispute_window: new BN(86_400),
    source_timeout: new BN(86_400),
    twap_window: new BN(1800),
    seed: new BN(30_000_000),
    max_position: new BN(45_000_000),
    initial_prob_up_bps: 5000,
    reserve_up: new BN(33_960_000),
    reserve_down: new BN(26_501_767),
    vault_shares_up: new BN(0),
    vault_shares_down: new BN(0),
    shares_outstanding_up: new BN(0),
    shares_outstanding_down: new BN(3_498_233),
    collateral: new BN(33_960_000),
    fees_collected: new BN(40_000),
    volume: new BN(4_000_000),
    total_net_cost_basis: new BN(3_960_000),
    void_pool: new BN(0),
    void_total_basis: new BN(0),
    start_price: new BN(params.startPrice8.toString()),
    start_price_expo: -8,
    end_price: new BN(0),
    twap_cum_up: new BN(0),
    twap_last_ts: new BN(params.cutoffTime),
    frozen_twap_up: new BN(0),
    pause_time: new BN(0),
    proposed_outcome: params.proposedOutcome,
    resolved_outcome: params.resolvedOutcome ?? 255,
    proposer: params.proposer,
    disputer: params.disputer,
    arbiter: params.arbiter,
    proposed_at: new BN(params.endTime + 120),
    dispute_deadline: new BN(params.endTime + 120 + 86_400),
    dispute_time: new BN(params.disputeTime),
    proposal_bond: new BN((params.proposalBondUnits ?? 10_000_000n).toString()),
    dispute_bond: new BN((params.disputeBondUnits ?? 10_000_000n).toString()),
    is_fallback_proposal: false,
    is_rapid_void: false,
    arbitrated: Boolean(params.arbitrated),
    swept: false,
    bump: 255,
    feed_id: new Array(32).fill(0),
    _reserved: new Array(32).fill(0),
    evidence_hash: params.evidenceHash ?? "pyth:1796889595:4847023573964",
    counter_evidence_hash: params.counterEvidenceHash ?? "feature-test:dispute-2026-12-10",
  });

  return { marketPda, data };
}

async function createMockArbiterPool(params: {
  arbiter: PublicKey;
  marketEntries: Array<{
    marketPda: PublicKey;
    marketData: Buffer;
    ringData?: Buffer;
  }>;
}): Promise<{
  rpcPool: SolanaRpcPool;
  sentBatches: Array<{ specs: SerializedInstructionSpec[]; names: string[] }>;
}> {
  const programPk = new PublicKey(DEFAULT_PROGRAM_ID);
  const configPda = deriveConfigPda(DEFAULT_PROGRAM_ID);
  const vaultPda = deriveVaultPda(DEFAULT_PROGRAM_ID);
  const mintPk = new PublicKey(DEFAULT_DEVNET_USDC_MINT);
  const feedBytes = Array.from(Buffer.from(PYTH_BTC_USD_FEED_ID_HEX.replace(/^0x/, ""), "hex"));

  const configBuf = await BORSH_CODER.accounts.encode("Config", {
    authority: params.arbiter,
    keeper: params.arbiter,
    resolver: params.arbiter,
    arbiter: params.arbiter,
    usdc_mint: mintPk,
    vault_token_account: vaultPda,
    pyth_btc_feed_id: feedBytes,
    vault_balance: new BN("3841651372"),
    bond_balance: new BN("20000000"),
    total_fees_collected: new BN("3640700"),
    total_market_collateral: new BN("1404479640"),
    max_outflow_per_window: new BN("2000000000"),
    max_seed_per_market: new BN("500000000"),
    leak_used_outflow: new BN(0),
    leak_last_updated: new BN(1796889981),
    feed_max_staleness: new BN(300),
    price_heartbeat_secs: new BN(180),
    max_conf_bps: 100,
    paused: false,
    paused_at: new BN(0),
    bump: 255,
    vault_bump: 254,
    event_seq: new BN(10),
    guardian: params.arbiter,
    pyth_sol_feed_id: new Array(32).fill(0),
  });

  const accounts = new Map<string, { data: Buffer; owner: PublicKey }>();
  accounts.set(configPda.toBase58(), { data: configBuf, owner: programPk });

  for (const entry of params.marketEntries) {
    accounts.set(entry.marketPda.toBase58(), { data: entry.marketData, owner: programPk });
    if (entry.ringData) {
      const ringPda = derivePriceRingPda(DEFAULT_PROGRAM_ID, entry.marketPda);
      accounts.set(ringPda.toBase58(), { data: entry.ringData, owner: programPk });
    }
  }

  const sentBatches: Array<{ specs: SerializedInstructionSpec[]; names: string[] }> = [];
  const marketDiscBase58 = Buffer.from(BORSH_CODER.accounts.accountDiscriminator("Market"));

  const rpcPool: SolanaRpcPool = {
    endpoints: ["mock://devnet"],
    connections: [],
    call: async () => {
      throw new Error("raw call unused");
    },
    getAccountInfo: async (addr) => {
      const hit = accounts.get(addr);
      if (!hit) return null;
      return { data: hit.data, executable: false, lamports: 1_000_000, owner: hit.owner };
    },
    getMultipleAccountsInfo: async (addrs) =>
      addrs.map((a) => {
        const hit = accounts.get(a);
        return hit
          ? { data: hit.data, executable: false, lamports: 1_000_000, owner: hit.owner }
          : null;
      }),
    getProgramAccounts: async (_pid, filters) => {
      const out: Array<{
        pubkey: PublicKey;
        account: { data: Buffer; executable: false; lamports: number; owner: PublicKey };
      }> = [];
      for (const [k, v] of accounts.entries()) {
        if (filters && filters.length > 0 && !v.data.subarray(0, 8).equals(marketDiscBase58)) {
          continue;
        }
        out.push({
          pubkey: new PublicKey(k),
          account: { data: v.data, executable: false, lamports: 1_000_000, owner: v.owner },
        });
      }
      return out;
    },
    getSlot: async () => 531_534_500,
    getBalance: async () => 5_000_000_000n,
    sendSpecs: async (specs) => {
      const names = specs.map((s) => {
        const ix = BORSH_CODER.instruction.decode(Buffer.from(s.dataBase64, "base64"));
        return ix?.name ?? "unknown";
      });
      sentBatches.push({ specs: [...specs], names });
      return { signature: `sig-arbiter-${sentBatches.length}`, logs: [] };
    },
  };

  return { rpcPool, sentBatches };
}

describe("P1 Real Arbitration (workers + instruction safety)", () => {
  test("1. Mandatory live disputed case 0x243b... upholds DOWN (1) and slashes disputer bond", async () => {
    const arbiterKp = Keypair.generate();
    const proposer = new PublicKey("3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY");
    const disputer = new PublicKey("DuBUbGPAxRUnzTMnxibKVP9ZBY3ubjeCyjS8xUTvu8L5");
    const marketIdHex =
      "0x243b10b8d60d6fb352dd58d4510b0fdb73ea03abba5e674570c854ea19608f30" as const;

    const { marketPda, data } = await encodeDisputedMarket({
      marketIdHex,
      kind: "Price1h",
      arbiter: arbiterKp.publicKey,
      proposer,
      disputer,
      startTime: 1796886000,
      cutoffTime: 1796889300,
      endTime: 1796889600,
      startPrice8: 4_877_837_964_696n,
      proposedOutcome: OUTCOME_DOWN,
      disputeTime: 1796894109,
    });

    const ringData = encodeRing(deriveConfigPda(DEFAULT_PROGRAM_ID), marketPda, [
      { timestamp: 1796889595, price: 4_847_023_573_964n, expo: -8 },
      { timestamp: 1796889715, price: 4_848_000_000_000n, expo: -8 },
    ]);

    const { rpcPool, sentBatches } = await createMockArbiterPool({
      arbiter: arbiterKp.publicKey,
      marketEntries: [{ marketPda, marketData: data, ringData }],
    });

    const res = await runArbiterTick({
      rpcPool,
      config: makeArbiterConfig(),
      arbiterKeypair: arbiterKp,
      nowSec: 1796895000,
    });

    expect(res.arbitratedMarketIds).toEqual([marketIdHex]);
    expect(res.finalizedMarketIds).toEqual([marketIdHex]);
    expect(res.arbitrated).toHaveLength(1);
    expect(res.arbitrated[0]).toMatchObject({
      marketId: marketIdHex,
      rulingOutcome: OUTCOME_DOWN,
      proposedOutcome: OUTCOME_DOWN,
      proposalUpheld: true,
      refundBothBonds: false,
      endPrice: "4847023573964",
      proposerPayoutUnits: "15000000",
      disputerPayoutUnits: "0",
      vaultCutUnits: "5000000",
      finalized: true,
    });

    expect(sentBatches).toHaveLength(1);
    expect(sentBatches[0]?.names).toEqual(["arbitrate", "finalize_and_sweep"]);
    const firstSpec = sentBatches[0]?.specs[0];
    expect(firstSpec).toBeDefined();
    const arbIx = BORSH_CODER.instruction.decode(
      Buffer.from(firstSpec?.dataBase64 ?? "", "base64"),
    );
    expect(arbIx?.data as { ruling_outcome: number; refund_both_bonds: boolean }).toEqual({
      ruling_outcome: OUTCOME_DOWN,
      refund_both_bonds: false,
    });
  });

  test("2. Wrong proposal flipped: UP (0) proposed while endPrice < startPrice slashes proposer bond", async () => {
    const arbiterKp = Keypair.generate();
    const proposer = Keypair.generate().publicKey;
    const disputer = Keypair.generate().publicKey;
    const marketIdHex = `0x${"12".repeat(32)}` as const;

    const { marketPda, data } = await encodeDisputedMarket({
      marketIdHex,
      kind: "Price1h",
      arbiter: arbiterKp.publicKey,
      proposer,
      disputer,
      startTime: 1_700_000_000,
      cutoffTime: 1_700_002_400,
      endTime: 1_700_003_600,
      startPrice8: 5_000_000_000_000n,
      proposedOutcome: OUTCOME_UP,
      disputeTime: 1_700_003_800,
    });

    const ringData = encodeRing(deriveConfigPda(DEFAULT_PROGRAM_ID), marketPda, [
      { timestamp: 1_700_003_590, price: 4_950_000_000_000n, expo: -8 },
      { timestamp: 1_700_003_650, price: 4_960_000_000_000n, expo: -8 },
    ]);

    const { rpcPool } = await createMockArbiterPool({
      arbiter: arbiterKp.publicKey,
      marketEntries: [{ marketPda, marketData: data, ringData }],
    });

    const res = await runArbiterTick({
      rpcPool,
      config: makeArbiterConfig(),
      arbiterKeypair: arbiterKp,
      nowSec: 1_700_004_000,
    });

    expect(res.arbitrated[0]).toMatchObject({
      rulingOutcome: OUTCOME_DOWN,
      proposalUpheld: false,
      proposerPayoutUnits: "0",
      disputerPayoutUnits: "15000000",
      vaultCutUnits: "5000000",
    });
  });

  test("3. Exact tie at strike (endPrice === startPrice) rules UP (0)", async () => {
    const arbiterKp = Keypair.generate();
    const marketIdHex = `0x${"34".repeat(32)}` as const;

    const { marketPda, data } = await encodeDisputedMarket({
      marketIdHex,
      kind: "Price1h",
      arbiter: arbiterKp.publicKey,
      proposer: Keypair.generate().publicKey,
      disputer: Keypair.generate().publicKey,
      startTime: 1_700_000_000,
      cutoffTime: 1_700_002_400,
      endTime: 1_700_003_600,
      startPrice8: 5_000_000_000_000n,
      proposedOutcome: OUTCOME_UP,
      disputeTime: 1_700_003_700,
    });

    const ringData = encodeRing(deriveConfigPda(DEFAULT_PROGRAM_ID), marketPda, [
      { timestamp: 1_700_003_590, price: 5_000_000_000_000n, expo: -8 },
      { timestamp: 1_700_003_650, price: 4_999_000_000_000n, expo: -8 },
    ]);

    const { rpcPool } = await createMockArbiterPool({
      arbiter: arbiterKp.publicKey,
      marketEntries: [{ marketPda, marketData: data, ringData }],
    });

    const res = await runArbiterTick({
      rpcPool,
      config: makeArbiterConfig(),
      arbiterKeypair: arbiterKp,
      nowSec: 1_700_004_000,
    });

    expect(res.arbitrated[0]?.rulingOutcome).toBe(OUTCOME_UP);
    expect(res.arbitrated[0]?.proposalUpheld).toBe(true);
  });

  test("4. Missing or unbracketable PriceRing deterministically rules OUTCOME_VOID (2)", async () => {
    const arbiterKp = Keypair.generate();
    const marketIdHex = `0x${"56".repeat(32)}` as const;

    const { marketPda, data } = await encodeDisputedMarket({
      marketIdHex,
      kind: "Price4h",
      arbiter: arbiterKp.publicKey,
      proposer: Keypair.generate().publicKey,
      disputer: Keypair.generate().publicKey,
      startTime: 1_700_000_000,
      cutoffTime: 1_700_010_800,
      endTime: 1_700_014_400,
      startPrice8: 5_000_000_000_000n,
      proposedOutcome: OUTCOME_UP,
      disputeTime: 1_700_014_500,
    });

    const { rpcPool } = await createMockArbiterPool({
      arbiter: arbiterKp.publicKey,
      marketEntries: [{ marketPda, marketData: data }],
    });

    const res = await runArbiterTick({
      rpcPool,
      config: makeArbiterConfig(),
      arbiterKeypair: arbiterKp,
      nowSec: 1_700_015_000,
    });

    expect(res.arbitrated[0]?.rulingOutcome).toBe(OUTCOME_VOID);
    expect(res.arbitrated[0]?.isVoidFallback).toBe(true);
  });

  test("5. Disputed TrendBinary event market is NOT auto-arbitrated and emits manualRequired", async () => {
    const arbiterKp = Keypair.generate();
    const marketIdHex = `0x${"78".repeat(32)}` as const;
    const disputeTime = 1_700_080_000;

    const { marketPda, data } = await encodeDisputedMarket({
      marketIdHex,
      kind: "TrendBinary",
      arbiter: arbiterKp.publicKey,
      proposer: Keypair.generate().publicKey,
      disputer: Keypair.generate().publicKey,
      startTime: 1_700_000_000,
      cutoffTime: 1_700_070_000,
      endTime: 1_700_075_000,
      startPrice8: 0n,
      proposedOutcome: OUTCOME_UP,
      disputeTime,
      counterEvidenceHash: "https://reuters.com/counter-evidence",
    });

    const { rpcPool, sentBatches } = await createMockArbiterPool({
      arbiter: arbiterKp.publicKey,
      marketEntries: [{ marketPda, marketData: data }],
    });

    const res = await runArbiterTick({
      rpcPool,
      config: makeArbiterConfig(),
      arbiterKeypair: arbiterKp,
      nowSec: 1_700_081_000,
    });

    expect(sentBatches).toHaveLength(0);
    expect(res.arbitratedMarketIds).toEqual([]);
    expect(res.manualRequired).toHaveLength(1);
    expect(res.manualRequired[0]).toMatchObject({
      marketId: marketIdHex,
      kind: "TrendBinary",
      counterEvidenceHash: "https://reuters.com/counter-evidence",
      arbiterDeadline: disputeTime + ARBITER_TIMEOUT_SEC,
    });
  });

  test("6. Already arbitrated market skips arbitrate and submits only finalize_and_sweep", async () => {
    const arbiterKp = Keypair.generate();
    const marketIdHex = `0x${"9a".repeat(32)}` as const;

    const { marketPda, data } = await encodeDisputedMarket({
      marketIdHex,
      kind: "Price1h",
      arbiter: arbiterKp.publicKey,
      proposer: Keypair.generate().publicKey,
      disputer: Keypair.generate().publicKey,
      startTime: 1_700_000_000,
      cutoffTime: 1_700_002_400,
      endTime: 1_700_003_600,
      startPrice8: 5_000_000_000_000n,
      proposedOutcome: OUTCOME_DOWN,
      resolvedOutcome: OUTCOME_DOWN,
      arbitrated: true,
      disputeTime: 1_700_003_800,
    });

    const { rpcPool, sentBatches } = await createMockArbiterPool({
      arbiter: arbiterKp.publicKey,
      marketEntries: [{ marketPda, marketData: data }],
    });

    const res = await runArbiterTick({
      rpcPool,
      config: makeArbiterConfig(),
      arbiterKeypair: arbiterKp,
      nowSec: 1_700_004_000,
    });

    expect(res.arbitratedMarketIds).toEqual([]);
    expect(res.finalizedMarketIds).toEqual([marketIdHex]);
    expect(sentBatches).toHaveLength(1);
    expect(sentBatches[0]?.names).toEqual(["finalize_and_sweep"]);
  });

  test("7. Safety guards: mismatched arbiter, duplicate actors, instruction guards, and env key isolation", async () => {
    const onChainArbiter = Keypair.generate().publicKey;
    const wrongArbiterKp = Keypair.generate();
    const actor = Keypair.generate().publicKey;
    const marketIdHex1 = `0x${"bc".repeat(32)}` as const;
    const marketIdHex2 = `0x${"de".repeat(32)}` as const;

    const m1 = await encodeDisputedMarket({
      marketIdHex: marketIdHex1,
      kind: "Price1h",
      arbiter: onChainArbiter,
      proposer: Keypair.generate().publicKey,
      disputer: Keypair.generate().publicKey,
      startTime: 1_700_000_000,
      cutoffTime: 1_700_002_400,
      endTime: 1_700_003_600,
      startPrice8: 5_000_000_000_000n,
      proposedOutcome: OUTCOME_DOWN,
      disputeTime: 1_700_003_800,
    });

    const m2 = await encodeDisputedMarket({
      marketIdHex: marketIdHex2,
      kind: "Price1h",
      arbiter: wrongArbiterKp.publicKey,
      proposer: actor,
      disputer: actor,
      startTime: 1_700_000_000,
      cutoffTime: 1_700_002_400,
      endTime: 1_700_003_600,
      startPrice8: 5_000_000_000_000n,
      proposedOutcome: OUTCOME_DOWN,
      disputeTime: 1_700_003_800,
    });

    const { rpcPool, sentBatches } = await createMockArbiterPool({
      arbiter: onChainArbiter,
      marketEntries: [
        { marketPda: m1.marketPda, marketData: m1.data },
        { marketPda: m2.marketPda, marketData: m2.data },
      ],
    });

    const res = await runArbiterTick({
      rpcPool,
      config: makeArbiterConfig(),
      arbiterKeypair: wrongArbiterKp,
      nowSec: 1_700_004_000,
    });

    expect(sentBatches).toHaveLength(0);
    expect(res.arbitratedMarketIds).toEqual([]);
    expect(res.skipped).toHaveLength(2);
    expect(res.skipped[0]?.reason).toMatch(/does not match on-chain market\.arbiter/);
    expect(res.skipped[1]?.reason).toMatch(/identical/i);

    const p1 = Keypair.generate().publicKey;
    const p2 = Keypair.generate().publicKey;
    expect(() =>
      buildArbitrateInstruction({
        arbiter: onChainArbiter,
        marketIdHex: marketIdHex1,
        proposer: p1,
        disputer: p2,
        rulingOutcome: 3 as 0,
      }),
    ).toThrow(/InvalidOutcome/);

    expect(() =>
      buildArbitrateInstruction({
        arbiter: onChainArbiter,
        marketIdHex: marketIdHex1,
        proposer: p1,
        disputer: p1,
        rulingOutcome: 1,
      }),
    ).toThrow(/DuplicateTokenAccount/);

    const vaultPda = deriveVaultPda(DEFAULT_PROGRAM_ID);
    expect(() =>
      buildArbitrateInstruction({
        arbiter: onChainArbiter,
        marketIdHex: marketIdHex1,
        proposer: p1,
        disputer: p2,
        proposerUsdc: vaultPda,
        rulingOutcome: 1,
      }),
    ).toThrow(/DuplicateTokenAccount/);

    // Verify bond split helper for mutual refund
    expect(computeArbitrationBondSplit(10_000_000n, 10_000_000n, false, true)).toEqual({
      proposerPayoutUnits: 10_000_000n,
      disputerPayoutUnits: 10_000_000n,
      vaultCutUnits: 0n,
    });

    // Verify env key isolation for --mode=arbiter
    const arbiterCfg = loadWorkerConfig("arbiter", {
      CHAIN_ID: "devnet",
      ARBITER_KEYPAIR_JSON: "[1,2,3]",
      KEEPER_KEYPAIR_JSON: "[4,5,6]",
      RESOLVER_KEYPAIR_JSON: "[7,8,9]",
    });
    expect(arbiterCfg.arbiterKeypairRaw).toBe("[1,2,3]");
    expect(arbiterCfg.keeperKeypairRaw).toBeNull();
    expect(arbiterCfg.resolverKeypairRaw).toBeNull();
    expect(arbiterCfg.authorityKeypairRaw).toBeNull();
  });
});
