import { describe, expect, test } from "bun:test";
import { BN } from "@anchor-lang/core";
import { AccountLayout, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { type AccountInfo, Keypair, PublicKey } from "@solana/web3.js";
import {
  BORSH_CODER,
  DEFAULT_DEVNET_USDC_MINT,
  DEFAULT_DISPUTE_WINDOW_SEC,
  DEFAULT_PROGRAM_ID,
  DEFAULT_PYTH_BTC_USD_FEED,
  decodeMarketAccount,
  decodePriceRingAccount,
  deriveConfigPda,
  derivePriceRingPda,
  deriveUsdcAta,
  deriveVaultPda,
  OUTCOME_UP,
  OUTCOME_VOID,
  PRICE_RING_SIZE,
  PYTH_BTC_USD_FEED_ID_HEX,
  PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
  PYTH_RECEIVER_PROGRAM_ID,
  parsePythPriceUpdateV2,
} from "../../app/src/solana/program.ts";
import { loadWorkerConfig, type WorkerConfig } from "../src/config/env.ts";
import type { SolanaRpcPool } from "../src/lib/rpc-pool.ts";
import { runResolverTick } from "../src/services/curator-resolver.ts";
import { runKeeperTick } from "../src/services/price-engine.ts";

function buildMockPythBuffer(price8: bigint, publishTime: number): Buffer {
  const buf = Buffer.alloc(134);
  Buffer.from(PYTH_PRICE_UPDATE_V2_DISCRIMINATOR).copy(buf, 0);
  buf.writeUInt8(1, 40);
  Buffer.from(PYTH_BTC_USD_FEED_ID_HEX.replace(/^0x/, ""), "hex").copy(buf, 41);
  buf.writeBigInt64LE(price8, 73);
  buf.writeBigUInt64LE(10_0000_0000n, 81);
  buf.writeInt32LE(-8, 89);
  buf.writeBigInt64LE(BigInt(publishTime), 93);
  return buf;
}

function buildSplTokenAccountBuffer(mint: PublicKey, owner: PublicKey, amount: bigint): Buffer {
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

function makeWorkerConfig(): WorkerConfig {
  return {
    chainId: "devnet",
    allowMainnetBroadcast: false,
    rpcUrl: "https://api.devnet.solana.com",
    fallbackRpcUrls: [],
    privateRpcUrl: null,
    privateRpcFallbackUrl: null,
    programId: DEFAULT_PROGRAM_ID,
    usdcMint: DEFAULT_DEVNET_USDC_MINT,
    pythBtcUsdFeed: DEFAULT_PYTH_BTC_USD_FEED,
    authorityKeypairRaw: null,
    keeperKeypairRaw: null,
    guardianKeypairRaw: null,
    resolverKeypairRaw: null,
    pollIntervalMs: 15_000,
    checkpointIntervalSec: 120,
    feedMaxStalenessSec: 120,
    maxConfBps: 100,
    minKeeperSolLamports: 50_000_000n,
    activeFloatUnits: 0n,
    alertWebhookUrl: null,
    llmTiers: [],
    llmTimeoutMs: 15_000,
  };
}

interface SimulatedChain {
  rpcPool: SolanaRpcPool;
  accounts: Map<string, { data: Buffer; owner: PublicKey }>;
  executedInstructions: string[];
  setNow(ts: number): void;
  setPyth(price8: bigint, publishTime: number): void;
  putMarketAndRing(params: {
    marketPda: string;
    marketIdBytes: number[];
    kind: "Price1h" | "Price4h";
    state?: "Active" | "Closed";
    startTime: number;
    cutoffTime: number;
    endTime: number;
    startPrice8: bigint;
    rulesHashBytes: number[];
    checkpoints?: Array<{ timestamp: number; price: bigint; expo: number }>;
  }): Promise<void>;
}

async function createSimulatedChain(params: {
  authority: PublicKey;
  keeper: PublicKey;
  resolver: PublicKey;
  arbiter?: PublicKey;
  initialNowSec: number;
  initialPythPrice8: bigint;
}): Promise<SimulatedChain> {
  const accounts = new Map<string, { data: Buffer; owner: PublicKey }>();
  const executedInstructions: string[] = [];
  let nowSec = params.initialNowSec;
  let pythPrice8 = params.initialPythPrice8;
  let pythPublishTime = params.initialNowSec - 5;

  const programPk = new PublicKey(DEFAULT_PROGRAM_ID);
  const mintPk = new PublicKey(DEFAULT_DEVNET_USDC_MINT);
  const configPda = deriveConfigPda(DEFAULT_PROGRAM_ID);
  const vaultPda = deriveVaultPda(DEFAULT_PROGRAM_ID);
  const arbiter = params.arbiter ?? params.authority;
  const feedBytes = Array.from(Buffer.from(PYTH_BTC_USD_FEED_ID_HEX.replace(/^0x/, ""), "hex"));

  const configBuf = await BORSH_CODER.accounts.encode("Config", {
    authority: params.authority,
    keeper: params.keeper,
    resolver: params.resolver,
    arbiter,
    usdc_mint: mintPk,
    vault_token_account: vaultPda,
    pyth_btc_feed_id: feedBytes,
    vault_balance: new BN(5_000_000_000),
    bond_balance: new BN(0),
    total_fees_collected: new BN(0),
    total_market_collateral: new BN(0),
    max_outflow_per_window: new BN(2_000_000_000),
    max_seed_per_market: new BN(500_000_000),
    leak_used_outflow: new BN(0),
    leak_last_updated: new BN(nowSec),
    feed_max_staleness: new BN(300),
    price_heartbeat_secs: new BN(180),
    max_conf_bps: 100,
    paused: false,
    paused_at: new BN(0),
    bump: 255,
    vault_bump: 254,
    event_seq: new BN(1),
    _reserved: new Array(64).fill(0),
  });
  accounts.set(configPda.toBase58(), { data: configBuf, owner: programPk });

  // Fund USDC ATAs for resolver and keeper so bond checks pass
  for (const owner of [params.resolver, params.keeper]) {
    const ata = deriveUsdcAta(owner, mintPk);
    accounts.set(ata.toBase58(), {
      data: buildSplTokenAccountBuffer(mintPk, owner, 500_000_000n),
      owner: TOKEN_PROGRAM_ID,
    });
  }

  function encodeRingState(paramsState: {
    marketPk: PublicKey;
    head: number;
    count: number;
    lastTimestamp: number;
    checkpoints: Array<{ timestamp: number; price: bigint; expo: number }>;
  }): Buffer {
    const buf = Buffer.alloc(1427);
    Buffer.from(BORSH_CODER.accounts.accountDiscriminator("PriceRing")).copy(buf, 0);
    paramsState.marketPk.toBuffer().copy(buf, 8);
    configPda.toBuffer().copy(buf, 40);
    Buffer.from(feedBytes).copy(buf, 72);
    buf.writeUInt8(paramsState.head & 0xff, 104);
    buf.writeUInt8(paramsState.count & 0xff, 105);
    buf.writeBigInt64LE(BigInt(paramsState.lastTimestamp), 106);
    buf.writeUInt8(255, 114);
    for (let i = 0; i < PRICE_RING_SIZE; i++) {
      const cp = paramsState.checkpoints[i];
      const off = 115 + i * 20;
      buf.writeBigInt64LE(BigInt(cp?.timestamp ?? 0), off);
      buf.writeBigUInt64LE(cp?.price ?? 0n, off + 8);
      buf.writeInt32LE(cp?.expo ?? 0, off + 16);
    }
    return buf;
  }

  function encodeRing(
    marketPk: PublicKey,
    cps: Array<{ timestamp: number; price: bigint; expo: number }>,
  ): Buffer {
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
    return encodeRingState({
      marketPk,
      head,
      count,
      lastTimestamp: lastTs,
      checkpoints: slots,
    });
  }

  async function putMarketAndRing(p: {
    marketPda: string;
    marketIdBytes: number[];
    kind: "Price1h" | "Price4h";
    state?: "Active" | "Closed";
    startTime: number;
    cutoffTime: number;
    endTime: number;
    startPrice8: bigint;
    rulesHashBytes: number[];
    checkpoints?: Array<{ timestamp: number; price: bigint; expo: number }>;
  }) {
    const marketPk = new PublicKey(p.marketPda);
    const stateVariant = p.state === "Closed" ? { Closed: {} } : { Active: {} };
    const mBuf = await BORSH_CODER.accounts.encode("Market", {
      market_id: p.marketIdBytes,
      config: configPda,
      rules_hash: p.rulesHashBytes,
      kind: p.kind === "Price1h" ? { Price1h: {} } : { Price4h: {} },
      state: stateVariant,
      start_time: new BN(p.startTime),
      cutoff_time: new BN(p.cutoffTime),
      end_time: new BN(p.endTime),
      dispute_window: new BN(0),
      source_timeout: new BN(86_400),
      twap_window: new BN(p.kind === "Price1h" ? 1800 : 3600),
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
      start_price: new BN(p.startPrice8.toString()),
      start_price_expo: -8,
      end_price: new BN(0),
      twap_cum_up: new BN(0),
      twap_last_ts: new BN(p.startTime),
      frozen_twap_up: new BN(0),
      pause_time: new BN(0),
      proposed_outcome: 255,
      resolved_outcome: 255,
      proposer: PublicKey.default,
      disputer: PublicKey.default,
      arbiter,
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
      _reserved: new Array(64).fill(0),
      evidence_hash: "",
      counter_evidence_hash: "",
    });
    accounts.set(p.marketPda, { data: mBuf, owner: programPk });

    const ringPda = derivePriceRingPda(DEFAULT_PROGRAM_ID, marketPk).toBase58();
    const rBuf = encodeRing(marketPk, p.checkpoints ?? []);
    accounts.set(ringPda, { data: rBuf, owner: programPk });
  }

  const marketDisc = Buffer.from(BORSH_CODER.accounts.accountDiscriminator("Market"));

  const rpcPool: SolanaRpcPool = {
    endpoints: ["https://mock-rpc.local"],
    connections: [],
    call: async () => {
      throw new Error("call() unused in mock");
    },
    getAccountInfo: async (address: string): Promise<AccountInfo<Buffer> | null> => {
      if (address === DEFAULT_PYTH_BTC_USD_FEED) {
        return {
          data: buildMockPythBuffer(pythPrice8, pythPublishTime),
          executable: false,
          lamports: 1_000_000,
          owner: new PublicKey(PYTH_RECEIVER_PROGRAM_ID),
        };
      }
      const entry = accounts.get(address);
      if (!entry) return null;
      return {
        data: entry.data,
        executable: false,
        lamports: 1_000_000,
        owner: entry.owner,
      };
    },
    getMultipleAccountsInfo: async (addrs) =>
      Promise.all(addrs.map((a) => rpcPool.getAccountInfo(a))),
    getProgramAccounts: async (_progId, filters) => {
      const out: Array<{ pubkey: PublicKey; account: AccountInfo<Buffer> }> = [];
      for (const [addr, entry] of accounts.entries()) {
        if (!entry.owner.equals(programPk)) continue;
        if (filters && filters.length > 0) {
          // Match Market discriminator
          if (!entry.data.subarray(0, 8).equals(marketDisc)) continue;
        }
        out.push({
          pubkey: new PublicKey(addr),
          account: {
            data: entry.data,
            executable: false,
            lamports: 1_000_000,
            owner: entry.owner,
          },
        });
      }
      return out;
    },
    getSlot: async () => 100,
    getBalance: async () => 2_000_000_000n,
    sendSpecs: async (specs, signers) => {
      for (const spec of specs) {
        const decoded = BORSH_CODER.instruction.decode(Buffer.from(spec.dataBase64, "base64"));
        if (!decoded) throw new Error("Failed to decode instruction");
        executedInstructions.push(decoded.name);

        if (decoded.name === "create_market") {
          const marketPda = spec.accounts[3]?.pubkey;
          if (!marketPda) throw new Error("Missing market account");
          const p = (decoded.data as { params: Record<string, unknown> }).params;
          const kindObj = p.kind as Record<string, unknown>;
          const kind = "Price4h" in kindObj || "price4h" in kindObj ? "Price4h" : "Price1h";
          await putMarketAndRing({
            marketPda,
            marketIdBytes: p.market_id as number[],
            kind,
            startTime: Number((p.start_time as BN).toString()),
            cutoffTime: Number((p.cutoff_time as BN).toString()),
            endTime: Number((p.end_time as BN).toString()),
            startPrice8: pythPrice8,
            rulesHashBytes: p.rules_hash as number[],
            checkpoints: [],
          });
        } else if (decoded.name === "close_trading") {
          const marketPda = spec.accounts[2]?.pubkey;
          if (!marketPda) throw new Error("Missing market account");
          const entry = accounts.get(marketPda);
          if (!entry) throw new Error("Market not found");
          const raw = BORSH_CODER.accounts.decode("Market", entry.data) as Record<string, unknown>;
          if (nowSec < Number((raw.cutoff_time as BN).toString())) {
            throw new Error("CutoffNotReached");
          }
          raw.state = { Closed: {} };
          accounts.set(marketPda, {
            data: await BORSH_CODER.accounts.encode("Market", raw),
            owner: programPk,
          });
        } else if (decoded.name === "post_price_checkpoint") {
          const marketPda = spec.accounts[2]?.pubkey;
          const ringPda = spec.accounts[3]?.pubkey;
          if (!marketPda || !ringPda) throw new Error("Missing market/ring account");
          const ringEntry = accounts.get(ringPda);
          if (!ringEntry) throw new Error("Ring not found");
          const pythParsed = parsePythPriceUpdateV2(
            buildMockPythBuffer(pythPrice8, pythPublishTime),
            PYTH_RECEIVER_PROGRAM_ID,
          );
          const decodedRing = decodePriceRingAccount(ringPda, ringEntry.data);
          if (pythParsed.publishTime <= decodedRing.lastTimestamp) {
            throw new Error("PriceCheckpointNotMonotonic");
          }
          const cps = [...decodedRing.checkpoints];
          cps[decodedRing.head] = {
            timestamp: pythParsed.publishTime,
            price: pythParsed.price,
            expo: pythParsed.exponent,
          };
          accounts.set(ringPda, {
            data: encodeRingState({
              marketPk: new PublicKey(marketPda),
              head: (decodedRing.head + 1) % PRICE_RING_SIZE,
              count: Math.min(PRICE_RING_SIZE, decodedRing.count + 1),
              lastTimestamp: pythParsed.publishTime,
              checkpoints: cps,
            }),
            owner: programPk,
          });
        } else if (decoded.name === "propose_outcome") {
          const proposerPk = signers[0]?.publicKey;
          const marketPda = spec.accounts[2]?.pubkey;
          const ringPda = spec.accounts[6]?.pubkey;
          if (!proposerPk || !marketPda || !ringPda) throw new Error("Missing accounts");
          const mEntry = accounts.get(marketPda);
          if (!mEntry) throw new Error("Market not found");
          const raw = BORSH_CODER.accounts.decode("Market", mEntry.data) as Record<string, unknown>;
          const d = decoded.data as { outcome: number; evidence_hash: string };
          const endTime = Number((raw.end_time as BN).toString());
          if (nowSec < endTime) throw new Error("NotYetResolvable");

          const isFallback = nowSec >= endTime + 43_200;
          if (!isFallback && !proposerPk.equals(params.resolver)) {
            throw new Error("Unauthorized");
          }

          if (d.outcome !== OUTCOME_VOID) {
            if (ringPda === DEFAULT_PROGRAM_ID) throw new Error("MissingAccount: PriceRing");
            const rEntry = accounts.get(ringPda);
            if (!rEntry) throw new Error("MissingAccount: PriceRing");
            const ring = decodePriceRingAccount(ringPda, rEntry.data);
            // Verify on-chain bracketing
            const count = Math.min(ring.count, PRICE_RING_SIZE);
            const start = count < PRICE_RING_SIZE ? 0 : ring.head % PRICE_RING_SIZE;
            let matchedPrev: { timestamp: number; price: bigint; expo: number } | null = null;
            for (let i = 0; i < count - 1; i++) {
              const prev = ring.checkpoints[(start + i) % PRICE_RING_SIZE];
              const next = ring.checkpoints[(start + i + 1) % PRICE_RING_SIZE];
              if (prev && next && prev.timestamp <= endTime && next.timestamp > endTime) {
                matchedPrev = prev;
                break;
              }
            }
            if (!matchedPrev) throw new Error("PriceCheckpointNotBracketing");
            if (endTime - matchedPrev.timestamp > 360) throw new Error("PythPriceStale");
            const startPrice = BigInt((raw.start_price as BN).toString());
            const expected = matchedPrev.price >= startPrice ? 0 : 1;
            if (d.outcome !== expected) throw new Error("OutcomeMismatchWithOracle");
            raw.end_price = new BN(matchedPrev.price.toString());
          }

          raw.state = { Proposed: {} };
          raw.proposed_outcome = d.outcome;
          raw.proposer = proposerPk;
          raw.proposed_at = new BN(nowSec);
          raw.dispute_deadline = new BN(nowSec + DEFAULT_DISPUTE_WINDOW_SEC);
          raw.proposal_bond = new BN(10_000_000);
          raw.evidence_hash = d.evidence_hash;
          raw.is_fallback_proposal = isFallback;
          accounts.set(marketPda, {
            data: await BORSH_CODER.accounts.encode("Market", raw),
            owner: programPk,
          });
        } else if (decoded.name === "finalize_and_sweep") {
          const marketPda = spec.accounts[2]?.pubkey;
          if (!marketPda) throw new Error("Missing market account");
          const mEntry = accounts.get(marketPda);
          if (!mEntry) throw new Error("Market not found");
          const raw = BORSH_CODER.accounts.decode("Market", mEntry.data) as Record<string, unknown>;
          const deadline = Number((raw.dispute_deadline as BN).toString());
          if (nowSec <= deadline) throw new Error("DisputeWindowOpen");
          const outcome = Number(raw.proposed_outcome);
          raw.resolved_outcome = outcome;
          raw.state = outcome === OUTCOME_VOID ? { Void: {} } : { Final: {} };
          raw.swept = true;
          raw.proposal_bond = new BN(0);
          accounts.set(marketPda, {
            data: await BORSH_CODER.accounts.encode("Market", raw),
            owner: programPk,
          });
        }
      }
      return { signature: `sig-${executedInstructions.length}`, logs: [] };
    },
  };

  return {
    rpcPool,
    accounts,
    executedInstructions,
    setNow(ts: number) {
      nowSec = ts;
    },
    setPyth(p8: bigint, pubTs: number) {
      pythPrice8 = p8;
      pythPublishTime = pubTs;
    },
    putMarketAndRing,
  };
}

describe("Automated Price Market Settlement Lifecycle & Fallback Voiding", () => {
  test("loadWorkerConfig accepts *_KEYPAIR_JSON env vars while preserving per-mode role isolation", () => {
    const resolverCfg = loadWorkerConfig("resolver", {
      CHAIN_ID: "devnet",
      RESOLVER_KEYPAIR_JSON: "[1,2,3]",
      KEEPER_KEYPAIR_JSON: "[4,5,6]",
    });
    expect(resolverCfg.resolverKeypairRaw).toBe("[1,2,3]");
    expect(resolverCfg.keeperKeypairRaw).toBeNull();

    const keeperCfg = loadWorkerConfig("keeper", {
      CHAIN_ID: "devnet",
      KEEPER_KEYPAIR_JSON: "[4,5,6]",
      RESOLVER_KEYPAIR_JSON: "[1,2,3]",
    });
    expect(keeperCfg.keeperKeypairRaw).toBe("[4,5,6]");
    expect(keeperCfg.authorityKeypairRaw).toBe("[4,5,6]");
    expect(keeperCfg.resolverKeypairRaw).toBeNull();
  });

  test("ended price market flows automatically through close -> post-end checkpoint -> propose_outcome -> finalize without ring eviction", async () => {
    // 15:00-16:00 UTC non-4h slot
    const slotStart = 1_796_742_000;
    const cutoffTime = slotStart + 3300;
    const endTime = slotStart + 3600;

    const authority = Keypair.generate();
    const keeper = Keypair.generate();
    const resolver = Keypair.generate();
    const workerCfg = makeWorkerConfig();

    const chain = await createSimulatedChain({
      authority: authority.publicKey,
      keeper: keeper.publicKey,
      resolver: resolver.publicKey,
      initialNowSec: slotStart + 10,
      initialPythPrice8: 46_500_0000_0000n,
    });

    // 1. Launch market at slotStart + 10 (strike = $46,500.00)
    const launchRes = await runKeeperTick({
      rpcPool: chain.rpcPool,
      config: workerCfg,
      authorityKeypair: authority,
      keeperKeypair: keeper,
      nowSec: slotStart + 10,
    });
    expect(launchRes.launchedMarketIds).toHaveLength(1);
    const launchedId = launchRes.launchedMarketIds[0];
    if (!launchedId) throw new Error("expected launched marketId");

    // Find the launched market PDA
    const marketsAfterLaunch = await chain.rpcPool.getProgramAccounts(DEFAULT_PROGRAM_ID, [
      { memcmp: { offset: 0, bytes: "" } },
    ]);
    const marketPda = marketsAfterLaunch[0]?.pubkey.toBase58();
    if (!marketPda) throw new Error("expected market PDA");
    const ringPda = derivePriceRingPda(DEFAULT_PROGRAM_ID, marketPda).toBase58();

    // 2. Past cutoffTime (3550s into hour, 50s before endTime): keeper closes trading and records prev checkpoint ($47,100.00)
    chain.setNow(slotStart + 3550);
    chain.setPyth(47_100_0000_0000n, slotStart + 3548);
    await runKeeperTick({
      rpcPool: chain.rpcPool,
      config: workerCfg,
      authorityKeypair: authority,
      keeperKeypair: keeper,
      nowSec: slotStart + 3550,
    });

    const closedMarket = decodeMarketAccount(
      marketPda,
      (await chain.rpcPool.getAccountInfo(marketPda))?.data ?? Buffer.alloc(0),
    );
    expect(closedMarket.state).toBe("Closed");

    // 3. 10s after endTime BEFORE post-endTime checkpoint lands: resolver MUST wait (not prematurely VOID!)
    chain.setNow(endTime + 10);
    const earlyResolve = await runResolverTick({
      rpcPool: chain.rpcPool,
      config: workerCfg,
      resolverKeypair: resolver,
      nowSec: endTime + 10,
    });
    expect(earlyResolve.proposedMarketIds).toHaveLength(0);

    // 4. Keeper ticks at endTime + 15s: records ONE post-endTime checkpoint (endTime + 12s)
    chain.setNow(endTime + 15);
    chain.setPyth(47_150_0000_0000n, endTime + 12);
    const postEndKeeper = await runKeeperTick({
      rpcPool: chain.rpcPool,
      config: workerCfg,
      authorityKeypair: authority,
      keeperKeypair: keeper,
      nowSec: endTime + 15,
    });
    expect(postEndKeeper.checkpointMarketIds).toContain(launchedId);

    const ringAfterEnd = decodePriceRingAccount(
      ringPda,
      (await chain.rpcPool.getAccountInfo(ringPda))?.data ?? Buffer.alloc(0),
    );
    const frozenRingCount = ringAfterEnd.count;
    expect(frozenRingCount).toBeGreaterThanOrEqual(2);

    // 5. Even if 70 more keeper ticks run before resolver runs, keeper MUST stop pushing checkpoints
    //    into this ended market's PriceRing so the endTime bracketing pair is NEVER evicted!
    for (let step = 1; step <= 70; step++) {
      const t = endTime + 15 + step * 60;
      chain.setNow(t);
      chain.setPyth(47_200_0000_0000n + BigInt(step) * 1_0000_0000n, t - 2);
      const tick = await runKeeperTick({
        rpcPool: chain.rpcPool,
        config: workerCfg,
        authorityKeypair: authority,
        keeperKeypair: keeper,
        nowSec: t,
      });
      expect(tick.checkpointMarketIds).not.toContain(launchedId);
    }

    const ringAfter70Ticks = decodePriceRingAccount(
      ringPda,
      (await chain.rpcPool.getAccountInfo(ringPda))?.data ?? Buffer.alloc(0),
    );
    expect(ringAfter70Ticks.count).toBe(frozenRingCount);

    // 6. Resolver tick automatically proposes OUTCOME_UP (0) from the preserved PriceRing pair
    //    (and also proposes the subsequent hourly slot market that launched and ended during the 70m window!)
    const resolveTickTs = endTime + 15 + 70 * 60 + 5;
    chain.setNow(resolveTickTs);
    const propRes = await runResolverTick({
      rpcPool: chain.rpcPool,
      config: workerCfg,
      resolverKeypair: resolver,
      nowSec: resolveTickTs,
    });
    expect(propRes.proposedMarketIds).toContain(launchedId);

    const proposedMarket = decodeMarketAccount(
      marketPda,
      (await chain.rpcPool.getAccountInfo(marketPda))?.data ?? Buffer.alloc(0),
    );
    expect(proposedMarket.state).toBe("Proposed");
    expect(proposedMarket.proposedOutcome).toBe(OUTCOME_UP);
    expect(proposedMarket.endPrice).toBe(47_100_0000_0000n);

    // 7. Resolver tick after disputeDeadline automatically finalizes and sweeps -> Final
    const finalizeTs = proposedMarket.disputeDeadline + 2;
    chain.setNow(finalizeTs);
    const finRes = await runResolverTick({
      rpcPool: chain.rpcPool,
      config: workerCfg,
      resolverKeypair: resolver,
      nowSec: finalizeTs,
    });
    expect(finRes.finalizedMarketIds).toContain(launchedId);

    const finalMarket = decodeMarketAccount(
      marketPda,
      (await chain.rpcPool.getAccountInfo(marketPda))?.data ?? Buffer.alloc(0),
    );
    expect(finalMarket.state).toBe("Final");
    expect(finalMarket.resolvedOutcome).toBe(OUTCOME_UP);
    expect(finalMarket.swept).toBe(true);
    expect(cutoffTime).toBeLessThan(endTime);
  });

  test("older ended markets missing bracketing checkpoints automatically propose OUTCOME_VOID fallback and finalize to Void", async () => {
    const sharedRole = Keypair.generate();
    const workerCfg = makeWorkerConfig();
    const oldStart = 1_796_742_000; // 15:00 UTC
    const oldCutoff = oldStart + 3300;
    const oldEnd = oldStart + 3600; // 16:00 UTC

    const chain = await createSimulatedChain({
      authority: sharedRole.publicKey,
      keeper: sharedRole.publicKey,
      resolver: sharedRole.publicKey,
      initialNowSec: oldEnd + 7200, // 18:00 UTC (2 hours after endTime)
      initialPythPrice8: 47_400_0000_0000n,
    });

    // Reproduce 12:00 / 16:00 UTC Devnet state: market ended at 16:00, state still Active,
    // PriceRing only has post-endTime observations (17:10 and 17:12 UTC) -> unbracketable!
    const stuckIdBytes = new Array(32).fill(0xab);
    const stuckIdHex = `0x${"ab".repeat(32)}` as const;
    const stuckMarketPda = (await import("../../app/src/solana/program.ts"))
      .deriveMarketPda(DEFAULT_PROGRAM_ID, stuckIdHex)
      .toBase58();
    await chain.putMarketAndRing({
      marketPda: stuckMarketPda,
      marketIdBytes: stuckIdBytes,
      kind: "Price1h",
      state: "Active",
      startTime: oldStart,
      cutoffTime: oldCutoff,
      endTime: oldEnd,
      startPrice8: 46_500_0000_0000n,
      rulesHashBytes: new Array(32).fill(0x11),
      checkpoints: [
        { timestamp: oldEnd + 4200, price: 46_300_0000_0000n, expo: -8 },
        { timestamp: oldEnd + 4320, price: 46_350_0000_0000n, expo: -8 },
      ],
    });

    // Resolver automatically proposes OUTCOME_VOID (2) without PriceRing bracketing
    const propRes = await runResolverTick({
      rpcPool: chain.rpcPool,
      config: workerCfg,
      resolverKeypair: sharedRole,
      nowSec: oldEnd + 7200,
    });
    expect(propRes.proposedMarketIds).toContain(stuckIdHex);

    const proposed = decodeMarketAccount(
      stuckMarketPda,
      (await chain.rpcPool.getAccountInfo(stuckMarketPda))?.data ?? Buffer.alloc(0),
    );
    expect(proposed.state).toBe("Proposed");
    expect(proposed.proposedOutcome).toBe(OUTCOME_VOID);
    expect(proposed.evidenceHash).toContain("void:");

    // After dispute window, finalizes to Void (swept = true) so traders can redeem_void
    const finTs = proposed.disputeDeadline + 2;
    chain.setNow(finTs);
    const finRes = await runResolverTick({
      rpcPool: chain.rpcPool,
      config: workerCfg,
      resolverKeypair: sharedRole,
      nowSec: finTs,
    });
    expect(finRes.finalizedMarketIds).toContain(stuckIdHex);

    const voided = decodeMarketAccount(
      stuckMarketPda,
      (await chain.rpcPool.getAccountInfo(stuckMarketPda))?.data ?? Buffer.alloc(0),
    );
    expect(voided.state).toBe("Void");
    expect(voided.resolvedOutcome).toBe(OUTCOME_VOID);
    expect(voided.swept).toBe(true);
  });

  test("single-key Devnet setup (keeper === config.resolver) settles ended markets directly inside runKeeperTick", async () => {
    const devnetOperator = Keypair.generate();
    const workerCfg = makeWorkerConfig();
    const startTime = 1_796_749_200; // 17:00 UTC
    const cutoffTime = startTime + 3300;
    const endTime = startTime + 3600; // 18:00 UTC

    const chain = await createSimulatedChain({
      authority: devnetOperator.publicKey,
      keeper: devnetOperator.publicKey,
      resolver: devnetOperator.publicKey,
      initialNowSec: endTime + 20,
      initialPythPrice8: 47_000_0000_0000n,
    });

    // Market has pre-endTime checkpoint at endTime - 40s, waiting for post-endTime checkpoint + proposal
    const marketIdHex = `0x${"cd".repeat(32)}` as const;
    const marketPda = new PublicKey(
      // Use deterministic deriveMarketPda so propose_outcome PDA derivation matches!
      (await import("../../app/src/solana/program.ts")).deriveMarketPda(
        DEFAULT_PROGRAM_ID,
        marketIdHex,
      ),
    ).toBase58();

    await chain.putMarketAndRing({
      marketPda,
      marketIdBytes: new Array(32).fill(0xcd),
      kind: "Price1h",
      state: "Active",
      startTime,
      cutoffTime,
      endTime,
      startPrice8: 46_800_0000_0000n,
      rulesHashBytes: new Array(32).fill(0x22),
      checkpoints: [{ timestamp: endTime - 40, price: 46_950_0000_0000n, expo: -8 }],
    });

    chain.setPyth(47_000_0000_0000n, endTime + 15);
    const keeperRes = await runKeeperTick({
      rpcPool: chain.rpcPool,
      config: workerCfg,
      authorityKeypair: devnetOperator,
      keeperKeypair: devnetOperator,
      nowSec: endTime + 20,
    });

    expect(keeperRes.checkpointMarketIds).toContain(marketIdHex);
    const afterTick = decodeMarketAccount(
      marketPda,
      (await chain.rpcPool.getAccountInfo(marketPda))?.data ?? Buffer.alloc(0),
    );
    expect(afterTick.state).toBe("Proposed");
    expect(afterTick.proposedOutcome).toBe(OUTCOME_UP);
  });
});
