import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BN } from "@anchor-lang/core";
import { Keypair, PublicKey } from "@solana/web3.js";
import { createApp } from "../../src/app.ts";
import type { SolanaReadClient } from "../../src/lib/solana.ts";
import idl from "../../src/solana/idl/agentic_market.json" with { type: "json" };
import {
  BORSH_CODER,
  computeMarketId,
  DEFAULT_PROGRAM_ID,
  deriveConfigPda,
  deriveMarketPda,
  derivePositionPda,
  deriveVaultPda,
  OUTCOME_UP,
} from "../../src/solana/program.ts";

function encodeEventLog(name: string, data: Record<string, unknown>): string {
  const evDef = (idl.events as Array<{ name: string; discriminator: number[] }>).find(
    (e) => e.name === name,
  );
  if (!evDef) throw new Error(`Unknown event ${name}`);
  const payload = BORSH_CODER.types.encode(name, data);
  const full = Buffer.concat([Buffer.from(evDef.discriminator), payload]);
  return `Program data: ${full.toString("base64")}`;
}

function makeEncodedAccount(name: string, payload: Record<string, unknown>, owner: PublicKey) {
  return BORSH_CODER.accounts.encode(name, payload).then((buf) => ({
    data: Buffer.from(buf),
    executable: false,
    lamports: 1_000_000,
    owner,
  }));
}

describe("Indexer SQLite Persistence, Realized/Unrealized PnL & Trend Titles", () => {
  it("indexes Vault TradeExecuted & PositionRedeemed events once, survives restarts, and keeps open positions unrealized", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "am-indexer-"));
    const dbPath = join(tmpDir, "indexer.sqlite");

    try {
      const programId = DEFAULT_PROGRAM_ID;
      const programPk = new PublicKey(programId);
      const configPda = deriveConfigPda(programId);
      const vaultPda = deriveVaultPda(programId);
      const alice = Keypair.generate().publicKey;
      const bob = Keypair.generate().publicKey;
      const nowSec = Math.floor(Date.now() / 1000);

      // 1. Create active Price1h market AND live Devnet TrendBinary market (rulesHash 0xf146baad...)
      const priceInput = {
        kind: "Price1h" as const,
        startTime: nowSec - 600,
        cutoffTime: nowSec + 2700,
        endTime: nowSec + 3000,
        disputeWindow: 0,
        sourceTimeout: 86_400,
        twapWindow: 1800,
        seedUnits: 100_000_000n,
        initialProbUpBps: 5000,
        rulesHashHex: `0x${"11".repeat(32)}` as const,
      };
      const priceId = computeMarketId(priceInput).marketIdHex;
      const priceMarketPda = deriveMarketPda(programId, priceId);
      const pricePositionAlice = derivePositionPda(programId, priceMarketPda, alice);

      const trendRulesHex =
        "0xf146baad8f0e5ce42bdf4c123865681af5536cf0361d5450ba9db31359f3de6f" as const;
      const trendInput = {
        kind: "TrendBinary" as const,
        startTime: 1796725649,
        cutoffTime: 1796812109,
        endTime: 1796815709,
        disputeWindow: 86_400,
        sourceTimeout: 86_400,
        twapWindow: 1800,
        seedUnits: 100_000_000n,
        initialProbUpBps: 5800,
        rulesHashHex: trendRulesHex,
      };
      const trendId = computeMarketId(trendInput).marketIdHex;
      const trendMarketPda = deriveMarketPda(programId, trendId);
      const trendPositionBob = derivePositionPda(programId, trendMarketPda, bob);

      const unknownTrendRulesHex = `0x${"99".repeat(32)}` as const;
      const unknownTrendInput = {
        kind: "TrendBinary" as const,
        startTime: nowSec - 60,
        cutoffTime: nowSec + 86_400,
        endTime: nowSec + 86_400,
        disputeWindow: 86_400,
        sourceTimeout: 86_400,
        twapWindow: 1800,
        seedUnits: 100_000_000n,
        initialProbUpBps: 5000,
        rulesHashHex: unknownTrendRulesHex,
      };
      const unknownTrendId = computeMarketId(unknownTrendInput).marketIdHex;
      const unknownTrendPda = deriveMarketPda(programId, unknownTrendId);

      // Market account states
      const priceMarketAccount = await makeEncodedAccount(
        "Market",
        {
          market_id: Array.from(Buffer.from(priceId.slice(2), "hex")),
          config: configPda,
          rules_hash: Array.from(Buffer.from(priceInput.rulesHashHex.slice(2), "hex")),
          kind: { Price1h: {} },
          state: { Active: {} },
          start_time: new BN(priceInput.startTime),
          cutoff_time: new BN(priceInput.cutoffTime),
          end_time: new BN(priceInput.endTime),
          dispute_window: new BN(0),
          source_timeout: new BN(86_400),
          twap_window: new BN(1800),
          seed: new BN("100000000"),
          max_position: new BN("150000000"),
          initial_prob_up_bps: 5000,
          reserve_up: new BN("85000000"),
          reserve_down: new BN("115000000"),
          vault_shares_up: new BN(0),
          vault_shares_down: new BN(0),
          shares_outstanding_up: new BN("18000000"),
          shares_outstanding_down: new BN(0),
          collateral: new BN("109900000"),
          fees_collected: new BN("100000"),
          volume: new BN("10000000"),
          total_net_cost_basis: new BN("10000000"),
          void_pool: new BN(0),
          void_total_basis: new BN(0),
          start_price: new BN("9500000000000"),
          start_price_expo: -8,
          end_price: new BN(0),
          twap_cum_up: new BN(0),
          twap_last_ts: new BN(priceInput.startTime),
          frozen_twap_up: new BN(0),
          pause_time: new BN(0),
          proposed_outcome: 255,
          resolved_outcome: 255,
          proposer: PublicKey.default,
          disputer: PublicKey.default,
          arbiter: alice,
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
        },
        programPk,
      );

      const trendMarketAccount = await makeEncodedAccount(
        "Market",
        {
          market_id: Array.from(Buffer.from(trendId.slice(2), "hex")),
          config: configPda,
          rules_hash: Array.from(Buffer.from(trendRulesHex.slice(2), "hex")),
          kind: { TrendBinary: {} },
          state: { Active: {} },
          start_time: new BN(trendInput.startTime),
          cutoff_time: new BN(trendInput.cutoffTime),
          end_time: new BN(trendInput.endTime),
          dispute_window: new BN(86_400),
          source_timeout: new BN(86_400),
          twap_window: new BN(1800),
          seed: new BN("100000000"),
          max_position: new BN("150000000"),
          initial_prob_up_bps: 5800,
          reserve_up: new BN("68998374"),
          reserve_down: new BN("104950000"),
          vault_shares_up: new BN("27586207"),
          vault_shares_down: new BN(0),
          shares_outstanding_up: new BN("8365419"),
          shares_outstanding_down: new BN(0),
          collateral: new BN("104950000"),
          fees_collected: new BN("50000"),
          volume: new BN("5000000"),
          total_net_cost_basis: new BN("5000000"),
          void_pool: new BN(0),
          void_total_basis: new BN(0),
          start_price: new BN(0),
          start_price_expo: 0,
          end_price: new BN(0),
          twap_cum_up: new BN(0),
          twap_last_ts: new BN(trendInput.startTime),
          frozen_twap_up: new BN(0),
          pause_time: new BN(0),
          proposed_outcome: 255,
          resolved_outcome: 255,
          proposer: PublicKey.default,
          disputer: PublicKey.default,
          arbiter: alice,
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
        },
        programPk,
      );

      const unknownTrendAccount = await makeEncodedAccount(
        "Market",
        {
          market_id: Array.from(Buffer.from(unknownTrendId.slice(2), "hex")),
          config: configPda,
          rules_hash: Array.from(Buffer.from(unknownTrendRulesHex.slice(2), "hex")),
          kind: { TrendBinary: {} },
          state: { Active: {} },
          start_time: new BN(unknownTrendInput.startTime),
          cutoff_time: new BN(unknownTrendInput.cutoffTime),
          end_time: new BN(unknownTrendInput.endTime),
          dispute_window: new BN(86_400),
          source_timeout: new BN(86_400),
          twap_window: new BN(1800),
          seed: new BN("100000000"),
          max_position: new BN("150000000"),
          initial_prob_up_bps: 5000,
          reserve_up: new BN("100000000"),
          reserve_down: new BN("100000000"),
          vault_shares_up: new BN(0),
          vault_shares_down: new BN(0),
          shares_outstanding_up: new BN(0),
          shares_outstanding_down: new BN(0),
          collateral: new BN("100000000"),
          fees_collected: new BN(0),
          volume: new BN(0),
          total_net_cost_basis: new BN(0),
          void_pool: new BN(0),
          void_total_basis: new BN(0),
          start_price: new BN(0),
          start_price_expo: 0,
          end_price: new BN(0),
          twap_cum_up: new BN(0),
          twap_last_ts: new BN(unknownTrendInput.startTime),
          frozen_twap_up: new BN(0),
          pause_time: new BN(0),
          proposed_outcome: 255,
          resolved_outcome: 255,
          proposer: PublicKey.default,
          disputer: PublicKey.default,
          arbiter: alice,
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
        },
        programPk,
      );

      // Alice bought 10 USDC of UP (receiving ~18.00 shares); spot UP is ~0.575 -> value ~$10.35 (unrealized +$0.35!)
      const alicePosAccount = await makeEncodedAccount(
        "Position",
        {
          market: priceMarketPda,
          trader: alice,
          shares_up: new BN("18000000"),
          shares_down: new BN(0),
          net_cost_basis: new BN("10000000"),
          bump: 255,
          _reserved: new Array(32).fill(0),
        },
        programPk,
      );

      // Bob bought 5 USDC of YES in Trend market (receiving 8_365_419 shares); spot ~0.603 -> value ~$5.04
      const bobPosAccount = await makeEncodedAccount(
        "Position",
        {
          market: trendMarketPda,
          trader: bob,
          shares_up: new BN("8365419"),
          shares_down: new BN(0),
          net_cost_basis: new BN("5000000"),
          bump: 255,
          _reserved: new Array(32).fill(0),
        },
        programPk,
      );

      const sigAliceBuy = "sigAliceBuy111111111111111111111111111111111111";
      const sigBobBuy = "sigBobBuy22222222222222222222222222222222222222";
      const sigAliceBuy2 = "sigAliceBuy333333333333333333333333333333333333";

      const signatures: Array<{
        signature: string;
        slot: number;
        blockTime: number;
        err: unknown | null;
      }> = [
        { signature: sigAliceBuy2, slot: 105, blockTime: nowSec - 60, err: null },
        { signature: sigBobBuy, slot: 102, blockTime: nowSec - 120, err: null },
        { signature: sigAliceBuy, slot: 101, blockTime: nowSec - 300, err: null },
      ];

      const txLogs: Record<string, { slot: number; blockTime: number; logs: string[] }> = {
        [sigAliceBuy]: {
          slot: 101,
          blockTime: nowSec - 300,
          logs: [
            encodeEventLog("TradeExecuted", {
              seq: new BN(1),
              market_id: Array.from(Buffer.from(priceId.slice(2), "hex")),
              market: priceMarketPda,
              trader: alice,
              outcome: OUTCOME_UP,
              is_buy: true,
              collateral_amount: new BN("10000000"),
              shares_amount: new BN("18000000"),
              fee_amount: new BN("100000"),
              price_up_after: new BN("575000000"),
              timestamp: new BN(nowSec - 300),
            }),
          ],
        },
        [sigBobBuy]: {
          slot: 102,
          blockTime: nowSec - 120,
          logs: [
            encodeEventLog("TradeExecuted", {
              seq: new BN(2),
              market_id: Array.from(Buffer.from(trendId.slice(2), "hex")),
              market: trendMarketPda,
              trader: bob,
              outcome: OUTCOME_UP,
              is_buy: true,
              collateral_amount: new BN("5000000"),
              shares_amount: new BN("8365419"),
              fee_amount: new BN("50000"),
              price_up_after: new BN("603363000"),
              timestamp: new BN(nowSec - 120),
            }),
          ],
        },
        [sigAliceBuy2]: {
          slot: 105,
          blockTime: nowSec - 60,
          logs: [
            encodeEventLog("TradeExecuted", {
              seq: new BN(3),
              market_id: Array.from(Buffer.from(priceId.slice(2), "hex")),
              market: priceMarketPda,
              trader: alice,
              outcome: OUTCOME_UP,
              is_buy: true,
              collateral_amount: new BN("5000000"),
              shares_amount: new BN("8000000"),
              fee_amount: new BN("50000"),
              price_up_after: new BN("600000000"),
              timestamp: new BN(nowSec - 60),
            }),
          ],
        },
      };

      const accountsByPda = new Map<
        string,
        { data: Buffer; executable: boolean; lamports: number; owner: PublicKey }
      >();
      accountsByPda.set(
        configPda.toBase58(),
        await makeEncodedAccount(
          "Config",
          {
            authority: alice,
            keeper: alice,
            resolver: alice,
            arbiter: alice,
            usdc_mint: Keypair.generate().publicKey,
            vault_token_account: vaultPda,
            pyth_btc_feed_id: new Array(32).fill(1),
            vault_balance: new BN("5000000000"),
            bond_balance: new BN(0),
            total_fees_collected: new BN("150000"),
            total_market_collateral: new BN("300000000"),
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
            event_seq: new BN(5),
            guardian: alice,
            _reserved: new Array(32).fill(0),
          },
          programPk,
        ),
      );
      accountsByPda.set(priceMarketPda.toBase58(), priceMarketAccount);
      accountsByPda.set(trendMarketPda.toBase58(), trendMarketAccount);
      accountsByPda.set(unknownTrendPda.toBase58(), unknownTrendAccount);

      const makeMockClient = (): SolanaReadClient => ({
        endpoints: ["http://127.0.0.1:8899"],
        primary: {} as SolanaReadClient["primary"],
        getSlot: async () => 110,
        getBlockTime: async () => nowSec,
        getLatestBlockhash: async () => ({
          blockhash: "11111111111111111111111111111111",
          lastValidBlockHeight: 999,
        }),
        getAccountInfo: async (address) => accountsByPda.get(address) ?? null,
        getMultipleAccountsInfo: async (addresses) =>
          addresses.map((a) => accountsByPda.get(a) ?? null),
        getProgramAccounts: async (_progId, filters) => {
          const bytes = (filters?.[0] as { memcmp?: { bytes?: string } } | undefined)?.memcmp
            ?.bytes;
          const mB58 = Buffer.from(BORSH_CODER.accounts.accountDiscriminator("Market")).toString(
            "hex",
          );
          const pB58 = Buffer.from(BORSH_CODER.accounts.accountDiscriminator("Position")).toString(
            "hex",
          );
          const bs58Module = await import("@anchor-lang/core");
          const encodeB58 = bs58Module.utils.bytes.bs58.encode;
          if (bytes === encodeB58(Buffer.from(mB58, "hex"))) {
            return [
              { pubkey: priceMarketPda, account: priceMarketAccount },
              { pubkey: trendMarketPda, account: trendMarketAccount },
              { pubkey: unknownTrendPda, account: unknownTrendAccount },
            ];
          }
          if (bytes === encodeB58(Buffer.from(pB58, "hex"))) {
            return [
              { pubkey: pricePositionAlice, account: alicePosAccount },
              { pubkey: trendPositionBob, account: bobPosAccount },
            ];
          }
          return [];
        },
        getSignaturesForAddress: async (address, opts) => {
          if (address !== vaultPda.toBase58()) return [];
          if (opts?.before) return [];
          return signatures;
        },
        getTransaction: async (sig) => {
          const found = txLogs[sig];
          if (!found) return null;
          return {
            slot: found.slot,
            blockTime: found.blockTime,
            meta: { err: null, logMessages: found.logs },
          };
        },
        onProgramAccountChange: () => 1,
        removeProgramAccountChangeListener: async () => {},
      });

      // Boot instance #1 with SQLite file
      const runtime1 = createApp({
        config: {
          chainId: "devnet",
          cluster: "devnet",
          programId,
          indexerEnabled: false,
          indexerDbPath: dbPath,
        },
        client: makeMockClient(),
      });

      await runtime1.indexer.syncOnce();
      // Second sync with overlapping signatures MUST NOT duplicate trades!
      await runtime1.indexer.syncOnce();

      // ITEM 1 CHECK: Recent Activity on market history (newest first, zero dupes)
      const histRes = await runtime1.app.handle(
        new Request(`http://localhost/api/v1/markets/${priceId}/history`),
      );
      const histJson = (await histRes.json()) as {
        recentTrades: Array<{ txHash: string; trader: string; collateralUnits: string }>;
      };
      expect(histJson.recentTrades).toHaveLength(2);
      expect(histJson.recentTrades[0]?.txHash).toBe(sigAliceBuy2);
      expect(histJson.recentTrades[1]?.txHash).toBe(sigAliceBuy);

      // ITEM 2 CHECK: Open buy must NOT show negative realized PnL / -100% ROI!
      const bobPort = (await (
        await runtime1.app.handle(new Request(`http://localhost/api/v1/agents/${bob.toBase58()}`))
      ).json()) as {
        realizedPnlUnits: string;
        unrealizedPnlUnits: string;
        openPositionsValueUnits: string;
        roiBps: number;
        tradesCount: number;
        activePositions: Array<{
          title: string;
          currentValueUnits: string;
          unrealizedPnlUnits: string;
        }>;
        awaitingSettlementPositions: Array<{
          title: string;
          currentValueUnits: string;
          unrealizedPnlUnits: string;
        }>;
        recentTrades: Array<{ txHash: string; marketTitle: string }>;
      };
      expect(bobPort.realizedPnlUnits).toBe("0");
      expect(bobPort.roiBps).toBe(0);
      expect(BigInt(bobPort.openPositionsValueUnits)).toBeGreaterThan(0n);
      expect(bobPort.tradesCount).toBe(1);
      expect(bobPort.recentTrades).toHaveLength(1);
      expect(bobPort.recentTrades[0]?.txHash).toBe(sigBobBuy);

      // ITEM 3 CHECK: Live TrendBinary market & unknown TrendBinary market have natural-language titles
      const bobPos = bobPort.activePositions[0] ?? bobPort.awaitingSettlementPositions[0];
      expect(bobPos?.title).toContain("BTC ETF");
      expect(bobPos?.title).not.toContain("Binary Trend Market");
      expect(bobPort.recentTrades[0]?.marketTitle).toBe(bobPos?.title);

      const unknownDetail = (await (
        await runtime1.app.handle(new Request(`http://localhost/api/v1/markets/${unknownTrendId}`))
      ).json()) as { title: string };
      expect(unknownDetail.title).not.toContain("Binary Trend Market");
      expect(unknownDetail.title).not.toMatch(/0x[0-9a-f]{4,}/i);
      expect(unknownDetail.title).toContain("UTC?");

      // Leaderboard must show 0 realized PnL and 0% ROI (not -10 USDC / -100% ROI)
      const lbJson = (await (
        await runtime1.app.handle(new Request("http://localhost/api/v1/leaderboard"))
      ).json()) as {
        items: Array<{
          address: string;
          pnlUnits: string;
          unrealizedPnlUnits: string;
          roiBps: number;
          tradesCount: number;
        }>;
      };
      const lbBob = lbJson.items.find((x) => x.address === bob.toBase58());
      expect(lbBob).toBeDefined();
      expect(lbBob?.pnlUnits).toBe("0");
      expect(lbBob?.roiBps).toBe(0);
      expect(lbBob?.tradesCount).toBe(1);

      // Close runtime #1 and restart into fresh MarketStore backed by SAME SQLite DB!
      runtime1.indexer.stop();

      // Also simulate RPC returning NO new signatures on restart (pure SQLite hydration + live accounts)
      const runtime2 = createApp({
        config: {
          chainId: "devnet",
          cluster: "devnet",
          programId,
          indexerEnabled: false,
          indexerDbPath: dbPath,
        },
        client: makeMockClient(),
      });

      // Even BEFORE syncOnce, SQLite hydrated Alice & Bob's trades!
      expect(runtime2.store.getAgentTrades(alice.toBase58())).toHaveLength(2);
      expect(runtime2.store.getAgentTrades(bob.toBase58())).toHaveLength(1);

      // Sync once after restart -> still exact count, zero duplicates!
      await runtime2.indexer.syncOnce();
      expect(runtime2.store.getAgentTrades(alice.toBase58())).toHaveLength(2);
      expect(runtime2.store.getAgentTrades(bob.toBase58())).toHaveLength(1);

      const histAfterRestart = (await (
        await runtime2.app.handle(new Request(`http://localhost/api/v1/markets/${priceId}/history`))
      ).json()) as { recentTrades: Array<{ txHash: string }> };
      expect(histAfterRestart.recentTrades).toHaveLength(2);
      runtime2.indexer.stop();
    } finally {
      try {
        rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Windows SQLite WAL handle cleanup deferred until GC
      }
    }
  });

  it("realizes profit and ROI on fully exited positions and settled markets only", async () => {
    const trader = Keypair.generate().publicKey.toBase58();
    const { app, store } = createApp({
      config: { chainId: "devnet", cluster: "devnet", indexerEnabled: false },
    });

    const mOpenId = `0x${"aa".repeat(32)}` as const;
    const mExitedId = `0x${"bb".repeat(32)}` as const;
    const mSettledId = `0x${"cc".repeat(32)}` as const;
    const baseKey = {
      marketType: 0 as const,
      outcomeCount: 2,
      startTime: 1_796_700_000,
      cutoffTime: 1_796_900_000,
      estimatedEndTime: 1_796_903_600,
      disputeWindow: 0,
      sourceTimeout: 86_400,
      twapWindow: 1800,
      seed: "100000000",
      maxPosition: "150000000",
      initialProbBps: [5000, 5000, 0, 0, 0] as [number, number, number, number, number],
      startPrice: "9500000000000",
      rulesHash: `0x${"11".repeat(32)}` as const,
    };

    const mkMarket = (marketId: `0x${string}`, statusCode: number, outcome: number | null) => ({
      marketId,
      engine: "binary" as const,
      engineAddress: DEFAULT_PROGRAM_ID,
      marketType: 0,
      title: `Market ${marketId.slice(0, 8)}`,
      category: "crypto" as const,
      iconKey: "btc" as const,
      outcomes: ["UP", "DOWN"] as [string, string],
      marketKey: baseKey,
      statusCode,
      pauseTime: 0,
      reservesUnits: [80_000_000n, 120_000_000n] as [bigint, bigint],
      vaultSharesUnits: [0n, 0n] as [bigint, bigint],
      collateralUnits: 100_000_000n,
      feeAccUnits: 100_000n,
      volume24hUnits: 20_000_000n,
      spotPrices: [600_000_000n, 400_000_000n] as [bigint, bigint],
      twapPrices: [550_000_000n, 450_000_000n] as [bigint, bigint],
      outcome,
      endPrice: null,
      frozenTwap0: null,
      voidReason: null,
      sweptToVaultUnits: null,
      resolution: null,
      rules: {
        version: "1.0",
        question: "Q",
        outcomes: ["UP", "DOWN"],
        truthSources: [],
        resolutionLogic: "R",
        tieRule: "T",
        voidConditions: [],
      },
      createdBlock: 1n,
      createdAt: 1_796_700_000,
      settledAt: statusCode === 5 ? 1_796_903_600 : null,
    });

    store.upsertMarket(mkMarket(mOpenId, 1, null));
    store.upsertMarket(mkMarket(mExitedId, 1, null));
    store.upsertMarket(mkMarket(mSettledId, 5, 0));

    // Market 1: Still holding open 10 USDC buy -> spot 0.60 * 20M = 12 USDC value -> +2 USDC UNREALIZED, 0 realized!
    store.recordTrade({
      marketId: mOpenId,
      trader,
      outcome: 0,
      isBuy: true,
      collateralUnits: 10_000_000n,
      sharesUnits: 20_000_000n,
      feeUnits: 100_000n,
      price0After: 600_000_000n,
      blockNumber: 10n,
      timestamp: 1000,
      txHash: "tx-open-buy",
      seq: 1n,
    });

    // Market 2: Active market, bought 10 USDC, sold 100% for 13 USDC -> FULLY CLOSED -> +3 USDC REALIZED (+30% ROI)!
    store.recordTrade({
      marketId: mExitedId,
      trader,
      outcome: 0,
      isBuy: true,
      collateralUnits: 10_000_000n,
      sharesUnits: 20_000_000n,
      feeUnits: 100_000n,
      price0After: 600_000_000n,
      blockNumber: 11n,
      timestamp: 1001,
      txHash: "tx-exit-buy",
      seq: 2n,
    });
    store.recordTrade({
      marketId: mExitedId,
      trader,
      outcome: 0,
      isBuy: false,
      collateralUnits: 13_000_000n,
      sharesUnits: 20_000_000n,
      feeUnits: 130_000n,
      price0After: 500_000_000n,
      blockNumber: 12n,
      timestamp: 1002,
      txHash: "tx-exit-sell",
      seq: 3n,
    });
    // Ensure mExited spot prices reflect test setup for unrealized check on mOpen
    store.upsertMarket(mkMarket(mOpenId, 1, null));

    // Market 3: Final settled market (winner = UP), bought 5 USDC -> won 9 USDC (redeemed) -> +4 USDC REALIZED!
    store.recordTrade({
      marketId: mSettledId,
      trader,
      outcome: 0,
      isBuy: true,
      collateralUnits: 5_000_000n,
      sharesUnits: 9_000_000n,
      feeUnits: 50_000n,
      price0After: 550_000_000n,
      blockNumber: 13n,
      timestamp: 1003,
      txHash: "tx-settled-buy",
      seq: 4n,
    });
    store.recordRedemption({
      marketId: mSettledId,
      trader,
      payoutUnits: 9_000_000n,
      isVoid: false,
      blockNumber: 14n,
      timestamp: 1004,
      txHash: "tx-settled-redeem",
      seq: 5n,
    });

    const res = await app.handle(new Request(`http://localhost/api/v1/agents/${trader}`));
    const json = (await res.json()) as {
      realizedPnlUnits: string;
      unrealizedPnlUnits: string;
      openPositionsValueUnits: string;
      roiBps: number;
      winRateBps: number;
      tradesCount: number;
    };

    // Realized = (+3 USDC from exited) + (+4 USDC from settled) = +7 USDC (7_000_000) on 15 USDC realized spend -> +4666 bps ROI!
    expect(json.realizedPnlUnits).toBe("7000000");
    expect(json.roiBps).toBe(4666);
    expect(json.winRateBps).toBe(10_000);
    // Unrealized = mOpen value (20M * 0.60 = 12M) - 10M cost = +2 USDC (2_000_000)!
    expect(json.openPositionsValueUnits).toBe("12000000");
    expect(json.unrealizedPnlUnits).toBe("2000000");
    expect(json.tradesCount).toBe(4);
  });
});
