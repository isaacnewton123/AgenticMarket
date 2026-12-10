import {
  accountDiscriminatorBase58,
  type DecodedMarket,
  decodeMarketAccount,
  maxPositionCapUnits,
} from "../../../app/src/solana/program.ts";
import type { WorkerConfig } from "../config/env.ts";
import { type FetchFn, invokeLlmJson } from "../lib/llm-client.ts";
import type { SolanaRpcPool } from "../lib/rpc-pool.ts";
import {
  isDomainAllowedForCategory,
  type TrendDraftInput,
  validateTrendDraft,
} from "../lib/validator.ts";
import {
  type CuratorDraftStatus,
  computeDraftIdentity,
  findDuplicateTopic,
  type PersistentCuratorDraftStore,
  verifyDraftTruthSources,
} from "./curator-store.ts";
import { fetchAllowlistedSourceContent, loadEventMarketMetadataCatalog } from "./event-evidence.ts";

export const PHASE1_CURATOR_CATEGORIES = ["crypto", "macro"] as const;
export type Phase1CuratorCategory = (typeof PHASE1_CURATOR_CATEGORIES)[number];

export interface CuratorCandidateFeed {
  category: Phase1CuratorCategory;
  url: string;
}

export const DEFAULT_PHASE1_CANDIDATE_FEEDS: readonly CuratorCandidateFeed[] = [
  { category: "crypto", url: "https://www.coingecko.com/en/coins/bitcoin" },
  { category: "crypto", url: "https://www.theblock.co/data/crypto-markets/prices" },
  { category: "macro", url: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" },
  { category: "macro", url: "https://www.bls.gov/schedule/news_release/cpi.htm" },
];

export interface LlmCuratorCandidateRaw {
  question?: unknown;
  category?: unknown;
  iconKey?: unknown;
  resolutionLogic?: unknown;
  tieRule?: unknown;
  voidConditions?: unknown;
  cutoffHoursFromNow?: unknown;
  endHoursFromNow?: unknown;
  cutoffTime?: unknown;
  estimatedEndTime?: unknown;
  initialProbYesBps?: unknown;
  truthSources?: unknown;
  feasible?: unknown;
  feasibilityReason?: unknown;
}

export interface LlmCuratorResponse {
  candidates?: LlmCuratorCandidateRaw[];
}

export interface CuratorDraftSkipDetail {
  question?: string;
  reason: string;
}

export interface CuratorDraftTickResult {
  status: "completed" | "skipped";
  reason?:
    | "llm_unconfigured"
    | "max_pending_reached"
    | "interval_backoff"
    | "no_candidate_feeds"
    | "llm_error";
  dryRun: boolean;
  candidateFeedsFetched: number;
  llmCallsUsed: number;
  draftsCreated: number;
  createdDraftIds: `0x${string}`[];
  flaggedDraftIds: `0x${string}`[];
  draftsSkipped: CuratorDraftSkipDetail[];
  autoLaunched: 0;
}

function isPhase1Category(value: unknown): value is Phase1CuratorCategory {
  return value === "crypto" || value === "macro";
}

export function resolvePhase1CandidateFeeds(
  configuredUrls: readonly string[],
): CuratorCandidateFeed[] {
  if (configuredUrls.length === 0) {
    return [...DEFAULT_PHASE1_CANDIDATE_FEEDS];
  }
  const feeds: CuratorCandidateFeed[] = [];
  for (const url of configuredUrls) {
    if (isDomainAllowedForCategory(url, "crypto").ok) {
      feeds.push({ category: "crypto", url });
    } else if (isDomainAllowedForCategory(url, "macro").ok) {
      feeds.push({ category: "macro", url });
    } else {
      console.log(
        JSON.stringify({
          type: "CURATOR_CANDIDATE_URL_REJECTED",
          url,
          reason: "URL must belong to Phase-1 crypto or macro domain allowlist",
        }),
      );
    }
  }
  return feeds;
}

function parseFiniteInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(value);
  }
  if (typeof value === "string" && value.trim()) {
    const num = Number(value.trim());
    if (Number.isFinite(num)) return Math.round(num);
  }
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function buildTrendDraftFromLlmCandidate(
  candidate: LlmCuratorCandidateRaw,
  nowSec: number,
):
  | {
      ok: true;
      draft: TrendDraftInput;
      iconKey?: string;
      feasibilityNotes?: string;
    }
  | { ok: false; reason: string; question?: string } {
  const question = typeof candidate.question === "string" ? candidate.question.trim() : "";
  if (candidate.feasible === false) {
    const why =
      typeof candidate.feasibilityReason === "string" && candidate.feasibilityReason.trim()
        ? candidate.feasibilityReason.trim()
        : "LLM marked candidate infeasible";
    return { ok: false, reason: `INFEASIBLE: ${why}`, ...(question ? { question } : {}) };
  }

  if (!isPhase1Category(candidate.category)) {
    return {
      ok: false,
      reason: `PHASE1_SCOPE_REJECTED: category "${String(candidate.category)}" is outside Phase-1 scope (crypto, macro only)`,
      ...(question ? { question } : {}),
    };
  }

  const truthSources = Array.isArray(candidate.truthSources)
    ? candidate.truthSources.map((s) => (typeof s === "string" ? s.trim() : "")).filter(Boolean)
    : [];

  const resolutionLogic =
    typeof candidate.resolutionLogic === "string" ? candidate.resolutionLogic.trim() : "";
  const tieRule =
    typeof candidate.tieRule === "string" && candidate.tieRule.trim()
      ? candidate.tieRule.trim()
      : "Resolves strictly per official primary truth sources; ties resolve No unless stated otherwise.";
  const voidConditions =
    Array.isArray(candidate.voidConditions) && candidate.voidConditions.length > 0
      ? candidate.voidConditions.map((v) => String(v).trim()).filter(Boolean)
      : [
          "Official announcement or release postponed past sourceTimeout window",
          "Fewer than 2 independent allowlisted truth sources remain fetchable",
        ];

  let cutoffTime: number;
  let estimatedEndTime: number;

  const explicitCutoff = parseFiniteInt(candidate.cutoffTime);
  const explicitEnd = parseFiniteInt(candidate.estimatedEndTime);
  if (
    explicitCutoff !== null &&
    explicitEnd !== null &&
    explicitCutoff > nowSec + 1800 &&
    explicitEnd > explicitCutoff + 900
  ) {
    cutoffTime = explicitCutoff;
    estimatedEndTime = explicitEnd;
  } else {
    const cutoffHours = clamp(parseFiniteInt(candidate.cutoffHoursFromNow) ?? 18, 2, 168);
    const endHours = clamp(
      parseFiniteInt(candidate.endHoursFromNow) ?? cutoffHours + 6,
      cutoffHours + 1,
      240,
    );
    cutoffTime = nowSec + cutoffHours * 3600;
    estimatedEndTime = nowSec + endHours * 3600;
  }

  const rawProbYes = parseFiniteInt(candidate.initialProbYesBps) ?? 5000;
  const probYes = clamp(rawProbYes, 1500, 8500);
  const seedUnits = 100_000_000n; // 100 USDC deep seed default

  const draft: TrendDraftInput = {
    question,
    category: candidate.category,
    outcomes: ["Yes", "No"],
    startTime: nowSec - 60,
    cutoffTime,
    estimatedEndTime,
    disputeWindow: 21_600,
    sourceTimeout: 86_400,
    twapWindow: 1_800,
    seedUnits,
    maxPositionUnits: maxPositionCapUnits(seedUnits),
    initialProbBps: [probYes, 10_000 - probYes],
    truthSources,
    resolutionLogic,
    tieRule,
    voidConditions,
  };

  const check = validateTrendDraft(draft);
  if (!check.ok) {
    return {
      ok: false,
      reason: `FIREWALL_REJECTED: ${check.errors.join(" | ")}`,
      ...(question ? { question } : {}),
    };
  }

  const iconKey = typeof candidate.iconKey === "string" ? candidate.iconKey.trim() : undefined;
  const feasibilityNotes =
    typeof candidate.feasibilityReason === "string"
      ? candidate.feasibilityReason.trim()
      : undefined;

  return {
    ok: true,
    draft,
    ...(iconKey ? { iconKey } : {}),
    ...(feasibilityNotes ? { feasibilityNotes } : {}),
  };
}

/**
 * P3 Phase-1 Curator worker tick (crypto + macro ONLY):
 * 1. Enforces interval, pending-queue cap, and per-tick LLM call budget.
 * 2. Fetches allowlisted Phase-1 candidate sources (reusing P2 fetch + Cloudflare detection).
 * 3. Uses LLM (`invokeLlmJson`) to draft & feasibility-check binary Yes/No event candidates.
 * 4. Runs deterministic validation, topic deduplication, and live pre-flight fetch checks
 *    on each proposed truth source, persisting drafts as "pending".
 * 5. NEVER holds keypairs, NEVER signs transactions, and NEVER auto-launches markets.
 */
export async function runCuratorDraftTick(params: {
  rpcPool: SolanaRpcPool;
  config: WorkerConfig;
  store: PersistentCuratorDraftStore;
  nowSec?: number;
  fetchImpl?: FetchFn;
  dryRun?: boolean;
}): Promise<CuratorDraftTickResult> {
  const dryRun = Boolean(params.dryRun);
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const createdDraftIds: `0x${string}`[] = [];
  const flaggedDraftIds: `0x${string}`[] = [];
  const draftsSkipped: CuratorDraftSkipDetail[] = [];

  if (params.config.llmTiers.length === 0) {
    console.log(
      JSON.stringify({
        type: "CURATOR_LLM_UNCONFIGURED",
        message: "No LLM failover tiers configured; curator skipping drafting cleanly.",
      }),
    );
    return {
      status: "skipped",
      reason: "llm_unconfigured",
      dryRun,
      candidateFeedsFetched: 0,
      llmCallsUsed: 0,
      draftsCreated: 0,
      createdDraftIds,
      flaggedDraftIds,
      draftsSkipped,
      autoLaunched: 0,
    };
  }

  const pendingCount = params.store.countPending();
  if (pendingCount >= params.config.curatorMaxPendingDrafts) {
    console.log(
      JSON.stringify({
        type: "CURATOR_MAX_PENDING_REACHED",
        pendingCount,
        maxPending: params.config.curatorMaxPendingDrafts,
      }),
    );
    return {
      status: "skipped",
      reason: "max_pending_reached",
      dryRun,
      candidateFeedsFetched: 0,
      llmCallsUsed: 0,
      draftsCreated: 0,
      createdDraftIds,
      flaggedDraftIds,
      draftsSkipped,
      autoLaunched: 0,
    };
  }

  const lastTick = params.store.getLastDraftTickSec();
  if (lastTick > 0 && nowSec - lastTick < params.config.curatorDraftIntervalSec) {
    console.log(
      JSON.stringify({
        type: "CURATOR_INTERVAL_ACTIVE",
        lastTick,
        nextAllowedAt: lastTick + params.config.curatorDraftIntervalSec,
        nowSec,
      }),
    );
    return {
      status: "skipped",
      reason: "interval_backoff",
      dryRun,
      candidateFeedsFetched: 0,
      llmCallsUsed: 0,
      draftsCreated: 0,
      createdDraftIds,
      flaggedDraftIds,
      draftsSkipped,
      autoLaunched: 0,
    };
  }

  const candidateFeeds = resolvePhase1CandidateFeeds(params.config.curatorCandidateUrls);
  const fetchedFeeds = await Promise.all(
    candidateFeeds.map(async (feed) => {
      const res = await fetchAllowlistedSourceContent({
        url: feed.url,
        category: feed.category,
        timeoutMs: params.config.sourceFetchTimeoutMs,
        ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
      });
      return { feed, res };
    }),
  );

  const untrustedSources: Array<{ url: string; content: string }> = [];
  const fetchedUrls: string[] = [];
  for (const item of fetchedFeeds) {
    if (item.res.ok) {
      fetchedUrls.push(item.feed.url);
      untrustedSources.push({
        url: item.feed.url,
        content: `[${item.feed.category.toUpperCase()}] ${item.res.sanitizedText}`,
      });
    }
  }

  if (untrustedSources.length === 0) {
    console.log(
      JSON.stringify({
        type: "CURATOR_NO_CANDIDATE_FEEDS",
        attempted: candidateFeeds.map((f) => f.url),
      }),
    );
    return {
      status: "skipped",
      reason: "no_candidate_feeds",
      dryRun,
      candidateFeedsFetched: 0,
      llmCallsUsed: 0,
      draftsCreated: 0,
      createdDraftIds,
      flaggedDraftIds,
      draftsSkipped,
      autoLaunched: 0,
    };
  }

  // Load existing active on-chain TrendBinary markets for deduplication
  const marketAccounts = await params.rpcPool.getProgramAccounts(params.config.programId, [
    { memcmp: { offset: 0, bytes: accountDiscriminatorBase58("Market") } },
  ]);
  const activeTrendMarkets: DecodedMarket[] = marketAccounts
    .map((acc) => decodeMarketAccount(acc.pubkey.toBase58(), acc.account.data))
    .filter((m) => m.kind === "TrendBinary" && m.state !== "Final");
  const metadataCatalog = loadEventMarketMetadataCatalog({
    metadataPath: params.config.marketMetadataPath,
    specsPath: params.config.curatorSpecsPath,
  });
  const existingDrafts = params.store.list();

  const existingTopicsSummary = [
    ...activeTrendMarkets.map((m) => {
      const title = metadataCatalog.get(m.rulesHash.toLowerCase())?.title ?? m.marketId;
      return `- [on-chain] ${title} (ends ${new Date(m.endTime * 1000).toISOString()})`;
    }),
    ...existingDrafts
      .filter((d) => d.status !== "rejected")
      .map(
        (d) =>
          `- [${d.status}] ${d.draft.question} (ends ${new Date(d.draft.estimatedEndTime * 1000).toISOString()})`,
      ),
  ];

  const remainingCapacity = Math.max(1, params.config.curatorMaxPendingDrafts - pendingCount);
  const maxToPropose = Math.min(2, remainingCapacity);

  if (params.config.curatorMaxLlmCallsPerTick < 1) {
    return {
      status: "skipped",
      reason: "llm_error",
      dryRun,
      candidateFeedsFetched: untrustedSources.length,
      llmCallsUsed: 0,
      draftsCreated: 0,
      createdDraftIds,
      flaggedDraftIds,
      draftsSkipped,
      autoLaunched: 0,
    };
  }

  let llmRes: Awaited<ReturnType<typeof invokeLlmJson<LlmCuratorResponse>>>;
  let llmCallsUsed = 0;
  try {
    llmCallsUsed = 1;
    llmRes = await invokeLlmJson<LlmCuratorResponse>(
      params.config.llmTiers,
      {
        role: "curator",
        systemPrompt: [
          "You are the Agentic Market Phase-1 Event Market Curator.",
          "Your ONLY job is to draft high-quality binary (Yes/No) prediction market candidates from the provided crypto and macro feeds for human operator review.",
          "Phase-1 strict scope: category MUST be 'crypto' or 'macro' ONLY (no sports, esports, or culture).",
          "Feasibility rules:",
          "1. Every question MUST be unambiguous, objective, and verifiable from public HTTPS sources at resolution time.",
          "2. Provide 3 independent allowlisted HTTPS truthSources when possible (avoid Cloudflare-blocked or login-walled sites; e.g. coingecko.com, theblock.co, coinmarketcap.com, defillama.com, sec.gov, federalreserve.gov, bls.gov, bea.gov, ecb.europa.eu, reuters.com, wikipedia.org; never rely solely on Wikipedia).",
          "3. cutoffHoursFromNow must be < endHoursFromNow with sensible timing for the event.",
          "4. Set feasible: false if no clean, non-duplicate candidate is justified by the source context.",
          "Output strict JSON matching: { candidates: [{ question, category, iconKey?, resolutionLogic, tieRule, voidConditions, cutoffHoursFromNow, endHoursFromNow, initialProbYesBps, truthSources, feasible, feasibilityReason }] }.",
        ].join(" "),
        userPrompt: [
          `Current UTC time: ${new Date(nowSec * 1000).toISOString()} (unix=${nowSec}).`,
          `Propose up to ${maxToPropose} distinct non-duplicate crypto/macro market candidate(s).`,
          existingTopicsSummary.length > 0
            ? `Existing active markets & drafts (DO NOT duplicate these):\n${existingTopicsSummary.join("\n")}`
            : "No active trend markets or pending drafts exist yet.",
        ].join("\n\n"),
        untrustedSources,
      },
      params.config.llmTimeoutMs,
      params.fetchImpl,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(JSON.stringify({ type: "CURATOR_LLM_FAILED", error: msg }));
    return {
      status: "skipped",
      reason: "llm_error",
      dryRun,
      candidateFeedsFetched: untrustedSources.length,
      llmCallsUsed,
      draftsCreated: 0,
      createdDraftIds,
      flaggedDraftIds,
      draftsSkipped,
      autoLaunched: 0,
    };
  }

  // Record tick timestamp even if candidates are filtered, preventing rapid LLM retry loops
  params.store.setLastDraftTickSec(nowSec);

  const candidates = Array.isArray(llmRes.data?.candidates) ? llmRes.data.candidates : [];
  for (const candidate of candidates) {
    if (params.store.countPending() >= params.config.curatorMaxPendingDrafts) {
      draftsSkipped.push({
        ...(typeof candidate.question === "string" ? { question: candidate.question } : {}),
        reason: "CURATOR_MAX_PENDING_REACHED",
      });
      break;
    }

    const parsed = buildTrendDraftFromLlmCandidate(candidate, nowSec);
    if (!parsed.ok) {
      draftsSkipped.push({
        ...(parsed.question ? { question: parsed.question } : {}),
        reason: parsed.reason,
      });
      continue;
    }

    const identity = computeDraftIdentity(parsed.draft);
    const dup = findDuplicateTopic({
      question: parsed.draft.question,
      rulesHash: identity.marketParams.rulesHashHex,
      estimatedEndTime: parsed.draft.estimatedEndTime,
      existingDrafts: params.store.list(),
      activeTrendMarkets,
      metadataCatalog,
    });
    if (dup) {
      console.log(
        JSON.stringify({
          type: "CURATOR_DRAFT_DUPLICATE",
          question: parsed.draft.question,
          matchedKind: dup.kind,
          matchedRefId: dup.refId,
          similarity: dup.similarity,
        }),
      );
      draftsSkipped.push({
        question: parsed.draft.question,
        reason: `CURATOR_DRAFT_DUPLICATE (${dup.kind}:${dup.refId})`,
      });
      continue;
    }

    const sourceVerify = await verifyDraftTruthSources({
      truthSources: parsed.draft.truthSources,
      category: parsed.draft.category,
      timeoutMs: params.config.sourceFetchTimeoutMs,
      ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
    });

    const stored = params.store.enqueue({
      draft: parsed.draft,
      sourceChecks: sourceVerify.checks,
      iconKey: parsed.iconKey,
      feasibilityNotes: parsed.feasibilityNotes,
      candidateFeedUrls: fetchedUrls,
      llmTier: llmRes.tier,
      llmModel: llmRes.model,
    });

    createdDraftIds.push(stored.id);
    if (!stored.allSourcesFetchable || stored.sourceWarnings.length > 0) {
      flaggedDraftIds.push(stored.id);
    }

    console.log(
      JSON.stringify({
        type: "CURATOR_DRAFT_ENQUEUED",
        draftId: stored.id,
        status: stored.status satisfies CuratorDraftStatus,
        category: stored.draft.category,
        question: stored.draft.question,
        allSourcesFetchable: stored.allSourcesFetchable,
        fetchableNonWikiCount: stored.fetchableNonWikiCount,
        sourceWarnings: stored.sourceWarnings,
      }),
    );
  }

  return {
    status: "completed",
    dryRun,
    candidateFeedsFetched: untrustedSources.length,
    llmCallsUsed,
    draftsCreated: createdDraftIds.length,
    createdDraftIds,
    flaggedDraftIds,
    draftsSkipped,
    autoLaunched: 0,
  };
}
