import {
  type Address,
  type Hex,
  keccak256,
  type PublicClient,
  stringToBytes,
  type WalletClient,
} from "viem";
import { BinaryEngineAbi } from "../../../app/src/abi/BinaryEngine.ts";
import {
  buildTrendMarketKey,
  type CanonicalMarketRules,
  canonicalizeJson,
  computeMarketId,
  type MarketKeyTuple,
} from "../lib/market-rules.ts";
import {
  type SourceAttestation,
  type TrendDraftInput,
  validateResolutionEvidence,
  validateTrendDraft,
  type WorkerMarketCategory,
} from "../lib/validator.ts";

export interface QueuedTrendDraft {
  id: Hex;
  draft: TrendDraftInput;
  rules: CanonicalMarketRules;
  marketKey: MarketKeyTuple;
  status: "pending_veto" | "approved" | "vetoed";
  vetoReason?: string;
  createdAtIso: string;
}

/**
 * Phase 0 Operator veto queue for validated AI Curator trend market drafts.
 * Every draft MUST pass deterministic validateTrendDraft() before entering the queue.
 */
export class DraftVetoQueue {
  private readonly items = new Map<Hex, QueuedTrendDraft>();

  enqueue(draft: TrendDraftInput): QueuedTrendDraft {
    const check = validateTrendDraft(draft);
    if (!check.ok) {
      throw new Error(
        `Trend draft rejected by deterministic firewall: ${check.errors.join(" | ")}`,
      );
    }
    if (draft.outcomes.length !== 2) {
      throw new Error(
        `V1 BinaryEngine only accepts binary (2-outcome) trend drafts; multi-outcome (${draft.outcomes.length}) is scheduled for V1.1.`,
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

    const marketKey = buildTrendMarketKey({
      startTime: draft.startTime,
      cutoffTime: draft.cutoffTime,
      estimatedEndTime: draft.estimatedEndTime,
      disputeWindow: draft.disputeWindow,
      sourceTimeout: draft.sourceTimeout,
      twapWindow: draft.twapWindow,
      seedUnits: draft.seedUnits,
      maxPositionUnits: draft.maxPositionUnits,
      initialProbBps: [prob0, prob1],
      rules,
    });

    const id = computeMarketId(marketKey);
    const entry: QueuedTrendDraft = {
      id,
      draft,
      rules,
      marketKey,
      status: "pending_veto",
      createdAtIso: new Date().toISOString(),
    };
    this.items.set(id, entry);
    return entry;
  }

  approve(id: Hex): QueuedTrendDraft {
    const item = this.items.get(id);
    if (!item) throw new Error(`Draft ${id} not found.`);
    item.status = "approved";
    return item;
  }

  veto(id: Hex, reason: string): QueuedTrendDraft {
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
  marketId: Hex;
  outcome: number;
  evidenceHash: Hex;
  verifiedDomains: string[];
  txHash: Hex;
}

/**
 * Verifies cross-source (>= 2 official whitelisted domains) evidence deterministically,
 * hashes the canonical evidence bundle, pre-simulates BinaryEngine.propose(), and submits.
 */
export async function verifyAndSubmitProposal(params: {
  publicClient: PublicClient;
  walletClient: WalletClient;
  binaryEngineAddress: Address;
  marketKey: MarketKeyTuple;
  category: WorkerMarketCategory;
  allowedSources: string[];
  attestations: SourceAttestation[];
  minQuorum?: number;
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

  const evidenceBundle = {
    version: "1.0",
    marketId: computeMarketId(params.marketKey),
    outcome: verdict.agreedOutcome,
    verifiedDomains: verdict.verifiedDomains,
    attestations: params.attestations,
  };
  const evidenceHash = keccak256(stringToBytes(canonicalizeJson(evidenceBundle)));

  const account = params.walletClient.account;
  if (!account) throw new Error("Resolver walletClient requires a configured account.");

  await params.publicClient.simulateContract({
    address: params.binaryEngineAddress,
    abi: BinaryEngineAbi,
    functionName: "propose",
    args: [params.marketKey, verdict.agreedOutcome, evidenceHash],
    account,
  });

  const txHash = await params.walletClient.writeContract({
    address: params.binaryEngineAddress,
    abi: BinaryEngineAbi,
    functionName: "propose",
    args: [params.marketKey, verdict.agreedOutcome, evidenceHash],
    account,
    chain: params.walletClient.chain,
  });

  return {
    marketId: evidenceBundle.marketId,
    outcome: verdict.agreedOutcome,
    evidenceHash,
    verifiedDomains: verdict.verifiedDomains,
    txHash,
  };
}
