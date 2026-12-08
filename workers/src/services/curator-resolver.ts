import { AccountLayout } from "@solana/spl-token";
import type { Keypair } from "@solana/web3.js";
import {
  ARBITER_TIMEOUT_SEC,
  accountDiscriminatorBase58,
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
  OUTCOME_DOWN,
  OUTCOME_UP,
  OUTCOME_VOID,
  PAUSE_EXPIRY_SEC,
} from "../../../app/src/solana/program.ts";
import type { WorkerConfig } from "../config/env.ts";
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

export interface QueuedTrendDraft {
  id: `0x${string}`;
  draft: TrendDraftInput;
  rules: CanonicalMarketRules;
  marketParams: CreateMarketParamsInput;
  status: "pending_veto" | "approved" | "vetoed";
  vetoReason?: string;
  createdAtIso: string;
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
  dryRun?: boolean;
  nowSec?: number;
}): Promise<ResolverTickResult> {
  const dryRun = Boolean(params.dryRun);
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const proposedMarketIds: `0x${string}`[] = [];
  const finalizedMarketIds: `0x${string}`[] = [];
  const skipped: Array<{ marketId: `0x${string}`; reason: string }> = [];
  const signatures: string[] = [];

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
