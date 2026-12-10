import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BN } from "@anchor-lang/core";
import { type AccountInfo, Keypair, PublicKey } from "@solana/web3.js";
import {
  BORSH_CODER,
  DEFAULT_PROGRAM_ID,
  type SerializedInstructionSpec,
  UNIT,
} from "../../app/src/solana/program.ts";
import { runCuratorQueueCli } from "../../scripts/curator-queue.ts";
import { loadWorkerConfig } from "../src/config/env.ts";
import type { FetchFn } from "../src/lib/llm-client.ts";
import { buildTrendMarketParams, type CanonicalMarketRules } from "../src/lib/market-rules.ts";
import type { SolanaRpcPool } from "../src/lib/rpc-pool.ts";
import type { TrendDraftInput } from "../src/lib/validator.ts";
import { runCuratorDraftTick } from "../src/services/curator-drafter.ts";
import {
  PersistentCuratorDraftStore,
  verifyDraftTruthSources,
} from "../src/services/curator-store.ts";

function makeSampleDraft(overrides: Partial<TrendDraftInput> = {}): TrendDraftInput {
  const nowSec = 1_800_000_000;
  return {
    question: "Will Bitcoin spot ETF net inflows exceed $500M this week?",
    category: "crypto",
    outcomes: ["Yes", "No"],
    startTime: nowSec - 60,
    cutoffTime: nowSec + 18 * 3600,
    estimatedEndTime: nowSec + 24 * 3600,
    disputeWindow: 21_600,
    sourceTimeout: 86_400,
    twapWindow: 1_800,
    seedUnits: 100n * UNIT,
    maxPositionUnits: 150n * UNIT,
    initialProbBps: [5500, 4500],
    truthSources: [
      "https://www.coingecko.com/en/coins/bitcoin",
      "https://www.theblock.co/data/crypto-markets/prices",
      "https://www.sec.gov/edgar/searchedgar/companysearch",
    ],
    resolutionLogic:
      "Resolves Yes if weekly net inflows reported by primary crypto ETF data sources exceed $500M.",
    tieRule: "Resolves No if exact $500M or below.",
    voidConditions: ["Official reporting delayed beyond sourceTimeout"],
    ...overrides,
  };
}

function makeMockRpcPool(params?: {
  onChainMarkets?: Map<string, Buffer>;
  sentInstructions?: string[];
  authority?: Keypair;
}): SolanaRpcPool {
  const onChainMarkets = params?.onChainMarkets ?? new Map<string, Buffer>();
  const sentInstructions = params?.sentInstructions ?? [];
  const authority = params?.authority ?? Keypair.generate();

  return {
    endpoints: ["https://mock-rpc.local"],
    connections: [],
    call: async () => {
      throw new Error("unused");
    },
    getAccountInfo: async (address: string): Promise<AccountInfo<Buffer> | null> => {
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
    getSlot: async () => 42,
    getBalance: async () => 5_000_000_000n,
    sendSpecs: async (specs: SerializedInstructionSpec[]) => {
      for (const spec of specs) {
        const decoded = BORSH_CODER.instruction.decode(Buffer.from(spec.dataBase64, "base64"));
        if (decoded) sentInstructions.push(decoded.name);
        if (decoded?.name === "create_market") {
          const marketPda = spec.accounts[3]?.pubkey ?? authority.publicKey.toBase58();
          const p = (decoded.data as { params: Record<string, unknown> }).params;
          onChainMarkets.set(
            marketPda,
            await BORSH_CODER.accounts.encode("Market", {
              market_id: p.market_id,
              config: authority.publicKey,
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
              max_position: new BN(150_000_000),
              initial_prob_up_bps: p.initial_prob_up_bps,
              reserve_up: new BN(50_000_000),
              reserve_down: new BN(50_000_000),
              vault_shares_up: new BN(0),
              vault_shares_down: new BN(0),
              shares_outstanding_up: new BN(0),
              shares_outstanding_down: new BN(0),
              collateral: new BN(100_000_000),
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
              evidence_hash: "",
              counter_evidence_hash: "",
            }),
          );
        }
      }
      return { signature: `curator-launch-sig-${sentInstructions.length}`, logs: [] };
    },
  };
}

describe("P3 Curator Pipeline (Drafting, Persistence, Approval Gating, Source Checks, Dedupe)", () => {
  test("persists pending -> approved -> launched and pending -> rejected across restarts", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "am-p3-store-"));
    const storePath = join(tmpDir, "curator-drafts.json");

    try {
      const store1 = new PersistentCuratorDraftStore(storePath);
      const draftA = makeSampleDraft();
      const okFetch: FetchFn = async () =>
        new Response("<html><body>BTC ETF flow data $600M inflow verified.</body></html>", {
          status: 200,
        });
      const checksA = await verifyDraftTruthSources({
        truthSources: draftA.truthSources,
        category: draftA.category,
        fetchImpl: okFetch,
      });

      const enqueuedA = store1.enqueue({
        draft: draftA,
        sourceChecks: checksA.checks,
        llmTier: "nemotron-primary",
        llmModel: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
      });
      expect(enqueuedA.status).toBe("pending");
      expect(enqueuedA.allSourcesFetchable).toBe(true);
      store1.close();

      // Reload store from disk: pending draft survives restart
      const store2 = new PersistentCuratorDraftStore(storePath);
      expect(store2.get(enqueuedA.id)?.status).toBe("pending");

      // Approve after source check
      const approved = store2.approve(enqueuedA.id, {
        sourceChecks: checksA.checks,
        reason: "Verified all 3 crypto ETF sources",
      });
      expect(approved.status).toBe("approved");
      expect(approved.decisionReason).toBe("Verified all 3 crypto ETF sources");

      // Mark launched and verify persistence after another reload
      store2.markLaunched(enqueuedA.id, {
        marketId: enqueuedA.id,
        marketPda: Keypair.generate().publicKey.toBase58(),
        signature: "mock-sig-123",
      });
      store2.close();

      const store3 = new PersistentCuratorDraftStore(storePath);
      const reloadedA = store3.get(enqueuedA.id);
      expect(reloadedA?.status).toBe("launched");
      expect(reloadedA?.launchedSignature).toBe("mock-sig-123");

      // Rejected draft lifecycle
      const draftB = makeSampleDraft({
        question: "Will the Federal Reserve cut interest rates by 25bps next meeting?",
        category: "macro",
        truthSources: [
          "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm",
          "https://www.bls.gov/schedule/news_release/cpi.htm",
          "https://www.reuters.com/markets/us/",
        ],
      });
      const checksB = await verifyDraftTruthSources({
        truthSources: draftB.truthSources,
        category: draftB.category,
        fetchImpl: okFetch,
      });
      const enqueuedB = store3.enqueue({ draft: draftB, sourceChecks: checksB.checks });
      const rejectedB = store3.reject(enqueuedB.id, "Duplicate FOMC wording");
      expect(rejectedB.status).toBe("rejected");

      // Also verify CLI `veto` alias rejects cleanly
      const draftC = makeSampleDraft({
        question: "Will US CPI year-over-year fall below 2.5% next release?",
        category: "macro",
        truthSources: [
          "https://www.bls.gov/schedule/news_release/cpi.htm",
          "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm",
          "https://www.bea.gov/",
        ],
      });
      const checksC = await verifyDraftTruthSources({
        truthSources: draftC.truthSources,
        category: draftC.category,
        fetchImpl: okFetch,
      });
      const enqueuedC = store3.enqueue({ draft: draftC, sourceChecks: checksC.checks });
      store3.close();
      await runCuratorQueueCli({
        args: ["veto", enqueuedC.id, "--store", storePath, "--reason", "Vetoed via CLI alias"],
      });

      const store4 = new PersistentCuratorDraftStore(storePath);
      expect(store4.get(enqueuedB.id)?.status).toBe("rejected");
      expect(store4.get(enqueuedB.id)?.decisionReason).toBe("Duplicate FOMC wording");
      expect(store4.get(enqueuedC.id)?.status).toBe("rejected");
      expect(store4.get(enqueuedC.id)?.decisionReason).toBe("Vetoed via CLI alias");
      store4.close();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("enforces strict approval gating: launch impossible without explicit approval & curator tick never sends txs", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "am-p3-gate-"));
    const storePath = join(tmpDir, "curator-drafts.json");
    const metadataPath = join(tmpDir, "market-metadata.json");

    try {
      const store = new PersistentCuratorDraftStore(storePath);
      const draft = makeSampleDraft();
      const okFetch: FetchFn = async () =>
        new Response("<html><body>Live data content OK</body></html>", { status: 200 });
      const checks = await verifyDraftTruthSources({
        truthSources: draft.truthSources,
        category: draft.category,
        fetchImpl: okFetch,
      });
      const pending = store.enqueue({ draft, sourceChecks: checks.checks });

      // 1. Direct store launch gate rejects pending draft
      expect(() =>
        store.markLaunched(pending.id, {
          marketId: pending.id,
          marketPda: Keypair.generate().publicKey.toBase58(),
          signature: "should-never-happen",
        }),
      ).toThrow(/Approval gate violation/);
      store.close();

      // 2. CLI launch refuses unapproved draft without touching RPC
      const sentInstructions: string[] = [];
      const authority = Keypair.generate();
      const rpcPool = makeMockRpcPool({ sentInstructions, authority });

      await expect(
        runCuratorQueueCli({
          args: [
            "launch",
            pending.id,
            "--store",
            storePath,
            "--metadata-path",
            metadataPath,
            "--keypair",
            JSON.stringify(Array.from(authority.secretKey)),
          ],
          rpcPool,
          fetchImpl: okFetch,
        }),
      ).rejects.toThrow(/Approval gate violation/);
      expect(sentInstructions).toHaveLength(0);

      // 3. Approve via CLI, STILL confirm curator worker tick NEVER auto-launches approved drafts
      await runCuratorQueueCli({
        args: ["approve", pending.id, "--store", storePath, "--reason", "Operator checked"],
        fetchImpl: okFetch,
      });
      const checkApproved = new PersistentCuratorDraftStore(storePath);
      expect(checkApproved.get(pending.id)?.status).toBe("approved");
      checkApproved.close();

      const cfg = loadWorkerConfig("curator", {
        CHAIN_ID: "devnet",
        LLM_NIM_URL: "https://llm.mock.local/v1/chat/completions",
        LLM_NIM_API_KEY: "test-key",
        AUTHORITY_KEYPAIR_JSON: JSON.stringify(Array.from(authority.secretKey)),
      });
      // Least-privilege check: curator config strips all keys
      expect(cfg.authorityKeypairRaw).toBeNull();
      expect(cfg.resolverKeypairRaw).toBeNull();

      const mockFetch: FetchFn = async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("llm.mock.local")) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({ candidates: [] }),
                  },
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response("<html><body>Market candidate feed</body></html>", { status: 200 });
      };

      const tickStore = new PersistentCuratorDraftStore(storePath);
      const tickRes = await runCuratorDraftTick({
        rpcPool,
        config: cfg,
        store: tickStore,
        nowSec: 1_800_000_000,
        fetchImpl: mockFetch,
      });
      tickStore.close();
      expect(tickRes.autoLaunched).toBe(0);
      expect(sentInstructions).toHaveLength(0);

      // 4. Explicit CLI launch now succeeds on the approved draft
      const launchRes = await runCuratorQueueCli({
        args: [
          "launch",
          pending.id,
          "--store",
          storePath,
          "--metadata-path",
          metadataPath,
          "--keypair",
          JSON.stringify(Array.from(authority.secretKey)),
        ],
        rpcPool,
        fetchImpl: okFetch,
      });
      expect(launchRes.command).toBe("launch");
      expect(sentInstructions).toEqual(["create_market"]);
      const launchedCheck = new PersistentCuratorDraftStore(storePath);
      expect(launchedCheck.get(pending.id)?.status).toBe("launched");
      launchedCheck.close();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("flags Cloudflare-blocked sources and blocks approval when < 2 allowlisted sources are fetchable", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "am-p3-sources-"));
    const storePath = join(tmpDir, "curator-drafts.json");

    try {
      const store = new PersistentCuratorDraftStore(storePath);
      const draft = makeSampleDraft({
        truthSources: [
          "https://farside.co.uk/bitcoin-etf-flow-all-data/",
          "https://sosovalue.com/assets/etf/us-btc-spot",
          "https://www.coingecko.com/en/coins/bitcoin",
        ],
      });

      const cfMixedFetch: FetchFn = async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("farside.co.uk") || url.includes("sosovalue.com")) {
          return new Response("<html><title>Just a moment...</title></html>", {
            status: 403,
            headers: { server: "cloudflare", "cf-ray": "abc123" },
          });
        }
        return new Response("<html><body>Bitcoin $48,200</body></html>", { status: 200 });
      };

      const verifyRes = await verifyDraftTruthSources({
        truthSources: draft.truthSources,
        category: "crypto",
        fetchImpl: cfMixedFetch,
      });
      expect(verifyRes.allSourcesFetchable).toBe(false);
      expect(verifyRes.fetchableNonWikiCount).toBe(1);
      expect(verifyRes.checks.filter((c) => c.code === "SOURCE_BLOCKED_CLOUDFLARE")).toHaveLength(
        2,
      );

      const entry = store.enqueue({ draft, sourceChecks: verifyRes.checks });
      expect(entry.allSourcesFetchable).toBe(false);
      expect(entry.sourceWarnings.length).toBeGreaterThan(0);
      store.close();

      // CLI approve refuses because 2 of 3 sources returned Cloudflare challenges (only 1 OK)
      await expect(
        runCuratorQueueCli({
          args: ["approve", entry.id, "--store", storePath],
          fetchImpl: cfMixedFetch,
        }),
      ).rejects.toThrow(/source pre-flight failed/);
      const checkPending = new PersistentCuratorDraftStore(storePath);
      expect(checkPending.get(entry.id)?.status).toBe("pending");
      checkPending.close();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("runCuratorDraftTick deduplicates against existing drafts and active on-chain TrendBinary markets, enforces Phase-1 scope and rate limits", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "am-p3-drafter-"));
    const storePath = join(tmpDir, "curator-drafts.json");
    const metadataPath = join(tmpDir, "market-metadata.json");

    try {
      const nowSec = 1_800_000_000;
      const authority = Keypair.generate();
      const onChainMarkets = new Map<string, Buffer>();
      const sentInstructions: string[] = [];

      // Seed an active on-chain TrendBinary market about FOMC rate hold
      const existingRules: CanonicalMarketRules = {
        version: "1.0",
        question: "Will the Federal Reserve hold target rates steady at December FOMC?",
        outcomes: ["Yes", "No"],
        truthSources: [
          "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm",
          "https://www.reuters.com/markets/us/",
        ],
        resolutionLogic: "Yes if target range stays unchanged.",
        tieRule: "No.",
        voidConditions: ["Canceled"],
      };
      const existingParams = buildTrendMarketParams({
        startTime: nowSec - 3600,
        cutoffTime: nowSec + 18 * 3600,
        estimatedEndTime: nowSec + 24 * 3600,
        disputeWindow: 21_600,
        sourceTimeout: 86_400,
        twapWindow: 1_800,
        seedUnits: 100n * UNIT,
        initialProbBps: [5000, 5000],
        rules: existingRules,
      });
      const existingMarketPda = Keypair.generate().publicKey.toBase58();
      onChainMarkets.set(
        existingMarketPda,
        await BORSH_CODER.accounts.encode("Market", {
          market_id: Array.from(Buffer.from(existingParams.rulesHashHex.slice(2), "hex")),
          config: authority.publicKey,
          rules_hash: Array.from(Buffer.from(existingParams.rulesHashHex.slice(2), "hex")),
          kind: { TrendBinary: {} },
          state: { Active: {} },
          start_time: new BN(existingParams.startTime),
          cutoff_time: new BN(existingParams.cutoffTime),
          end_time: new BN(existingParams.endTime),
          dispute_window: new BN(existingParams.disputeWindow),
          source_timeout: new BN(existingParams.sourceTimeout),
          twap_window: new BN(existingParams.twapWindow),
          seed: new BN(existingParams.seedUnits.toString()),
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
          twap_last_ts: new BN(existingParams.startTime),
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
          evidence_hash: "",
          counter_evidence_hash: "",
        }),
      );
      await Bun.write(
        metadataPath,
        JSON.stringify({
          [existingParams.rulesHashHex.toLowerCase()]: {
            title: existingRules.question,
            category: "macro",
            outcomes: ["Yes", "No"],
            rules: existingRules,
          },
        }),
      );

      const rpcPool = makeMockRpcPool({ onChainMarkets, sentInstructions, authority });

      // 1. Absent LLM env logs cleanly and skips without throwing
      const noLlmCfg = loadWorkerConfig("curator", {
        CHAIN_ID: "devnet",
        MARKET_METADATA_PATH: metadataPath,
      });
      const store = new PersistentCuratorDraftStore(storePath);
      const noLlmRes = await runCuratorDraftTick({
        rpcPool,
        config: noLlmCfg,
        store,
        nowSec,
      });
      expect(noLlmRes.status).toBe("skipped");
      expect(noLlmRes.reason).toBe("llm_unconfigured");

      // 2. Active LLM tick proposes 3 items:
      //    (a) sports item (rejected by Phase-1 crypto+macro filter)
      //    (b) duplicate of on-chain FOMC market (rejected by dedupe)
      //    (c) fresh crypto ETF market with 3 valid sources (accepted into pending!)
      let llmCalls = 0;
      const mockFetch: FetchFn = async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("llm.mock.local")) {
          llmCalls++;
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      candidates: [
                        {
                          question: "Will Real Madrid win the Champions League final?",
                          category: "sports",
                          resolutionLogic: "UEFA official result.",
                          tieRule: "No.",
                          voidConditions: ["Canceled"],
                          cutoffHoursFromNow: 18,
                          endHoursFromNow: 24,
                          initialProbYesBps: 5500,
                          truthSources: ["https://www.uefa.com", "https://www.bbc.com"],
                          feasible: true,
                          feasibilityReason: "Valid sports market",
                        },
                        {
                          question:
                            "Will the Federal Reserve hold target rates steady at December FOMC?",
                          category: "macro",
                          resolutionLogic: "Federal Reserve statement.",
                          tieRule: "No.",
                          voidConditions: ["Postponed"],
                          cutoffHoursFromNow: 18,
                          endHoursFromNow: 24,
                          initialProbYesBps: 6000,
                          truthSources: [
                            "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm",
                            "https://www.bls.gov/schedule/news_release/cpi.htm",
                            "https://www.reuters.com/markets/us/",
                          ],
                          feasible: true,
                          feasibilityReason: "Matches macro feed",
                        },
                        {
                          question: "Will Solana TVL surpass $10B before week end?",
                          category: "crypto",
                          iconKey: "solana",
                          resolutionLogic: "Resolves Yes if DeFiLlama reports Solana TVL > $10B.",
                          tieRule: "No if at or below $10B.",
                          voidConditions: ["Sources unavailable"],
                          cutoffHoursFromNow: 20,
                          endHoursFromNow: 26,
                          initialProbYesBps: 4500,
                          truthSources: [
                            "https://defillama.com/chain/Solana",
                            "https://www.coingecko.com/en/coins/solana",
                            "https://www.theblock.co/data/crypto-markets/prices",
                          ],
                          feasible: true,
                          feasibilityReason: "Clear DeFi metric with 3 fetchable crypto sources",
                        },
                      ],
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response("<html><body>Verified crypto and macro feed text.</body></html>", {
          status: 200,
        });
      };

      const cfg = loadWorkerConfig("curator", {
        CHAIN_ID: "devnet",
        MARKET_METADATA_PATH: metadataPath,
        CURATOR_DRAFT_INTERVAL_SEC: "3600",
        CURATOR_MAX_PENDING_DRAFTS: "2",
        CURATOR_MAX_LLM_CALLS_PER_TICK: "1",
        LLM_NIM_URL: "https://llm.mock.local/v1/chat/completions",
        LLM_NIM_API_KEY: "test-key",
      });

      const tick1 = await runCuratorDraftTick({
        rpcPool,
        config: cfg,
        store,
        nowSec,
        fetchImpl: mockFetch,
      });
      expect(tick1.status).toBe("completed");
      expect(tick1.autoLaunched).toBe(0);
      expect(tick1.llmCallsUsed).toBe(1);
      expect(tick1.draftsCreated).toBe(1);
      expect(tick1.draftsSkipped.some((s) => s.reason.includes("PHASE1_SCOPE_REJECTED"))).toBe(
        true,
      );
      expect(tick1.draftsSkipped.some((s) => s.reason.includes("CURATOR_DRAFT_DUPLICATE"))).toBe(
        true,
      );
      expect(sentInstructions).toHaveLength(0);

      // 3. Interval rate-limit skips immediate second tick without calling LLM
      const tick2 = await runCuratorDraftTick({
        rpcPool,
        config: cfg,
        store,
        nowSec: nowSec + 120,
        fetchImpl: mockFetch,
      });
      expect(tick2.status).toBe("skipped");
      expect(tick2.reason).toBe("interval_backoff");
      expect(llmCalls).toBe(1);

      // 4. Even after interval passes, re-proposing same Solana TVL question is blocked by draft dedupe,
      //    and hitting maxPendingDrafts skips LLM completely
      const tick3 = await runCuratorDraftTick({
        rpcPool,
        config: cfg,
        store,
        nowSec: nowSec + 4000,
        fetchImpl: mockFetch,
      });
      expect(tick3.draftsCreated).toBe(0);
      expect(tick3.draftsSkipped.some((s) => s.reason.includes("CURATOR_DRAFT_DUPLICATE"))).toBe(
        true,
      );

      // Enqueue a second pending draft directly to hit maxPendingDrafts = 2
      const draft2 = makeSampleDraft();
      const checks2 = await verifyDraftTruthSources({
        truthSources: draft2.truthSources,
        category: draft2.category,
        fetchImpl: mockFetch,
      });
      store.enqueue({ draft: draft2, sourceChecks: checks2.checks });
      const tick4 = await runCuratorDraftTick({
        rpcPool,
        config: cfg,
        store,
        nowSec: nowSec + 8000,
        fetchImpl: mockFetch,
      });
      expect(tick4.status).toBe("skipped");
      expect(tick4.reason).toBe("max_pending_reached");
      expect(llmCalls).toBe(2);
      store.close();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
