import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BN } from "@anchor-lang/core";
import { AccountLayout } from "@solana/spl-token";
import { type AccountInfo, Keypair, PublicKey } from "@solana/web3.js";
import { DEFAULT_TREND_METADATA_CATALOG } from "../../app/src/indexer/store.ts";
import {
  BORSH_CODER,
  DEFAULT_DEVNET_USDC_MINT,
  DEFAULT_PROGRAM_ID,
  deriveUsdcAta,
  type SerializedInstructionSpec,
  UNIT,
} from "../../app/src/solana/program.ts";
import { loadWorkerConfig } from "../src/config/env.ts";
import { computeRulesHash } from "../src/lib/market-rules.ts";
import type { SolanaRpcPool } from "../src/lib/rpc-pool.ts";
import { type TrendDraftInput, validateTrendDraft } from "../src/lib/validator.ts";
import {
  type CuratorSpecFileMarket,
  launchTrendMarket,
  normalizeCuratorSpecToDraft,
  runResolverTick,
} from "../src/services/curator-resolver.ts";

describe("Event (TrendBinary) Market Creation & Resolution Pipeline", () => {
  test("loadWorkerConfig('curator') enforces zero-keypair isolation even if key env vars are present", () => {
    const cfg = loadWorkerConfig("curator", {
      CHAIN_ID: "devnet",
      AUTHORITY_KEYPAIR_JSON: "[1,2,3]",
      RESOLVER_KEYPAIR_JSON: "[4,5,6]",
    });
    expect(cfg.authorityKeypairRaw).toBeNull();
    expect(cfg.resolverKeypairRaw).toBeNull();
    expect(cfg.keeperKeypairRaw).toBeNull();
    expect(cfg.guardianKeypairRaw).toBeNull();
    expect(cfg.arbiterKeypairRaw).toBeNull();
  });

  test("launchTrendMarket validates Yes/No event draft, submits create_market(TrendBinary) idempotently, writes metadata JSON, and auto-resolves", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "am-curator-"));
    const metadataPath = join(tmpDir, "market-metadata.json");

    try {
      const authority = Keypair.generate();
      const resolver = Keypair.generate();
      const resolverAta = deriveUsdcAta(resolver.publicKey, DEFAULT_DEVNET_USDC_MINT).toBase58();

      const onChainMarkets = new Map<string, Buffer>();
      const sentInstructions: string[] = [];

      const draft: TrendDraftInput = {
        question: "Will the Federal Reserve hold target rates steady at the next FOMC meeting?",
        category: "macro",
        outcomes: ["Yes", "No"],
        startTime: 1_796_800_000,
        cutoffTime: 1_796_880_000,
        estimatedEndTime: 1_796_886_400,
        disputeWindow: 21_600,
        sourceTimeout: 43_200,
        twapWindow: 3600,
        seedUnits: 50n * UNIT,
        maxPositionUnits: 75n * UNIT,
        initialProbBps: [6000, 4000],
        truthSources: [
          "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm",
          "https://www.reuters.com/markets/us/",
        ],
        resolutionLogic:
          "Resolves Yes if the official FOMC statement leaves the federal funds target range unchanged; otherwise No.",
        tieRule: "Not applicable (binary policy decision).",
        voidConditions: ["FOMC meeting postponed beyond sourceTimeout window"],
      };

      const rpcPool: SolanaRpcPool = {
        endpoints: ["https://mock-rpc.local"],
        connections: [],
        call: async () => {
          throw new Error("unused");
        },
        getAccountInfo: async (address: string): Promise<AccountInfo<Buffer> | null> => {
          if (address === resolverAta) {
            const ataBuf = Buffer.alloc(AccountLayout.span);
            AccountLayout.encode(
              {
                mint: new PublicKey(DEFAULT_DEVNET_USDC_MINT),
                owner: resolver.publicKey,
                amount: 500n * UNIT,
                delegateOption: 0,
                delegate: PublicKey.default,
                state: 1,
                isNativeOption: 0,
                isNative: 0n,
                delegatedAmount: 0n,
                closeAuthorityOption: 0,
                closeAuthority: PublicKey.default,
              },
              ataBuf,
            );
            return {
              data: ataBuf,
              executable: false,
              lamports: 2_000_000,
              owner: PublicKey.default,
            };
          }
          const buf = onChainMarkets.get(address);
          return buf
            ? {
                data: buf,
                executable: false,
                lamports: 2_000_000,
                owner: new PublicKey(DEFAULT_PROGRAM_ID),
              }
            : null;
        },
        getMultipleAccountsInfo: async () => [],
        getProgramAccounts: async () =>
          Array.from(onChainMarkets.entries()).map(([addr, data]) => ({
            pubkey: new PublicKey(addr),
            account: {
              data,
              executable: false,
              lamports: 2_000_000,
              owner: new PublicKey(DEFAULT_PROGRAM_ID),
            },
          })),
        getSlot: async () => 10,
        getBalance: async () => 1_000_000_000n,
        sendSpecs: async (specs: SerializedInstructionSpec[]) => {
          for (const spec of specs) {
            const decoded = BORSH_CODER.instruction.decode(Buffer.from(spec.dataBase64, "base64"));
            if (!decoded) continue;
            sentInstructions.push(decoded.name);
            if (decoded.name === "create_market") {
              const marketPda = spec.accounts[3]?.pubkey;
              const p = (decoded.data as { params: Record<string, unknown> }).params;
              if (marketPda) {
                const pub = authority.publicKey;
                onChainMarkets.set(
                  marketPda,
                  await BORSH_CODER.accounts.encode("Market", {
                    market_id: p.market_id,
                    config: pub,
                    rules_hash: p.rules_hash,
                    kind: { TrendBinary: {} },
                    state: { Active: {} },
                    start_time: p.start_time,
                    cutoff_time: p.cutoff_time,
                    end_time: p.end_time,
                    dispute_window: p.dispute_window,
                    source_timeout: p.source_timeout,
                    twap_window: p.twap_window,
                    seed: p.seed,
                    max_position: new BN(75_000_000),
                    initial_prob_up_bps: p.initial_prob_up_bps,
                    reserve_up: new BN(33_333_333),
                    reserve_down: new BN(50_000_000),
                    vault_shares_up: new BN(16_666_667),
                    vault_shares_down: new BN(0),
                    shares_outstanding_up: new BN(0),
                    shares_outstanding_down: new BN(0),
                    collateral: new BN(50_000_000),
                    fees_collected: new BN(0),
                    volume: new BN(0),
                    total_net_cost_basis: new BN(0),
                    void_pool: new BN(0),
                    void_total_basis: new BN(0),
                    start_price: new BN(0),
                    start_price_expo: 0,
                    end_price: new BN(0),
                    twap_cum_up: new BN(0),
                    twap_last_ts: p.start_time,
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
                    evidence_hash: "",
                    counter_evidence_hash: "",
                  }),
                );
              }
            }
          }
          return { signature: `trend-sig-${sentInstructions.length}`, logs: [] };
        },
      };

      const cfg = loadWorkerConfig("curator", { CHAIN_ID: "devnet" });

      // 1. First launch creates TrendBinary market & writes metadata catalog entry
      const created = await launchTrendMarket({
        rpcPool,
        config: cfg,
        authorityKeypair: authority,
        draft,
        metadataPath,
      });
      expect(created.status).toBe("launched");
      expect(sentInstructions).toEqual(["create_market"]);

      const metaJson = JSON.parse(readFileSync(metadataPath, "utf8")) as Record<
        string,
        { title: string; category: string; outcomes: string[] }
      >;
      const metaEntry = metaJson[created.rulesHash.toLowerCase()];
      expect(metaEntry).toBeDefined();
      expect(metaEntry?.title).toBe(draft.question);
      expect(metaEntry?.category).toBe("macro");
      expect(metaEntry?.outcomes).toEqual(["Yes", "No"]);

      // 2. Re-running launchTrendMarket for same event is idempotent (0 duplicate txs)
      const second = await launchTrendMarket({
        rpcPool,
        config: cfg,
        authorityKeypair: authority,
        draft,
        metadataPath,
      });
      expect(second.status).toBe("already_exists");
      expect(sentInstructions).toEqual(["create_market"]);

      // 3. Past endTime + sourceTimeout with no external attestations, runResolverTick closes & auto-proposes VOID fallback
      const tickRes = await runResolverTick({
        rpcPool,
        config: cfg,
        resolverKeypair: resolver,
        nowSec: draft.estimatedEndTime + draft.sourceTimeout + 10,
      });
      expect(tickRes.proposedMarketIds).toContain(created.marketId);
      expect(sentInstructions).toContain("propose_outcome");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("event-markets-dec2026.json specs pass validator, 50/50 30 USDC constraints, and match DEFAULT_TREND_METADATA_CATALOG", () => {
    const specPath = join(import.meta.dir, "../../scripts/event-markets-dec2026.json");
    const payload = JSON.parse(readFileSync(specPath, "utf8")) as {
      markets: CuratorSpecFileMarket[];
    };
    expect(payload.markets.length).toBe(4);

    for (const spec of payload.markets) {
      expect(spec.seedUsdc).toBe(30);
      expect(spec.initialProbYesBps).toBe(5000);
      expect(spec.estimatedEndTime).toBe(1_798_761_599); // 2026-12-31T23:59:59Z
      expect(spec.truthSources.length).toBe(3);

      const draft = normalizeCuratorSpecToDraft(spec);
      const check = validateTrendDraft(draft);
      expect(check.errors).toEqual([]);
      expect(check.ok).toBe(true);

      const rulesHash = computeRulesHash({
        version: "1.0",
        question: draft.question.trim(),
        outcomes: [draft.outcomes[0] ?? "Yes", draft.outcomes[1] ?? "No"],
        truthSources: draft.truthSources,
        resolutionLogic: draft.resolutionLogic.trim(),
        tieRule: draft.tieRule.trim(),
        voidConditions: draft.voidConditions,
      });
      const entry = DEFAULT_TREND_METADATA_CATALOG[rulesHash.toLowerCase()];
      expect(entry).toBeDefined();
      expect(entry?.category).toBe(spec.category);
      expect(entry?.iconKey as string | undefined).toBe(spec.iconKey);
    }
  });
});
