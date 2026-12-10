import { describe, expect, test } from "bun:test";
import { BN } from "@anchor-lang/core";
import { Keypair, PublicKey } from "@solana/web3.js";
import { loadConfig } from "../../src/config/env.ts";
import { EventBus, type StreamEvent } from "../../src/indexer/event-bus.ts";
import { IndexerPersistence } from "../../src/indexer/persistence.ts";
import { MarketStore } from "../../src/indexer/store.ts";
import { SolanaProgramIndexer } from "../../src/indexer/sync.ts";
import type { SolanaReadClient } from "../../src/lib/solana.ts";
import { ReadLayerService } from "../../src/services/read-layer.ts";
import {
  ARBITER_TIMEOUT_SEC,
  accountDiscriminatorBase58,
  BORSH_CODER,
  DEFAULT_DEVNET_USDC_MINT,
  DEFAULT_PROGRAM_ID,
  deriveConfigPda,
  deriveMarketPda,
  deriveVaultPda,
  PYTH_BTC_USD_FEED_ID_HEX,
} from "../../src/solana/program.ts";

describe("P1 API / Indexer dispute & arbitration resolution metadata", () => {
  test("syncOnce emits market.proposed / market.disputed SSE events and exposes full dispute/arbiter fields", async () => {
    const programId = DEFAULT_PROGRAM_ID;
    const usdcMint = DEFAULT_DEVNET_USDC_MINT;
    const configPda = deriveConfigPda(programId);
    const vaultPda = deriveVaultPda(programId);
    const arbiter = Keypair.generate().publicKey;
    const proposer = Keypair.generate().publicKey;
    const disputer = Keypair.generate().publicKey;
    const marketIdHex = `0x${"42".repeat(32)}` as const;
    const marketIdBytes = Array.from(Buffer.from(marketIdHex.slice(2), "hex"));
    const marketPda = deriveMarketPda(programId, marketIdHex);

    const nowSec = 1_796_900_000;
    const configBuf = await BORSH_CODER.accounts.encode("Config", {
      authority: arbiter,
      keeper: arbiter,
      resolver: arbiter,
      arbiter,
      usdc_mint: new PublicKey(usdcMint),
      vault_token_account: vaultPda,
      pyth_btc_feed_id: Array.from(Buffer.from(PYTH_BTC_USD_FEED_ID_HEX.replace(/^0x/, ""), "hex")),
      vault_balance: new BN("3841651372"),
      bond_balance: new BN("20000000"),
      total_fees_collected: new BN("3640700"),
      total_market_collateral: new BN("1404479640"),
      max_outflow_per_window: new BN("2000000000"),
      max_seed_per_market: new BN("500000000"),
      leak_used_outflow: new BN(0),
      leak_last_updated: new BN(nowSec),
      feed_max_staleness: new BN(300),
      price_heartbeat_secs: new BN(180),
      max_conf_bps: 100,
      paused: false,
      paused_at: new BN(0),
      bump: 255,
      vault_bump: 254,
      event_seq: new BN(10),
      guardian: arbiter,
      pyth_sol_feed_id: new Array(32).fill(0),
    });
    const startTime = nowSec - 4200;
    const cutoffTime = nowSec - 1800;
    const endTime = nowSec - 600;
    const proposedAt = endTime + 60;
    const disputeDeadline = proposedAt + 86_400;
    const disputeTime = proposedAt + 120;

    async function encodeMarket(
      stateVariant: Record<string, unknown>,
      extra: Record<string, unknown>,
    ) {
      return BORSH_CODER.accounts.encode("Market", {
        market_id: marketIdBytes,
        config: configPda,
        rules_hash: new Array(32).fill(7),
        kind: { Price1h: {} },
        state: stateVariant,
        start_time: new BN(startTime),
        cutoff_time: new BN(cutoffTime),
        end_time: new BN(endTime),
        dispute_window: new BN(0),
        source_timeout: new BN(86_400),
        twap_window: new BN(1800),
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
        fees_collected: new BN(40_000),
        volume: new BN(4_000_000),
        total_net_cost_basis: new BN(3_960_000),
        void_pool: new BN(0),
        void_total_basis: new BN(0),
        start_price: new BN("4877837964696"),
        start_price_expo: -8,
        end_price: new BN(0),
        twap_cum_up: new BN(0),
        twap_last_ts: new BN(cutoffTime),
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
        feed_id: new Array(32).fill(0),
        _reserved: new Array(32).fill(0),
        evidence_hash: "",
        counter_evidence_hash: "",
        ...extra,
      });
    }

    let currentMarketBuf = await encodeMarket({ Active: {} }, {});

    const mockClient: SolanaReadClient = {
      endpoints: ["mock://devnet"],
      primary: {} as SolanaReadClient["primary"],
      getSlot: async () => 100,
      getBlockTime: async () => nowSec,
      getLatestBlockhash: async () => ({
        blockhash: "11111111111111111111111111111111",
        lastValidBlockHeight: 200,
      }),
      getAccountInfo: async (address) => {
        if (address === configPda.toBase58()) {
          return {
            data: configBuf,
            executable: false,
            lamports: 1_000_000,
            owner: new PublicKey(programId),
          };
        }
        if (address === marketPda.toBase58()) {
          return {
            data: currentMarketBuf,
            executable: false,
            lamports: 1_000_000,
            owner: new PublicKey(programId),
          };
        }
        return null;
      },
      getMultipleAccountsInfo: async (addrs) =>
        addrs.map((a) =>
          a === configPda.toBase58()
            ? {
                data: configBuf,
                executable: false,
                lamports: 1_000_000,
                owner: new PublicKey(programId),
              }
            : a === marketPda.toBase58()
              ? {
                  data: currentMarketBuf,
                  executable: false,
                  lamports: 1_000_000,
                  owner: new PublicKey(programId),
                }
              : null,
        ),
      onProgramAccountChange: () => 1,
      removeProgramAccountChangeListener: async () => {},
      getProgramAccounts: async (_pid, filters) => {
        const disc = (filters?.[0] as { memcmp?: { bytes?: string } } | undefined)?.memcmp?.bytes;
        if (disc === accountDiscriminatorBase58("Position")) return [];
        return [
          {
            pubkey: marketPda,
            account: {
              data: currentMarketBuf,
              executable: false,
              lamports: 1_000_000,
              owner: new PublicKey(programId),
            },
          },
        ];
      },
    };

    const config = loadConfig({
      CHAIN_ID: "devnet",
      PROGRAM_ID: programId,
      USDC_MINT: usdcMint,
      INDEXER_ENABLED: "false",
      INDEXER_DB_PATH: ":memory:",
    });

    const store = new MarketStore();
    const bus = new EventBus();
    const persistence = new IndexerPersistence(":memory:");
    const sync = new SolanaProgramIndexer({
      client: mockClient,
      config,
      store,
      bus,
      persistence,
    });
    const service = new ReadLayerService({
      client: mockClient,
      config,
      store,
    });

    const emitted: StreamEvent[] = [];
    bus.subscribe((ev) => emitted.push(ev));

    // Tick 1: Active
    await sync.syncOnce();
    // Tick 2: Proposed
    currentMarketBuf = await encodeMarket(
      { Proposed: {} },
      {
        proposed_outcome: 1,
        proposer,
        proposed_at: new BN(proposedAt),
        dispute_deadline: new BN(disputeDeadline),
        proposal_bond: new BN(10_000_000),
        evidence_hash: "pyth:1796889595:4847023573964",
      },
    );
    await sync.syncOnce();
    // Tick 3: Disputed
    currentMarketBuf = await encodeMarket(
      { Disputed: {} },
      {
        proposed_outcome: 1,
        proposer,
        disputer,
        proposed_at: new BN(proposedAt),
        dispute_deadline: new BN(disputeDeadline),
        dispute_time: new BN(disputeTime),
        proposal_bond: new BN(10_000_000),
        dispute_bond: new BN(10_000_000),
        evidence_hash: "pyth:1796889595:4847023573964",
        counter_evidence_hash: "counter:proof",
      },
    );
    await sync.syncOnce();

    expect(emitted.map((e) => e.type)).toEqual([
      "market.created",
      "market.proposed",
      "market.disputed",
    ]);
    expect(emitted[2]?.data).toMatchObject({
      marketId: marketIdHex,
      disputer: disputer.toBase58(),
      arbiterDeadline: disputeTime + ARBITER_TIMEOUT_SEC,
    });

    const detail = await service.getMarketDetail(marketIdHex);
    expect(detail.status).toBe("disputed");
    expect(detail.resolution).toMatchObject({
      status: "disputed",
      proposer: proposer.toBase58(),
      disputer: disputer.toBase58(),
      disputeTime,
      arbiterDeadline: disputeTime + ARBITER_TIMEOUT_SEC,
      arbitrated: false,
      arbiter: arbiter.toBase58(),
      proposalBondUnits: "10000000",
      disputeBondUnits: "10000000",
      counterEvidenceHash: "counter:proof",
      ruling: null,
    });

    persistence.close();
  });
});
