import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { AccountLayout } from "@solana/spl-token";
import type { Keypair } from "@solana/web3.js";
import {
  ARBITER_TIMEOUT_SEC,
  accountDiscriminatorBase58,
  buildCloseTradingInstruction,
  buildCreateMarketInstruction,
  buildFinalizeAndSweepInstruction,
  buildProposeOutcomeInstruction,
  type CreateMarketParamsInput,
  computeBondUnits,
  computeMarketId,
  type DecodedMarket,
  decodeConfigAccount,
  decodeMarketAccount,
  decodePriceRingAccount,
  deriveConfigPda,
  deriveMarketPda,
  derivePriceRingPda,
  deriveUsdcAta,
  maxPositionCapUnits,
  OUTCOME_DOWN,
  OUTCOME_UP,
  OUTCOME_VOID,
  PAUSE_EXPIRY_SEC,
} from "../../../app/src/solana/program.ts";
import type { WorkerConfig } from "../config/env.ts";
import type { FetchFn } from "../lib/llm-client.ts";
import {
  buildTrendMarketParams,
  type CanonicalMarketRules,
  computeCompactEvidenceHash,
  computeSolanaMarketId,
} from "../lib/market-rules.ts";
import { evaluatePriceMarketResolution, readFreshPythBtcPrice } from "../lib/pyth.ts";
import type { SolanaRpcPool } from "../lib/rpc-pool.ts";
import {
  type SourceAttestation,
  type TrendDraftInput,
  validateResolutionEvidence,
  validateTrendDraft,
  type WorkerMarketCategory,
} from "../lib/validator.ts";
import {
  EventResolverBackoffStore,
  fetchMarketMetadataFromApi,
  loadEventMarketMetadataCatalog,
  loadSpecsResolutionOverrides,
  resolveEventMarketEvidence,
} from "./event-evidence.ts";

export interface QueuedTrendDraft {
  id: `0x${string}`;
  draft: TrendDraftInput;
  rules: CanonicalMarketRules;
  marketParams: CreateMarketParamsInput;
  status: "pending_veto" | "approved" | "vetoed";
  vetoReason?: string;
  createdAtIso: string;
}

export interface TrendMetadataCatalogEntry {
  title: string;
  category: WorkerMarketCategory;
  iconKey?: string;
  outcomes: [string, string];
  rules: CanonicalMarketRules;
}

export interface TrendMarketLaunchResult {
  status: "launched" | "already_exists" | "dry_run";
  marketId: `0x${string}`;
  marketPda: string;
  rulesHash: `0x${string}`;
  signature: string | null;
  rules: CanonicalMarketRules;
}

export interface TrendResolutionInput {
  category: WorkerMarketCategory;
  allowedSources: string[];
  attestations: SourceAttestation[];
  minQuorum?: number;
}

export function registerTrendMarketMetadata(
  metadataPath: string,
  rulesHashHex: string,
  entry: TrendMetadataCatalogEntry,
): void {
  mkdirSync(dirname(metadataPath), { recursive: true });
  let existing: Record<string, TrendMetadataCatalogEntry> = {};
  if (existsSync(metadataPath)) {
    try {
      const parsed = JSON.parse(readFileSync(metadataPath, "utf8")) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        existing = parsed as Record<string, TrendMetadataCatalogEntry>;
      }
    } catch {
      existing = {};
    }
  }
  existing[rulesHashHex.toLowerCase()] = entry;
  writeFileSync(metadataPath, `${JSON.stringify(existing, null, 2)}\n`, "utf8");
}

export async function launchTrendMarket(params: {
  rpcPool: SolanaRpcPool;
  config: WorkerConfig;
  authorityKeypair: Keypair | null;
  draft: TrendDraftInput;
  iconKey?: string;
  metadataPath?: string;
  dryRun?: boolean;
}): Promise<TrendMarketLaunchResult> {
  const dryRun = Boolean(params.dryRun);
  const check = validateTrendDraft(params.draft);
  if (!check.ok) {
    throw new Error(`Event market draft failed validation: ${check.errors.join(" | ")}`);
  }
  if (params.draft.outcomes.length !== 2) {
    throw new Error(
      `Binary event markets require exactly 2 outcomes; got ${params.draft.outcomes.length}.`,
    );
  }

  const out0 = params.draft.outcomes[0]?.trim() || "Yes";
  const out1 = params.draft.outcomes[1]?.trim() || "No";
  const rules: CanonicalMarketRules = {
    version: "1.0",
    question: params.draft.question.trim(),
    outcomes: [out0, out1],
    truthSources: params.draft.truthSources,
    resolutionLogic: params.draft.resolutionLogic.trim(),
    tieRule: params.draft.tieRule.trim(),
    voidConditions: params.draft.voidConditions,
  };

  const [prob0, prob1] = params.draft.initialProbBps;
  if (prob0 === undefined || prob1 === undefined) {
    throw new Error("Binary event market requires 2 initialProbBps values summing to 10000.");
  }

  const marketParams = buildTrendMarketParams({
    startTime: params.draft.startTime,
    cutoffTime: params.draft.cutoffTime,
    estimatedEndTime: params.draft.estimatedEndTime,
    disputeWindow: params.draft.disputeWindow,
    sourceTimeout: params.draft.sourceTimeout,
    twapWindow: params.draft.twapWindow,
    seedUnits: params.draft.seedUnits,
    initialProbBps: [prob0, prob1],
    rules,
  });

  const { marketIdHex } = computeMarketId(marketParams);
  const marketPda = deriveMarketPda(params.config.programId, marketIdHex).toBase58();
  const rulesHash = marketParams.rulesHashHex;

  const targetMetaPath = params.metadataPath ?? params.config.marketMetadataPath;
  if (targetMetaPath && (!dryRun || Boolean(params.metadataPath))) {
    registerTrendMarketMetadata(targetMetaPath, rulesHash, {
      title: rules.question,
      category: params.draft.category,
      ...(params.iconKey ? { iconKey: params.iconKey } : {}),
      outcomes: [out0, out1],
      rules,
    });
  }

  const existingInfo = await params.rpcPool.getAccountInfo(marketPda);
  if (existingInfo) {
    return {
      status: "already_exists",
      marketId: marketIdHex,
      marketPda,
      rulesHash,
      signature: null,
      rules,
    };
  }

  // Slot-level idempotency by (TrendBinary, rulesHash, endTime)
  const existingAccounts = await params.rpcPool.getProgramAccounts(params.config.programId, [
    { memcmp: { offset: 0, bytes: accountDiscriminatorBase58("Market") } },
  ]);
  for (const item of existingAccounts) {
    const decoded = decodeMarketAccount(item.pubkey.toBase58(), item.account.data);
    if (
      decoded.kind === "TrendBinary" &&
      decoded.rulesHash.toLowerCase() === rulesHash.toLowerCase() &&
      decoded.endTime === marketParams.endTime
    ) {
      return {
        status: "already_exists",
        marketId: decoded.marketId,
        marketPda: decoded.address,
        rulesHash,
        signature: null,
        rules,
      };
    }
  }

  const authorityPubkey = params.authorityKeypair?.publicKey.toBase58() ?? params.config.programId;
  const { spec } = buildCreateMarketInstruction({
    programId: params.config.programId,
    authority: authorityPubkey,
    input: marketParams,
  });

  if (dryRun) {
    return {
      status: "dry_run",
      marketId: marketIdHex,
      marketPda,
      rulesHash,
      signature: null,
      rules,
    };
  }

  if (!params.authorityKeypair) {
    throw new Error("AUTHORITY_KEYPAIR is required to launch an event market on-chain.");
  }

  const txRes = await params.rpcPool.sendSpecs([spec], [params.authorityKeypair]);
  return {
    status: "launched",
    marketId: marketIdHex,
    marketPda,
    rulesHash,
    signature: txRes.signature,
    rules,
  };
}

/**
 * Phase 0 Operator veto queue for validated AI Curator binary trend market drafts.
 * Every draft MUST pass deterministic validateTrendDraft() before entering the queue.
 */
export class DraftVetoQueue {
  private readonly items = new Map<`0x${string}`, QueuedTrendDraft>();

  enqueue(draft: TrendDraftInput): QueuedTrendDraft {
    const check = validateTrendDraft(draft);
    if (!check.ok) {
      throw new Error(
        `Trend draft rejected by deterministic firewall: ${check.errors.join(" | ")}`,
      );
    }
    if (draft.outcomes.length !== 2) {
      throw new Error(
        `Current Solana agentic_market program only accepts binary (2-outcome) trend drafts; got ${draft.outcomes.length}.`,
      );
    }

    const rules: CanonicalMarketRules = {
      version: "1.0",
      question: draft.question.trim(),
      outcomes: draft.outcomes.map((o) => o.trim()),
      truthSources: draft.truthSources,
      resolutionLogic: draft.resolutionLogic.trim(),
      tieRule: draft.tieRule.trim(),
      voidConditions: draft.voidConditions,
    };

    const [prob0, prob1] = draft.initialProbBps;
    if (prob0 === undefined || prob1 === undefined) {
      throw new Error("Binary trend draft requires exactly 2 initialProbBps entries.");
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
    const entry: QueuedTrendDraft = {
      id,
      draft,
      rules,
      marketParams,
      status: "pending_veto",
      createdAtIso: new Date().toISOString(),
    };
    this.items.set(id, entry);
    return entry;
  }

  approve(id: `0x${string}`): QueuedTrendDraft {
    const item = this.items.get(id);
    if (!item) throw new Error(`Draft ${id} not found.`);
    item.status = "approved";
    return item;
  }

  veto(id: `0x${string}`, reason: string): QueuedTrendDraft {
    const item = this.items.get(id);
    if (!item) throw new Error(`Draft ${id} not found.`);
    item.status = "vetoed";
    item.vetoReason = reason;
    return item;
  }

  list(status?: QueuedTrendDraft["status"]): QueuedTrendDraft[] {
    const all = [...this.items.values()];
    return status ? all.filter((item) => item.status === status) : all;
  }
}

export interface ResolutionProposalResult {
  marketId: `0x${string}`;
  outcome: number;
  evidenceHash: string;
  verifiedDomains: string[];
  signature: string;
}

/**
 * Verifies cross-source (>= 2 official whitelisted domains) evidence deterministically,
 * produces a <= 64-byte SHA-256 evidence digest, and submits `propose_outcome`.
 */
export async function verifyAndSubmitProposal(params: {
  rpcPool: SolanaRpcPool;
  config: WorkerConfig;
  resolverKeypair: Keypair;
  marketParams: CreateMarketParamsInput;
  category: WorkerMarketCategory;
  allowedSources: string[];
  attestations: SourceAttestation[];
  minQuorum?: number;
  dryRun?: boolean;
}): Promise<ResolutionProposalResult> {
  const verdict = validateResolutionEvidence({
    category: params.category,
    allowedSources: params.allowedSources,
    attestations: params.attestations,
    minQuorum: params.minQuorum ?? 2,
  });

  if (!verdict.ok || verdict.agreedOutcome === null) {
    throw new Error(
      `Resolution evidence failed cross-source firewall: ${verdict.errors.join(" | ")}`,
    );
  }
  if (
    verdict.agreedOutcome !== OUTCOME_UP &&
    verdict.agreedOutcome !== OUTCOME_DOWN &&
    verdict.agreedOutcome !== OUTCOME_VOID
  ) {
    throw new Error(`Invalid binary outcome ${verdict.agreedOutcome}; expected 0, 1, or 2 (VOID).`);
  }

  const { marketIdHex } = computeMarketId(params.marketParams);
  const evidenceHash = computeCompactEvidenceHash({
    version: "1.0",
    marketId: marketIdHex,
    outcome: verdict.agreedOutcome,
    verifiedDomains: verdict.verifiedDomains,
    attestations: params.attestations,
  });

  const { spec } = buildProposeOutcomeInstruction({
    programId: params.config.programId,
    proposer: params.resolverKeypair.publicKey.toBase58(),
    marketIdHex,
    usdcMint: params.config.usdcMint,
    includePriceRing: false,
    outcome: verdict.agreedOutcome as 0 | 1 | 2,
    evidenceHash,
  });

  if (params.dryRun) {
    return {
      marketId: marketIdHex,
      outcome: verdict.agreedOutcome,
      evidenceHash,
      verifiedDomains: verdict.verifiedDomains,
      signature: "DRY_RUN",
    };
  }

  const txRes = await params.rpcPool.sendSpecs([spec], [params.resolverKeypair]);
  return {
    marketId: marketIdHex,
    outcome: verdict.agreedOutcome,
    evidenceHash,
    verifiedDomains: verdict.verifiedDomains,
    signature: txRes.signature,
  };
}

export interface ResolverTickResult {
  dryRun: boolean;
  proposedMarketIds: `0x${string}`[];
  finalizedMarketIds: `0x${string}`[];
  skipped: Array<{ marketId: `0x${string}`; reason: string }>;
  signatures: string[];
}

export async function tryProposeEndedPriceMarket(params: {
  market: DecodedMarket;
  rpcPool: SolanaRpcPool;
  config: WorkerConfig;
  proposerPubkey: string;
  proposerKeypair: Keypair | null;
  maxAgeSec: number;
  feedMaxStalenessSec: number;
  nowSec: number;
  dryRun: boolean;
  requireFundedUsdcAta?: boolean;
}): Promise<
  | { status: "proposed"; signature: string | null; outcome: 0 | 1 | 2; isVoidFallback: boolean }
  | { status: "skipped"; reason: string }
> {
  const { market: m } = params;
  const ringPda = derivePriceRingPda(params.config.programId, m.address).toBase58();
  const ringInfo = await params.rpcPool.getAccountInfo(ringPda);
  const ring = ringInfo ? decodePriceRingAccount(ringPda, ringInfo.data) : null;

  const decision = evaluatePriceMarketResolution({
    market: m,
    ring,
    nowSec: params.nowSec,
    maxAgeSec: params.maxAgeSec,
    feedMaxStalenessSec: params.feedMaxStalenessSec,
  });

  if (decision.action === "wait") {
    return { status: "skipped", reason: decision.reason };
  }

  const bondUnits = computeBondUnits(m.volumeUnits);
  if (!params.dryRun && params.requireFundedUsdcAta) {
    const proposerAta = deriveUsdcAta(params.proposerPubkey, params.config.usdcMint).toBase58();
    const ataInfo = await params.rpcPool.getAccountInfo(proposerAta);
    if (!ataInfo || ataInfo.data.length < AccountLayout.span) {
      return { status: "skipped", reason: "Proposer USDC ATA missing for bond" };
    }
    const decodedAta = AccountLayout.decode(ataInfo.data.subarray(0, AccountLayout.span));
    if (decodedAta.amount < bondUnits) {
      return {
        status: "skipped",
        reason: `Proposer USDC balance (${decodedAta.amount}) below bond (${bondUnits})`,
      };
    }
  }

  const { spec } = buildProposeOutcomeInstruction({
    programId: params.config.programId,
    proposer: params.proposerPubkey,
    marketIdHex: m.marketId,
    usdcMint: params.config.usdcMint,
    includePriceRing: decision.includePriceRing,
    outcome: decision.outcome,
    evidenceHash: decision.evidenceHash,
  });

  if (params.dryRun) {
    console.log(
      JSON.stringify({
        type: "RESOLVER_DRY_RUN_PROPOSE",
        marketId: m.marketId,
        marketPda: m.address,
        outcome: decision.outcome,
        isVoidFallback: decision.isVoidFallback,
        endPrice: decision.endPrice.toString(),
        bondUnits: bondUnits.toString(),
        evidenceHash: decision.evidenceHash,
      }),
    );
    return {
      status: "proposed",
      signature: null,
      outcome: decision.outcome,
      isVoidFallback: decision.isVoidFallback,
    };
  }

  if (!params.proposerKeypair) {
    throw new Error("Signer keypair is required to submit propose_outcome.");
  }

  try {
    const txRes = await params.rpcPool.sendSpecs([spec], [params.proposerKeypair]);
    return {
      status: "proposed",
      signature: txRes.signature,
      outcome: decision.outcome,
      isVoidFallback: decision.isVoidFallback,
    };
  } catch (err) {
    return {
      status: "skipped",
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function tryFinalizeMarket(params: {
  market: DecodedMarket;
  rpcPool: SolanaRpcPool;
  config: WorkerConfig;
  callerPubkey: string;
  callerKeypair: Keypair | null;
  nowSec: number;
  dryRun: boolean;
}): Promise<
  | { status: "not_ready" }
  | { status: "finalized"; signature: string | null }
  | { status: "skipped"; reason: string }
> {
  const { market: m, nowSec } = params;
  const readyProposed = m.state === "Proposed" && nowSec > m.disputeDeadline;
  const readyDisputed =
    m.state === "Disputed" && (m.arbitrated || nowSec >= m.disputeTime + ARBITER_TIMEOUT_SEC);
  const readyPaused = m.state === "Paused" && nowSec >= m.pauseTime + PAUSE_EXPIRY_SEC;

  if (!readyProposed && !readyDisputed && !readyPaused) {
    return { status: "not_ready" };
  }

  const zeroPubkey = "11111111111111111111111111111111";
  const proposerUsdc =
    m.proposer && m.proposer !== zeroPubkey && m.state !== "Paused"
      ? deriveUsdcAta(m.proposer, params.config.usdcMint).toBase58()
      : null;
  const disputerUsdc =
    readyDisputed && !m.arbitrated && m.disputer && m.disputer !== zeroPubkey
      ? deriveUsdcAta(m.disputer, params.config.usdcMint).toBase58()
      : null;

  const { spec } = buildFinalizeAndSweepInstruction({
    programId: params.config.programId,
    caller: params.callerPubkey,
    marketIdHex: m.marketId,
    usdcMint: params.config.usdcMint,
    proposerUsdc,
    disputerUsdc,
  });

  if (params.dryRun) {
    console.log(
      JSON.stringify({
        type: "RESOLVER_DRY_RUN_FINALIZE",
        marketId: m.marketId,
        marketPda: m.address,
        state: m.state,
      }),
    );
    return { status: "finalized", signature: null };
  }

  if (!params.callerKeypair) {
    throw new Error("Signer keypair is required to submit finalize_and_sweep.");
  }

  try {
    const txRes = await params.rpcPool.sendSpecs([spec], [params.callerKeypair]);
    return { status: "finalized", signature: txRes.signature };
  } catch (err) {
    return {
      status: "skipped",
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Solana Resolver tick:
 * 1. For ended Price1h/Price4h markets, reads per-market `PriceRing` bracketing pair around `end_time`,
 *    computes bond = clamp(max(10, 1% * vol), 10, 250) USDC, and calls `propose_outcome` (falling back
 *    automatically to `OUTCOME_VOID` if checkpoints around `end_time` are permanently unbracketable).
 * 2. Calls permissionless `finalize_and_sweep` once `dispute_deadline` / arbitrated / 7d dead-man /
 *    72h pause expiry closes.
 */
export async function runResolverTick(params: {
  rpcPool: SolanaRpcPool;
  config: WorkerConfig;
  resolverKeypair: Keypair | null;
  trendResolutions?: Record<string, TrendResolutionInput>;
  metadataPath?: string | null;
  specsPath?: string | null;
  backoffStatePath?: string | null;
  backoffSec?: number;
  maxLlmCallsPerTick?: number;
  fetchImpl?: FetchFn;
  llmFetchImpl?: FetchFn;
  dryRun?: boolean;
  nowSec?: number;
}): Promise<ResolverTickResult> {
  const dryRun = Boolean(params.dryRun);
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const proposedMarketIds: `0x${string}`[] = [];
  const finalizedMarketIds: `0x${string}`[] = [];
  const skipped: Array<{ marketId: `0x${string}`; reason: string }> = [];
  const signatures: string[] = [];

  const targetMetaPath = params.metadataPath ?? params.config.marketMetadataPath;
  const targetSpecsPath = params.specsPath ?? params.config.curatorSpecsPath;
  const metadataCatalog = loadEventMarketMetadataCatalog({
    metadataPath: targetMetaPath,
    specsPath: targetSpecsPath,
  });
  const manualOverrides: Record<string, TrendResolutionInput> = {
    ...loadSpecsResolutionOverrides(targetSpecsPath),
    ...(params.trendResolutions ?? {}),
  };
  const backoffSec = params.backoffSec ?? params.config.eventResolverBackoffSec;
  const maxLlmCallsPerTick =
    params.maxLlmCallsPerTick ?? params.config.eventResolverMaxLlmCallsPerTick;
  let remainingLlmCalls = maxLlmCallsPerTick;
  const backoffStore = new EventResolverBackoffStore(
    dryRun ? "" : (params.backoffStatePath ?? params.config.eventResolverStatePath),
  );

  const configPda = deriveConfigPda(params.config.programId).toBase58();
  const configInfo = await params.rpcPool.getAccountInfo(configPda);
  const decodedConfig = configInfo ? decodeConfigAccount(configPda, configInfo.data) : null;
  const maxAgeSec = (decodedConfig?.priceHeartbeatSecs ?? 120) * 2;
  const feedMaxStalenessSec = Math.max(
    params.config.feedMaxStalenessSec,
    decodedConfig?.feedMaxStalenessSec ?? 0,
  );
  const resolverPubkey = params.resolverKeypair?.publicKey.toBase58() ?? params.config.programId;

  let marketAccounts: ReadonlyArray<{ pubkey: { toBase58(): string }; account: { data: Buffer } }> =
    [];
  try {
    marketAccounts = await params.rpcPool.getProgramAccounts(params.config.programId, [
      { memcmp: { offset: 0, bytes: accountDiscriminatorBase58("Market") } },
    ]);
  } catch (err) {
    if (!dryRun) throw err;
  }

  for (const item of marketAccounts) {
    const m = decodeMarketAccount(item.pubkey.toBase58(), item.account.data);
    if (m.swept) continue;

    // Step 1: Propose ended Price markets (normal Pyth bracketing OR automatic VOID fallback)
    if (
      (m.state === "Active" || m.state === "Closed") &&
      (m.kind === "Price1h" || m.kind === "Price4h") &&
      nowSec >= m.endTime
    ) {
      const res = await tryProposeEndedPriceMarket({
        market: m,
        rpcPool: params.rpcPool,
        config: params.config,
        proposerPubkey: resolverPubkey,
        proposerKeypair: params.resolverKeypair,
        maxAgeSec,
        feedMaxStalenessSec,
        nowSec,
        dryRun,
      });
      if (res.status === "proposed") {
        proposedMarketIds.push(m.marketId);
        if (res.signature) signatures.push(res.signature);
      } else {
        skipped.push({ marketId: m.marketId, reason: res.reason });
      }
      continue;
    }

    // Step 1B: Close & propose ended TrendBinary event markets (verified quorum OR sourceTimeout VOID fallback)
    if ((m.state === "Active" || m.state === "Closed") && m.kind === "TrendBinary") {
      if (m.state === "Active" && nowSec >= m.cutoffTime) {
        const closeIx = buildCloseTradingInstruction({
          programId: params.config.programId,
          caller: resolverPubkey,
          marketPda: m.address,
        });
        if (!dryRun && params.resolverKeypair) {
          try {
            const closeTx = await params.rpcPool.sendSpecs(
              [closeIx.spec],
              [params.resolverKeypair],
            );
            signatures.push(closeTx.signature);
          } catch {
            // Ignore race if closed concurrently
          }
        }
      }

      if (nowSec >= m.endTime) {
        const hasManualOverride = Boolean(
          manualOverrides[m.marketId.toLowerCase()] ?? manualOverrides[m.rulesHash.toLowerCase()],
        );

        if (!hasManualOverride) {
          const backoff = backoffStore.getBackoff(m.marketId, nowSec, backoffSec);
          if (backoff.active) {
            if (nowSec >= m.endTime + m.sourceTimeout) {
              const evidenceHash = `void:source-timeout:${m.endTime}`;
              const { spec } = buildProposeOutcomeInstruction({
                programId: params.config.programId,
                proposer: resolverPubkey,
                marketIdHex: m.marketId,
                usdcMint: params.config.usdcMint,
                includePriceRing: false,
                outcome: OUTCOME_VOID,
                evidenceHash,
              });
              if (dryRun) {
                proposedMarketIds.push(m.marketId);
              } else if (params.resolverKeypair) {
                try {
                  const txRes = await params.rpcPool.sendSpecs([spec], [params.resolverKeypair]);
                  proposedMarketIds.push(m.marketId);
                  signatures.push(txRes.signature);
                  backoffStore.clear(m.marketId);
                } catch (err) {
                  skipped.push({
                    marketId: m.marketId,
                    reason: err instanceof Error ? err.message : String(err),
                  });
                }
              }
              continue;
            }
            skipped.push({
              marketId: m.marketId,
              reason: `Event market in backoff (${backoff.retryAfterSec}s remaining; last failure: ${backoff.reason})`,
            });
            continue;
          }

          if (params.config.llmTiers.length > 0 && remainingLlmCalls < 2) {
            if (nowSec >= m.endTime + m.sourceTimeout) {
              const evidenceHash = `void:source-timeout:${m.endTime}`;
              const { spec } = buildProposeOutcomeInstruction({
                programId: params.config.programId,
                proposer: resolverPubkey,
                marketIdHex: m.marketId,
                usdcMint: params.config.usdcMint,
                includePriceRing: false,
                outcome: OUTCOME_VOID,
                evidenceHash,
              });
              if (dryRun) {
                proposedMarketIds.push(m.marketId);
              } else if (params.resolverKeypair) {
                try {
                  const txRes = await params.rpcPool.sendSpecs([spec], [params.resolverKeypair]);
                  proposedMarketIds.push(m.marketId);
                  signatures.push(txRes.signature);
                } catch (err) {
                  skipped.push({
                    marketId: m.marketId,
                    reason: err instanceof Error ? err.message : String(err),
                  });
                }
              }
              continue;
            }
            skipped.push({
              marketId: m.marketId,
              reason: `Per-tick LLM call cap reached (${maxLlmCallsPerTick}); deferring to next tick.`,
            });
            continue;
          }
        }

        let metadata = metadataCatalog.get(m.rulesHash.toLowerCase()) ?? null;
        if (!metadata && params.config.apiBaseUrl) {
          metadata = await fetchMarketMetadataFromApi(
            params.config.apiBaseUrl,
            m.marketId,
            params.fetchImpl,
          );
        }

        const evidenceRes = await resolveEventMarketEvidence({
          marketId: m.marketId,
          rulesHash: m.rulesHash,
          endTime: m.endTime,
          nowSec,
          metadata,
          manualOverrides,
          llmTiers: params.config.llmTiers,
          llmTimeoutMs: params.config.llmTimeoutMs,
          sourceFetchTimeoutMs: params.config.sourceFetchTimeoutMs,
          maxLlmCalls: hasManualOverride ? undefined : remainingLlmCalls,
          sourceFetchImpl: params.fetchImpl,
          llmFetchImpl: params.llmFetchImpl,
        });
        if (!hasManualOverride) {
          remainingLlmCalls = Math.max(0, remainingLlmCalls - evidenceRes.llmCallsMade);
        }

        if (evidenceRes.status === "resolved") {
          backoffStore.clear(m.marketId);
          const { spec } = buildProposeOutcomeInstruction({
            programId: params.config.programId,
            proposer: resolverPubkey,
            marketIdHex: m.marketId,
            usdcMint: params.config.usdcMint,
            includePriceRing: false,
            outcome: evidenceRes.outcome,
            evidenceHash: evidenceRes.evidenceHash,
          });
          if (dryRun) {
            proposedMarketIds.push(m.marketId);
            console.log(
              JSON.stringify({
                type: "RESOLVER_DRY_RUN_EVENT_PROPOSE",
                marketId: m.marketId,
                marketPda: m.address,
                source: evidenceRes.source,
                outcome: evidenceRes.outcome,
                evidenceHash: evidenceRes.evidenceHash,
                verifiedDomains: evidenceRes.verifiedDomains,
                llmTiersUsed: evidenceRes.llmTiersUsed,
              }),
            );
          } else if (params.resolverKeypair) {
            try {
              const txRes = await params.rpcPool.sendSpecs([spec], [params.resolverKeypair]);
              proposedMarketIds.push(m.marketId);
              signatures.push(txRes.signature);
              console.log(
                JSON.stringify({
                  type: "RESOLVER_EVENT_PROPOSED",
                  marketId: m.marketId,
                  marketPda: m.address,
                  source: evidenceRes.source,
                  outcome: evidenceRes.outcome,
                  evidenceHash: evidenceRes.evidenceHash,
                  verifiedDomains: evidenceRes.verifiedDomains,
                  llmTiersUsed: evidenceRes.llmTiersUsed,
                  signature: txRes.signature,
                }),
              );
            } catch (err) {
              skipped.push({
                marketId: m.marketId,
                reason: err instanceof Error ? err.message : String(err),
              });
            }
          }
          continue;
        }

        if (evidenceRes.status === "inconclusive") {
          backoffStore.recordFailure(m.marketId, nowSec, evidenceRes.reason);
        }

        // Automatic sourceTimeout VOID fallback so ended TrendBinary markets never stay stuck in Closed forever
        if (nowSec >= m.endTime + m.sourceTimeout) {
          const evidenceHash = `void:source-timeout:${m.endTime}`;
          const { spec } = buildProposeOutcomeInstruction({
            programId: params.config.programId,
            proposer: resolverPubkey,
            marketIdHex: m.marketId,
            usdcMint: params.config.usdcMint,
            includePriceRing: false,
            outcome: OUTCOME_VOID,
            evidenceHash,
          });
          if (dryRun) {
            proposedMarketIds.push(m.marketId);
          } else if (params.resolverKeypair) {
            try {
              const txRes = await params.rpcPool.sendSpecs([spec], [params.resolverKeypair]);
              proposedMarketIds.push(m.marketId);
              signatures.push(txRes.signature);
              backoffStore.clear(m.marketId);
            } catch (err) {
              skipped.push({
                marketId: m.marketId,
                reason: err instanceof Error ? err.message : String(err),
              });
            }
          }
          continue;
        }

        skipped.push({ marketId: m.marketId, reason: evidenceRes.reason });
        continue;
      }
    }

    // Step 2: Permissionless finalize_and_sweep when terminal condition reached
    const finRes = await tryFinalizeMarket({
      market: m,
      rpcPool: params.rpcPool,
      config: params.config,
      callerPubkey: resolverPubkey,
      callerKeypair: params.resolverKeypair,
      nowSec,
      dryRun,
    });
    if (finRes.status === "finalized") {
      finalizedMarketIds.push(m.marketId);
      if (finRes.signature) signatures.push(finRes.signature);
    } else if (finRes.status === "skipped") {
      skipped.push({ marketId: m.marketId, reason: finRes.reason });
    }
  }

  // In dry-run mode before any markets are live on devnet, log deterministic proposal simulation
  if (dryRun && marketAccounts.length === 0) {
    const pyth = await readFreshPythBtcPrice({
      rpcPool: params.rpcPool,
      feedAccount: params.config.pythBtcUsdFeed,
      nowSec,
      maxStalenessSec: params.config.feedMaxStalenessSec,
      maxConfBps: params.config.maxConfBps,
    });
    const hourFloor = Math.floor(nowSec / 3600) * 3600;
    const prevEnd = hourFloor;
    const sampleRulesHash = `0x${"aa".repeat(32)}` as const;
    const { marketIdHex } = computeMarketId({
      kind: "Price1h",
      startTime: prevEnd - 3600,
      cutoffTime: prevEnd - 300,
      endTime: prevEnd,
      disputeWindow: 0,
      sourceTimeout: 86_400,
      twapWindow: 1800,
      seedUnits: 30_000_000n,
      initialProbUpBps: 5000,
      rulesHashHex: sampleRulesHash,
    });
    const sampleMarketPda = deriveMarketPda(params.config.programId, marketIdHex).toBase58();
    const bondUnits = computeBondUnits(125_000_000n);
    const evidenceHash = `pyth:${pyth.parsed.publishTime}:${pyth.parsed.price.toString()}`;
    buildProposeOutcomeInstruction({
      programId: params.config.programId,
      proposer: resolverPubkey,
      marketIdHex,
      usdcMint: params.config.usdcMint,
      includePriceRing: true,
      outcome: OUTCOME_UP,
      evidenceHash,
    });
    proposedMarketIds.push(marketIdHex);
    console.log(
      JSON.stringify({
        type: "RESOLVER_DRY_RUN_PROPOSE",
        previewOnly: true,
        marketId: marketIdHex,
        marketPda: sampleMarketPda,
        outcome: OUTCOME_UP,
        pythPriceUsd: pyth.usdPrice,
        bondUnits: bondUnits.toString(),
        evidenceHash,
      }),
    );
  }

  return {
    dryRun,
    proposedMarketIds,
    finalizedMarketIds,
    skipped,
    signatures,
  };
}

export interface CuratorSpecFileMarket {
  question: string;
  category: WorkerMarketCategory;
  iconKey?: string;
  outcomes?: [string, string];
  startTime: number;
  cutoffTime: number;
  estimatedEndTime: number;
  eventStartTime?: number;
  disputeWindow?: number;
  sourceTimeout?: number;
  twapWindow?: number;
  seedUsdc?: number;
  seedUnits?: string;
  initialProbYesBps?: number;
  truthSources: string[];
  resolutionLogic: string;
  tieRule?: string;
  voidConditions?: string[];
}

export interface CuratorSpecFilePayload {
  markets?: CuratorSpecFileMarket[];
  resolutions?: Record<string, TrendResolutionInput>;
}

export interface CuratorTickResult extends ResolverTickResult {
  launchedEventMarketIds: `0x${string}`[];
  existingEventMarketIds: `0x${string}`[];
}

export function normalizeCuratorSpecToDraft(spec: CuratorSpecFileMarket): TrendDraftInput {
  const seedUnits = spec.seedUnits
    ? BigInt(spec.seedUnits)
    : BigInt(Math.round((spec.seedUsdc ?? 30) * 1_000_000));
  const probYes = spec.initialProbYesBps ?? 5000;
  return {
    question: spec.question,
    category: spec.category,
    outcomes: spec.outcomes ?? ["Yes", "No"],
    startTime: spec.startTime,
    cutoffTime: spec.cutoffTime,
    estimatedEndTime: spec.estimatedEndTime,
    ...(spec.eventStartTime !== undefined ? { eventStartTime: spec.eventStartTime } : {}),
    disputeWindow: spec.disputeWindow ?? 86_400,
    sourceTimeout: spec.sourceTimeout ?? 259_200,
    twapWindow: spec.twapWindow ?? 3_600,
    seedUnits,
    maxPositionUnits: maxPositionCapUnits(seedUnits),
    initialProbBps: [probYes, 10_000 - probYes],
    truthSources: spec.truthSources,
    resolutionLogic: spec.resolutionLogic,
    tieRule: spec.tieRule ?? "Resolves strictly per official primary data source rules.",
    voidConditions: spec.voidConditions ?? [
      "Event canceled or postponed beyond sourceTimeout window",
      "Official truth sources unavailable past timeout",
    ],
  };
}

/**
 * Legacy helper retained only for explicit operator-approved queue launches.
 * Under P3, automated workers NEVER auto-launch spec files; operator approval
 * via `scripts/curator-queue.ts` (or `scripts/create-event-market.ts`) is mandatory.
 */
export async function runCuratorTick(params: {
  rpcPool: SolanaRpcPool;
  config: WorkerConfig;
  authorityKeypair: Keypair | null;
  resolverKeypair: Keypair | null;
  queue?: DraftVetoQueue;
  specsPath?: string | null;
  metadataPath?: string;
  dryRun?: boolean;
  nowSec?: number;
}): Promise<CuratorTickResult> {
  const dryRun = Boolean(params.dryRun);
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const launchedEventMarketIds: `0x${string}`[] = [];
  const existingEventMarketIds: `0x${string}`[] = [];
  const extraSignatures: string[] = [];
  const extraSkipped: Array<{ marketId: `0x${string}`; reason: string }> = [];

  const targetSpecsPath = params.specsPath ?? params.config.curatorSpecsPath;
  let specPayload: CuratorSpecFilePayload = {};
  if (targetSpecsPath && existsSync(targetSpecsPath)) {
    specPayload = JSON.parse(readFileSync(targetSpecsPath, "utf8")) as CuratorSpecFilePayload;
  }

  // Only explicitly operator-approved queue entries may be launched here — NEVER raw spec markets.
  const approvedQueueDrafts = params.queue?.list("approved") ?? [];
  for (const item of approvedQueueDrafts) {
    if (nowSec >= item.draft.cutoffTime) {
      continue;
    }
    try {
      const res = await launchTrendMarket({
        rpcPool: params.rpcPool,
        config: params.config,
        authorityKeypair: params.authorityKeypair,
        draft: item.draft,
        metadataPath: params.metadataPath ?? params.config.marketMetadataPath,
        dryRun,
      });
      if (res.status === "launched" || res.status === "dry_run") {
        launchedEventMarketIds.push(res.marketId);
        if (res.signature) extraSignatures.push(res.signature);
      } else {
        existingEventMarketIds.push(res.marketId);
      }
    } catch (err) {
      const fallbackId = `0x${"00".repeat(32)}` as const;
      extraSkipped.push({
        marketId: fallbackId,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const resolverRes = await runResolverTick({
    rpcPool: params.rpcPool,
    config: params.config,
    resolverKeypair: params.resolverKeypair ?? params.authorityKeypair,
    trendResolutions: specPayload.resolutions,
    dryRun,
    nowSec,
  });

  return {
    dryRun,
    launchedEventMarketIds,
    existingEventMarketIds,
    proposedMarketIds: resolverRes.proposedMarketIds,
    finalizedMarketIds: resolverRes.finalizedMarketIds,
    skipped: [...extraSkipped, ...resolverRes.skipped],
    signatures: [...extraSignatures, ...resolverRes.signatures],
  };
}
