import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { CreateMarketParamsInput, DecodedMarket } from "../../../app/src/solana/program.ts";
import type { FetchFn } from "../lib/llm-client.ts";
import {
  buildTrendMarketParams,
  type CanonicalMarketRules,
  computeSolanaMarketId,
} from "../lib/market-rules.ts";
import {
  isDomainAllowedForCategory,
  type TrendDraftInput,
  validateTrendDraft,
  type WorkerMarketCategory,
} from "../lib/validator.ts";
import { type EventMarketMetadataEntry, fetchAllowlistedSourceContent } from "./event-evidence.ts";

export type CuratorDraftStatus = "pending" | "approved" | "rejected" | "launched";

export interface CuratorSourceCheck {
  url: string;
  hostname: string | null;
  allowlisted: boolean;
  isWiki: boolean;
  ok: boolean;
  code: string;
  status: number | null;
  durationMs: number;
  contentLength: number;
  error?: string;
  checkedAtIso: string;
}

export interface StoredCuratorDraft {
  id: `0x${string}`;
  draft: {
    question: string;
    category: WorkerMarketCategory;
    outcomes: string[];
    contestantsCount?: number;
    startTime: number;
    cutoffTime: number;
    estimatedEndTime: number;
    eventStartTime?: number;
    disputeWindow: number;
    sourceTimeout: number;
    twapWindow: number;
    seedUnits: string;
    maxPositionUnits: string;
    initialProbBps: number[];
    truthSources: string[];
    resolutionLogic: string;
    tieRule: string;
    voidConditions: string[];
  };
  rules: CanonicalMarketRules;
  rulesHash: `0x${string}`;
  iconKey?: string;
  status: CuratorDraftStatus;
  feasibilityNotes?: string;
  candidateFeedUrls?: string[];
  llmTier?: string;
  llmModel?: string;
  sourceChecks: CuratorSourceCheck[];
  fetchableNonWikiCount: number;
  allSourcesFetchable: boolean;
  sourceWarnings: string[];
  createdAtIso: string;
  updatedAtIso: string;
  decisionReason?: string;
  approvedAtIso?: string;
  rejectedAtIso?: string;
  launchedAtIso?: string;
  launchedMarketId?: `0x${string}`;
  launchedMarketPda?: string;
  launchedSignature?: string | null;
}

interface PersistedDraftStoreFile {
  version: 1;
  lastDraftTickSec: number;
  drafts: Record<string, StoredCuratorDraft>;
}

export interface SourceVerificationSummary {
  checks: CuratorSourceCheck[];
  fetchableCount: number;
  fetchableNonWikiCount: number;
  allSourcesFetchable: boolean;
  warnings: string[];
}

export function serializeTrendDraft(draft: TrendDraftInput): StoredCuratorDraft["draft"] {
  return {
    question: draft.question,
    category: draft.category,
    outcomes: [...draft.outcomes],
    ...(draft.contestantsCount !== undefined ? { contestantsCount: draft.contestantsCount } : {}),
    startTime: draft.startTime,
    cutoffTime: draft.cutoffTime,
    estimatedEndTime: draft.estimatedEndTime,
    ...(draft.eventStartTime !== undefined ? { eventStartTime: draft.eventStartTime } : {}),
    disputeWindow: draft.disputeWindow,
    sourceTimeout: draft.sourceTimeout,
    twapWindow: draft.twapWindow,
    seedUnits: draft.seedUnits.toString(),
    maxPositionUnits: draft.maxPositionUnits.toString(),
    initialProbBps: [...draft.initialProbBps],
    truthSources: [...draft.truthSources],
    resolutionLogic: draft.resolutionLogic,
    tieRule: draft.tieRule,
    voidConditions: [...draft.voidConditions],
  };
}

export function deserializeTrendDraft(stored: StoredCuratorDraft["draft"]): TrendDraftInput {
  return {
    question: stored.question,
    category: stored.category,
    outcomes: [...stored.outcomes],
    ...(stored.contestantsCount !== undefined ? { contestantsCount: stored.contestantsCount } : {}),
    startTime: stored.startTime,
    cutoffTime: stored.cutoffTime,
    estimatedEndTime: stored.estimatedEndTime,
    ...(stored.eventStartTime !== undefined ? { eventStartTime: stored.eventStartTime } : {}),
    disputeWindow: stored.disputeWindow,
    sourceTimeout: stored.sourceTimeout,
    twapWindow: stored.twapWindow,
    seedUnits: BigInt(stored.seedUnits),
    maxPositionUnits: BigInt(stored.maxPositionUnits),
    initialProbBps: [...stored.initialProbBps],
    truthSources: [...stored.truthSources],
    resolutionLogic: stored.resolutionLogic,
    tieRule: stored.tieRule,
    voidConditions: [...stored.voidConditions],
  };
}

export function computeDraftIdentity(draft: TrendDraftInput): {
  id: `0x${string}`;
  rules: CanonicalMarketRules;
  marketParams: CreateMarketParamsInput;
} {
  const check = validateTrendDraft(draft);
  if (!check.ok) {
    throw new Error(`Trend draft failed deterministic validation: ${check.errors.join(" | ")}`);
  }
  if (draft.outcomes.length !== 2) {
    throw new Error(
      `Binary event markets require exactly 2 outcomes; got ${draft.outcomes.length}.`,
    );
  }
  const out0 = draft.outcomes[0]?.trim() || "Yes";
  const out1 = draft.outcomes[1]?.trim() || "No";
  const rules: CanonicalMarketRules = {
    version: "1.0",
    question: draft.question.trim(),
    outcomes: [out0, out1],
    truthSources: draft.truthSources,
    resolutionLogic: draft.resolutionLogic.trim(),
    tieRule: draft.tieRule.trim(),
    voidConditions: draft.voidConditions,
  };
  const [prob0, prob1] = draft.initialProbBps;
  if (prob0 === undefined || prob1 === undefined) {
    throw new Error("Binary event market requires 2 initialProbBps entries.");
  }
  const marketParams = buildTrendMarketParams({
    startTime: draft.startTime,
    cutoffTime: draft.cutoffTime,
    estimatedEndTime: draft.estimatedEndTime,
    disputeWindow: draft.disputeWindow,
    sourceTimeout: draft.sourceTimeout,
    twapWindow: draft.twapWindow,
    seedUnits: draft.seedUnits,
    initialProbBps: [prob0, prob1],
    rules,
  });
  const id = computeSolanaMarketId(marketParams);
  return { id, rules, marketParams };
}

export function summarizeSourceChecks(
  checks: readonly CuratorSourceCheck[],
): Omit<SourceVerificationSummary, "checks"> {
  const warnings: string[] = [];
  const uniqueOkDomains = new Set<string>();
  const uniqueOkNonWikiDomains = new Set<string>();

  for (const check of checks) {
    if (!check.allowlisted) {
      warnings.push(`Source not allowlisted: ${check.url}`);
      continue;
    }
    if (!check.ok) {
      warnings.push(
        `Source check failed (${check.code}${check.status ? ` HTTP ${check.status}` : ""}): ${check.url}`,
      );
      continue;
    }
    if (check.hostname) {
      uniqueOkDomains.add(check.hostname);
      if (!check.isWiki) {
        uniqueOkNonWikiDomains.add(check.hostname);
      }
    }
  }

  if (checks.length < 3) {
    warnings.push(
      `Recommended 3 truth sources (quorum needs 2 + 1 spare); draft lists ${checks.length}.`,
    );
  }
  if (uniqueOkDomains.size < 2) {
    warnings.push(
      `Only ${uniqueOkDomains.size} allowlisted source domain(s) are currently fetchable (need >= 2 for resolver quorum).`,
    );
  }
  if (uniqueOkNonWikiDomains.size < 1) {
    warnings.push("At least 1 non-wiki fetchable allowlisted source domain is required.");
  }

  const allSourcesFetchable = checks.length > 0 && checks.every((c) => c.allowlisted && c.ok);
  return {
    fetchableCount: uniqueOkDomains.size,
    fetchableNonWikiCount: uniqueOkNonWikiDomains.size,
    allSourcesFetchable,
    warnings,
  };
}

/**
 * Verifies every proposed truth source live using the P2 allowlisted fetch layer
 * (including browser headers and Cloudflare challenge detection).
 */
export async function verifyDraftTruthSources(params: {
  truthSources: readonly string[];
  category: WorkerMarketCategory;
  timeoutMs?: number;
  fetchImpl?: FetchFn;
}): Promise<SourceVerificationSummary> {
  const checks = await Promise.all(
    params.truthSources.map(async (url): Promise<CuratorSourceCheck> => {
      const checkedAtIso = new Date().toISOString();
      const domainCheck = isDomainAllowedForCategory(url, params.category);
      const res = await fetchAllowlistedSourceContent({
        url,
        category: params.category,
        ...(params.timeoutMs !== undefined ? { timeoutMs: params.timeoutMs } : {}),
        ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
      });
      if (res.ok) {
        return {
          url,
          hostname: res.host,
          allowlisted: domainCheck.ok,
          isWiki: domainCheck.isWiki,
          ok: true,
          code: res.code,
          status: res.status,
          durationMs: res.durationMs,
          contentLength: res.contentLength,
          checkedAtIso,
        };
      }
      return {
        url,
        hostname: domainCheck.host,
        allowlisted: domainCheck.ok,
        isWiki: domainCheck.isWiki,
        ok: false,
        code: res.code,
        status: res.status,
        durationMs: res.durationMs,
        contentLength: res.contentLength,
        error: res.error,
        checkedAtIso,
      };
    }),
  );

  return {
    checks,
    ...summarizeSourceChecks(checks),
  };
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "has",
  "have",
  "in",
  "is",
  "it",
  "of",
  "on",
  "or",
  "that",
  "the",
  "this",
  "to",
  "will",
  "with",
]);

function normalizeQuestionText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeQuestion(raw: string): Set<string> {
  const tokens = normalizeQuestionText(raw)
    .split(" ")
    .filter((tok) => tok.length > 1 && !STOP_WORDS.has(tok));
  return new Set(tokens);
}

export function computeQuestionSimilarity(a: string, b: string): number {
  const normA = normalizeQuestionText(a);
  const normB = normalizeQuestionText(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;
  const tokensA = tokenizeQuestion(a);
  const tokensB = tokenizeQuestion(b);
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let intersection = 0;
  for (const tok of tokensA) {
    if (tokensB.has(tok)) intersection++;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  return union === 0 ? 0 : intersection / union;
}

export interface DuplicateTopicMatch {
  kind: "existing_draft" | "active_market";
  refId: string;
  question: string;
  similarity: number;
}

const OVERLAPPING_WINDOW_SEC = 12 * 3600;
const QUESTION_SIMILARITY_THRESHOLD = 0.65;

/**
 * Checks whether a candidate draft duplicates an existing draft (`pending`, `approved`, `launched`)
 * or an active on-chain `TrendBinary` market within an overlapping end-time window.
 */
export function findDuplicateTopic(params: {
  question: string;
  rulesHash: `0x${string}`;
  estimatedEndTime: number;
  existingDrafts: readonly StoredCuratorDraft[];
  activeTrendMarkets: readonly DecodedMarket[];
  metadataCatalog: ReadonlyMap<string, EventMarketMetadataEntry>;
}): DuplicateTopicMatch | null {
  const targetRulesHash = params.rulesHash.toLowerCase();

  for (const existing of params.existingDrafts) {
    if (existing.status === "rejected") continue;
    const sameWindow =
      Math.abs(existing.draft.estimatedEndTime - params.estimatedEndTime) <= OVERLAPPING_WINDOW_SEC;
    if (existing.rulesHash.toLowerCase() === targetRulesHash && sameWindow) {
      return {
        kind: "existing_draft",
        refId: existing.id,
        question: existing.draft.question,
        similarity: 1,
      };
    }
    if (sameWindow) {
      const sim = computeQuestionSimilarity(params.question, existing.draft.question);
      if (sim >= QUESTION_SIMILARITY_THRESHOLD) {
        return {
          kind: "existing_draft",
          refId: existing.id,
          question: existing.draft.question,
          similarity: sim,
        };
      }
    }
  }

  for (const m of params.activeTrendMarkets) {
    if (m.kind !== "TrendBinary") continue;
    const isOpenOrPendingSettlement = m.state !== "Final";
    if (!isOpenOrPendingSettlement) continue;
    const sameWindow = Math.abs(m.endTime - params.estimatedEndTime) <= OVERLAPPING_WINDOW_SEC;
    const meta = params.metadataCatalog.get(m.rulesHash.toLowerCase());
    if (m.rulesHash.toLowerCase() === targetRulesHash && sameWindow) {
      return {
        kind: "active_market",
        refId: m.marketId,
        question: meta?.title ?? m.rulesHash,
        similarity: 1,
      };
    }
    if (sameWindow && meta?.title) {
      const sim = computeQuestionSimilarity(params.question, meta.title);
      if (sim >= QUESTION_SIMILARITY_THRESHOLD) {
        return {
          kind: "active_market",
          refId: m.marketId,
          question: meta.title,
          similarity: sim,
        };
      }
    }
  }

  return null;
}

/**
 * Durable SQLite-backed draft queue (`bun:sqlite` WAL) for the P3 Curator -> Operator approval workflow.
 * Survives worker restarts and enforces explicit operator approval before launch.
 */
export class PersistentCuratorDraftStore {
  private readonly db: Database;

  constructor(private readonly filePath: string) {
    const dbTarget = !filePath
      ? ":memory:"
      : filePath.endsWith(".json")
        ? `${filePath}.sqlite`
        : filePath;
    if (dbTarget !== ":memory:") {
      mkdirSync(dirname(dbTarget), { recursive: true });
    }
    this.db = new Database(dbTarget, { create: true });
    if (dbTarget !== ":memory:") {
      this.db.run("PRAGMA journal_mode = WAL;");
      this.db.run("PRAGMA synchronous = NORMAL;");
    }
    this.migrate();
    this.importLegacyJsonIfNeeded();
  }

  private migrate(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS curator_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS curator_drafts (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        created_at_iso TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_curator_drafts_status ON curator_drafts (status, created_at_iso);
    `);
  }

  private importLegacyJsonIfNeeded(): void {
    if (!this.filePath?.endsWith(".json") || !existsSync(this.filePath)) {
      return;
    }
    const existingCount =
      this.db.query<{ cnt: number }, []>("SELECT COUNT(*) AS cnt FROM curator_drafts").get()?.cnt ??
      0;
    if (existingCount > 0) return;

    try {
      const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as PersistedDraftStoreFile;
      if (parsed && typeof parsed === "object") {
        if (
          typeof parsed.lastDraftTickSec === "number" &&
          Number.isFinite(parsed.lastDraftTickSec)
        ) {
          this.setLastDraftTickSec(parsed.lastDraftTickSec);
        }
        if (parsed.drafts && typeof parsed.drafts === "object") {
          for (const item of Object.values(parsed.drafts)) {
            if (item && typeof item === "object" && item.id) {
              this.saveDraftRow(item);
            }
          }
        }
      }
    } catch {
      // Ignore corrupt legacy JSON
    }
  }

  private saveDraftRow(entry: StoredCuratorDraft): void {
    this.db
      .query(
        `INSERT INTO curator_drafts (id, status, created_at_iso, payload_json)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           payload_json = excluded.payload_json`,
      )
      .run(entry.id.toLowerCase(), entry.status, entry.createdAtIso, JSON.stringify(entry));
  }

  close(): void {
    try {
      this.db.run("PRAGMA wal_checkpoint(TRUNCATE);");
    } catch {
      // Ignore if in-memory
    }
    this.db.close();
  }

  getLastDraftTickSec(): number {
    const row = this.db
      .query<{ value: string }, [string]>("SELECT value FROM curator_meta WHERE key = ?")
      .get("lastDraftTickSec");
    if (!row) return 0;
    const parsed = Number(row.value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  setLastDraftTickSec(nowSec: number): void {
    this.db
      .query(
        `INSERT INTO curator_meta (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run("lastDraftTickSec", String(nowSec));
  }

  list(status?: CuratorDraftStatus): StoredCuratorDraft[] {
    const rows = status
      ? this.db
          .query<{ payload_json: string }, [string]>(
            "SELECT payload_json FROM curator_drafts WHERE status = ? ORDER BY created_at_iso DESC",
          )
          .all(status)
      : this.db
          .query<{ payload_json: string }, []>(
            "SELECT payload_json FROM curator_drafts ORDER BY created_at_iso DESC",
          )
          .all();
    return rows.map((r) => JSON.parse(r.payload_json) as StoredCuratorDraft);
  }

  get(id: string): StoredCuratorDraft | null {
    const row = this.db
      .query<{ payload_json: string }, [string]>(
        "SELECT payload_json FROM curator_drafts WHERE id = ?",
      )
      .get(id.toLowerCase());
    return row ? (JSON.parse(row.payload_json) as StoredCuratorDraft) : null;
  }

  countPending(): number {
    const row = this.db
      .query<{ cnt: number }, []>(
        "SELECT COUNT(*) AS cnt FROM curator_drafts WHERE status = 'pending'",
      )
      .get();
    return row?.cnt ?? 0;
  }

  enqueue(params: {
    draft: TrendDraftInput;
    sourceChecks: CuratorSourceCheck[];
    iconKey?: string;
    feasibilityNotes?: string;
    candidateFeedUrls?: string[];
    llmTier?: string;
    llmModel?: string;
  }): StoredCuratorDraft {
    const { id, rules, marketParams } = computeDraftIdentity(params.draft);
    const existing = this.get(id);
    if (existing) {
      return existing;
    }

    const summary = summarizeSourceChecks(params.sourceChecks);
    const nowIso = new Date().toISOString();
    const entry: StoredCuratorDraft = {
      id,
      draft: serializeTrendDraft(params.draft),
      rules,
      rulesHash: marketParams.rulesHashHex,
      ...(params.iconKey ? { iconKey: params.iconKey } : {}),
      status: "pending",
      ...(params.feasibilityNotes ? { feasibilityNotes: params.feasibilityNotes } : {}),
      ...(params.candidateFeedUrls?.length
        ? { candidateFeedUrls: [...params.candidateFeedUrls] }
        : {}),
      ...(params.llmTier ? { llmTier: params.llmTier } : {}),
      ...(params.llmModel ? { llmModel: params.llmModel } : {}),
      sourceChecks: [...params.sourceChecks],
      fetchableNonWikiCount: summary.fetchableNonWikiCount,
      allSourcesFetchable: summary.allSourcesFetchable,
      sourceWarnings: summary.warnings,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    this.saveDraftRow(entry);
    return entry;
  }

  updateSourceChecks(id: string, checks: CuratorSourceCheck[]): StoredCuratorDraft {
    const entry = this.get(id);
    if (!entry) {
      throw new Error(`Curator draft ${id} not found.`);
    }
    const summary = summarizeSourceChecks(checks);
    entry.sourceChecks = [...checks];
    entry.fetchableNonWikiCount = summary.fetchableNonWikiCount;
    entry.allSourcesFetchable = summary.allSourcesFetchable;
    entry.sourceWarnings = summary.warnings;
    entry.updatedAtIso = new Date().toISOString();
    this.saveDraftRow(entry);
    return entry;
  }

  approve(
    id: string,
    params: { sourceChecks: CuratorSourceCheck[]; reason?: string },
  ): StoredCuratorDraft {
    const entry = this.get(id);
    if (!entry) {
      throw new Error(`Curator draft ${id} not found.`);
    }
    if (entry.status !== "pending") {
      throw new Error(
        `Cannot approve draft ${id}: current status is "${entry.status}" (expected "pending").`,
      );
    }

    const summary = summarizeSourceChecks(params.sourceChecks);
    entry.sourceChecks = [...params.sourceChecks];
    entry.fetchableNonWikiCount = summary.fetchableNonWikiCount;
    entry.allSourcesFetchable = summary.allSourcesFetchable;
    entry.sourceWarnings = summary.warnings;

    if (summary.fetchableCount < 2 || summary.fetchableNonWikiCount < 1) {
      entry.updatedAtIso = new Date().toISOString();
      this.saveDraftRow(entry);
      throw new Error(
        `Cannot approve draft ${id}: source pre-flight failed (${summary.warnings.join(" | ")}).`,
      );
    }

    const nowIso = new Date().toISOString();
    entry.status = "approved";
    entry.approvedAtIso = nowIso;
    entry.updatedAtIso = nowIso;
    if (params.reason?.trim()) {
      entry.decisionReason = params.reason.trim();
    }
    this.saveDraftRow(entry);
    return entry;
  }

  reject(id: string, reason: string): StoredCuratorDraft {
    const trimmed = reason.trim();
    if (!trimmed) {
      throw new Error("A non-empty --reason is required when rejecting a curator draft.");
    }
    const entry = this.get(id);
    if (!entry) {
      throw new Error(`Curator draft ${id} not found.`);
    }
    if (entry.status === "launched") {
      throw new Error(`Cannot reject draft ${id}: already launched on-chain.`);
    }
    const nowIso = new Date().toISOString();
    entry.status = "rejected";
    entry.rejectedAtIso = nowIso;
    entry.updatedAtIso = nowIso;
    entry.decisionReason = trimmed;
    this.saveDraftRow(entry);
    return entry;
  }

  markLaunched(
    id: string,
    launch: {
      marketId: `0x${string}`;
      marketPda: string;
      signature: string | null;
    },
  ): StoredCuratorDraft {
    const entry = this.get(id);
    if (!entry) {
      throw new Error(`Curator draft ${id} not found.`);
    }
    if (entry.status !== "approved") {
      throw new Error(
        `Approval gate violation: draft ${id} has status "${entry.status}" and cannot be launched without explicit operator approval.`,
      );
    }
    const nowIso = new Date().toISOString();
    entry.status = "launched";
    entry.launchedAtIso = nowIso;
    entry.updatedAtIso = nowIso;
    entry.launchedMarketId = launch.marketId;
    entry.launchedMarketPda = launch.marketPda;
    entry.launchedSignature = launch.signature;
    this.saveDraftRow(entry);
    return entry;
  }
}
