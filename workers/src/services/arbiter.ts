import type { AccountInfo, Keypair } from "@solana/web3.js";
import {
  ARBITER_TIMEOUT_SEC,
  accountDiscriminatorBase58,
  buildArbitrateInstruction,
  buildFinalizeAndSweepInstruction,
  type DecodedMarket,
  type DecodedPriceRing,
  decodeConfigAccount,
  decodeMarketAccount,
  decodePriceRingAccount,
  deriveConfigPda,
  derivePriceRingPda,
  OUTCOME_DOWN,
  OUTCOME_UP,
  OUTCOME_VOID,
} from "../../../app/src/solana/program.ts";
import type { WorkerConfig } from "../config/env.ts";
import { evaluatePriceMarketResolution } from "../lib/pyth.ts";
import { fetchAccountsBatchWithFallback, type SolanaRpcPool } from "../lib/rpc-pool.ts";
import { tryFinalizeMarket } from "./curator-resolver.ts";

const ZERO_PUBKEY = "11111111111111111111111111111111";

export interface ArbitrationBondSplit {
  proposerPayoutUnits: bigint;
  disputerPayoutUnits: bigint;
  vaultCutUnits: bigint;
}

export type ArbiterPriceDecision =
  | {
      action: "arbitrate";
      rulingOutcome: 0 | 1 | 2;
      proposalUpheld: boolean;
      refundBothBonds: boolean;
      endPrice: bigint;
      evidenceHash: string;
      isVoidFallback: boolean;
      reason?: string;
    }
  | {
      action: "wait";
      reason: string;
    };

export interface ArbiterActionRecord {
  marketId: `0x${string}`;
  marketPda: string;
  rulingOutcome: 0 | 1 | 2;
  proposedOutcome: number;
  proposalUpheld: boolean;
  refundBothBonds: boolean;
  endPrice: string;
  evidenceHash: string;
  isVoidFallback: boolean;
  proposerPayoutUnits: string;
  disputerPayoutUnits: string;
  vaultCutUnits: string;
  finalized: boolean;
  signature: string | null;
}

export interface ManualArbitrationRequired {
  marketId: `0x${string}`;
  marketPda: string;
  kind: DecodedMarket["kind"];
  proposedOutcome: number;
  proposer: string;
  disputer: string;
  counterEvidenceHash: string;
  arbiterDeadline: number;
}

export interface ArbiterTickResult {
  dryRun: boolean;
  arbitratedMarketIds: `0x${string}`[];
  finalizedMarketIds: `0x${string}`[];
  arbitrated: ArbiterActionRecord[];
  manualRequired: ManualArbitrationRequired[];
  skipped: Array<{ marketId: `0x${string}`; reason: string }>;
  signatures: string[];
}

/**
 * Exact BigInt port of bond settlement arithmetic in `arbitrate.rs`:
 * loser bond is split 50% to winner (floor div) and 50% to Vault (`vaultCut = loserBond - half`),
 * unless `refundBothBonds` is true.
 */
export function computeArbitrationBondSplit(
  proposalBondUnits: bigint,
  disputeBondUnits: bigint,
  proposalUpheld: boolean,
  refundBothBonds: boolean,
): ArbitrationBondSplit {
  if (refundBothBonds) {
    return {
      proposerPayoutUnits: proposalBondUnits,
      disputerPayoutUnits: disputeBondUnits,
      vaultCutUnits: 0n,
    };
  }
  const loserBond = proposalUpheld ? disputeBondUnits : proposalBondUnits;
  const winnerBase = proposalUpheld ? proposalBondUnits : disputeBondUnits;
  const half = loserBond / 2n;
  const vaultCutUnits = loserBond - half;
  const winnerTotal = winnerBase + half;
  return proposalUpheld
    ? { proposerPayoutUnits: winnerTotal, disputerPayoutUnits: 0n, vaultCutUnits }
    : { proposerPayoutUnits: 0n, disputerPayoutUnits: winnerTotal, vaultCutUnits };
}

/**
 * Re-derives the objective outcome for a disputed `Price1h` / `Price4h` market
 * solely from its on-chain `PriceRing` checkpoints and `startPrice`.
 */
export function evaluateDisputedPriceMarket(params: {
  market: Pick<
    DecodedMarket,
    "endTime" | "startPrice" | "startPriceExpo" | "sourceTimeout" | "proposedOutcome"
  >;
  ring: DecodedPriceRing | null;
  nowSec: number;
  maxAgeSec: number;
  feedMaxStalenessSec: number;
}): ArbiterPriceDecision {
  const decision = evaluatePriceMarketResolution({
    market: params.market,
    ring: params.ring,
    nowSec: params.nowSec,
    maxAgeSec: params.maxAgeSec,
    feedMaxStalenessSec: params.feedMaxStalenessSec,
  });

  if (decision.action === "wait") {
    return { action: "wait", reason: decision.reason };
  }

  return {
    action: "arbitrate",
    rulingOutcome: decision.outcome,
    proposalUpheld: decision.outcome === params.market.proposedOutcome,
    refundBothBonds: false,
    endPrice: decision.endPrice,
    evidenceHash: decision.evidenceHash,
    isVoidFallback: decision.isVoidFallback,
    ...(decision.reason ? { reason: decision.reason } : {}),
  };
}

export function outcomeLabel(outcome: number): string {
  if (outcome === OUTCOME_UP) return "UP/YES";
  if (outcome === OUTCOME_DOWN) return "DOWN/NO";
  if (outcome === OUTCOME_VOID) return "VOID";
  return `UNKNOWN(${outcome})`;
}

export async function tryArbitrateDisputedPriceMarket(params: {
  market: DecodedMarket;
  rpcPool: SolanaRpcPool;
  config: WorkerConfig;
  arbiterKeypair: Keypair | null;
  maxAgeSec: number;
  feedMaxStalenessSec: number;
  nowSec: number;
  dryRun: boolean;
  prefetchedRingInfo?: AccountInfo<Buffer> | null;
}): Promise<
  { status: "arbitrated"; record: ArbiterActionRecord } | { status: "skipped"; reason: string }
> {
  const { market: m } = params;
  if (m.state !== "Disputed") {
    return { status: "skipped", reason: `Market state is ${m.state}, expected Disputed.` };
  }
  if (m.arbitrated) {
    return { status: "skipped", reason: "Market is already arbitrated." };
  }
  if (m.kind !== "Price1h" && m.kind !== "Price4h") {
    return {
      status: "skipped",
      reason: `Market kind ${m.kind} requires manual operator arbitration.`,
    };
  }
  if (!m.proposer || m.proposer === ZERO_PUBKEY || !m.disputer || m.disputer === ZERO_PUBKEY) {
    return { status: "skipped", reason: "Disputed market is missing proposer or disputer pubkey." };
  }
  if (m.proposer === m.disputer) {
    return { status: "skipped", reason: "Proposer and disputer pubkeys are identical." };
  }
  if (params.arbiterKeypair && params.arbiterKeypair.publicKey.toBase58() !== m.arbiter) {
    return {
      status: "skipped",
      reason: `Configured arbiter pubkey (${params.arbiterKeypair.publicKey.toBase58()}) does not match on-chain market.arbiter (${m.arbiter}).`,
    };
  }

  const ringPda = derivePriceRingPda(params.config.programId, m.address).toBase58();
  const ringInfo =
    params.prefetchedRingInfo !== undefined
      ? params.prefetchedRingInfo
      : await params.rpcPool.getAccountInfo(ringPda);
  const ring = ringInfo ? decodePriceRingAccount(ringPda, ringInfo.data) : null;

  const decision = evaluateDisputedPriceMarket({
    market: m,
    ring,
    nowSec: params.nowSec,
    maxAgeSec: params.maxAgeSec,
    feedMaxStalenessSec: params.feedMaxStalenessSec,
  });

  if (decision.action === "wait") {
    return { status: "skipped", reason: decision.reason };
  }

  const arbiterPubkey = params.arbiterKeypair?.publicKey.toBase58() ?? m.arbiter;
  const bondSplit = computeArbitrationBondSplit(
    m.proposalBondUnits,
    m.disputeBondUnits,
    decision.proposalUpheld,
    decision.refundBothBonds,
  );

  const arbitrateIx = buildArbitrateInstruction({
    programId: params.config.programId,
    arbiter: arbiterPubkey,
    marketIdHex: m.marketId,
    proposer: m.proposer,
    disputer: m.disputer,
    rulingOutcome: decision.rulingOutcome,
    refundBothBonds: decision.refundBothBonds,
    usdcMint: params.config.usdcMint,
  });

  const finalizeIx = buildFinalizeAndSweepInstruction({
    programId: params.config.programId,
    caller: arbiterPubkey,
    marketIdHex: m.marketId,
    usdcMint: params.config.usdcMint,
    proposerUsdc: null,
    disputerUsdc: null,
  });

  const baseRecord: Omit<ArbiterActionRecord, "signature"> = {
    marketId: m.marketId,
    marketPda: m.address,
    rulingOutcome: decision.rulingOutcome,
    proposedOutcome: m.proposedOutcome,
    proposalUpheld: decision.proposalUpheld,
    refundBothBonds: decision.refundBothBonds,
    endPrice: decision.endPrice.toString(),
    evidenceHash: decision.evidenceHash,
    isVoidFallback: decision.isVoidFallback,
    proposerPayoutUnits: bondSplit.proposerPayoutUnits.toString(),
    disputerPayoutUnits: bondSplit.disputerPayoutUnits.toString(),
    vaultCutUnits: bondSplit.vaultCutUnits.toString(),
    finalized: true,
  };

  if (params.dryRun) {
    console.log(
      JSON.stringify({
        type: "ARBITER_DRY_RUN_RULING",
        ...baseRecord,
        ...(decision.reason ? { reason: decision.reason } : {}),
      }),
    );
    return { status: "arbitrated", record: { ...baseRecord, signature: null } };
  }

  if (!params.arbiterKeypair) {
    throw new Error("ARBITER_KEYPAIR is required to submit arbitrate.");
  }

  try {
    const txRes = await params.rpcPool.sendSpecs(
      [arbitrateIx.spec, finalizeIx.spec],
      [params.arbiterKeypair],
    );
    return {
      status: "arbitrated",
      record: { ...baseRecord, signature: txRes.signature },
    };
  } catch (err) {
    return {
      status: "skipped",
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Deterministic Arbiter worker tick:
 * - Scans all `Market` PDAs in `Disputed` state (`!swept`).
 * - If already `arbitrated`, finishes settlement via permissionless `finalize_and_sweep`.
 * - For `Price1h` / `Price4h`, re-evaluates recorded Pyth `PriceRing` checkpoints vs `start_price`
 *   and atomically submits `[arbitrate, finalize_and_sweep]`.
 * - For `TrendBinary`, NEVER auto-arbitrates; emits structured `ARBITER_MANUAL_REQUIRED` alerts
 *   directing the Operator to `scripts/arbitrate.ts`.
 */
export async function runArbiterTick(params: {
  rpcPool: SolanaRpcPool;
  config: WorkerConfig;
  arbiterKeypair: Keypair | null;
  dryRun?: boolean;
  nowSec?: number;
}): Promise<ArbiterTickResult> {
  const dryRun = Boolean(params.dryRun);
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const arbitratedMarketIds: `0x${string}`[] = [];
  const finalizedMarketIds: `0x${string}`[] = [];
  const arbitrated: ArbiterActionRecord[] = [];
  const manualRequired: ManualArbitrationRequired[] = [];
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
  const callerPubkey =
    params.arbiterKeypair?.publicKey.toBase58() ??
    decodedConfig?.arbiter ??
    params.config.programId;

  const marketAccounts = await params.rpcPool.getProgramAccounts(params.config.programId, [
    { memcmp: { offset: 0, bytes: accountDiscriminatorBase58("Market") } },
  ]);

  const disputedMarkets: DecodedMarket[] = [];
  for (const item of marketAccounts) {
    const m = decodeMarketAccount(item.pubkey.toBase58(), item.account.data);
    if (!m.swept && m.state === "Disputed") {
      disputedMarkets.push(m);
    }
  }

  const priceDisputedNeedingRing = disputedMarkets.filter(
    (m) => !m.arbitrated && (m.kind === "Price1h" || m.kind === "Price4h"),
  );
  const ringPdas = priceDisputedNeedingRing.map((m) =>
    derivePriceRingPda(params.config.programId, m.address).toBase58(),
  );
  const fetchedRings = await fetchAccountsBatchWithFallback(params.rpcPool, ringPdas);
  const ringInfoByMarketPda = new Map<string, AccountInfo<Buffer> | null>();
  for (let i = 0; i < priceDisputedNeedingRing.length; i++) {
    const m = priceDisputedNeedingRing[i];
    if (m) {
      ringInfoByMarketPda.set(m.address, fetchedRings[i] ?? null);
    }
  }

  for (const m of disputedMarkets) {
    if (m.arbitrated) {
      const finRes = await tryFinalizeMarket({
        market: m,
        rpcPool: params.rpcPool,
        config: params.config,
        callerPubkey,
        callerKeypair: params.arbiterKeypair,
        nowSec,
        dryRun,
      });
      if (finRes.status === "finalized") {
        finalizedMarketIds.push(m.marketId);
        if (finRes.signature) signatures.push(finRes.signature);
      } else if (finRes.status === "skipped") {
        skipped.push({ marketId: m.marketId, reason: finRes.reason });
      }
      continue;
    }

    if (m.kind === "TrendBinary") {
      const manual: ManualArbitrationRequired = {
        marketId: m.marketId,
        marketPda: m.address,
        kind: m.kind,
        proposedOutcome: m.proposedOutcome,
        proposer: m.proposer,
        disputer: m.disputer,
        counterEvidenceHash: m.counterEvidenceHash,
        arbiterDeadline: m.disputeTime + ARBITER_TIMEOUT_SEC,
      };
      console.warn(
        JSON.stringify({
          type: "ARBITER_MANUAL_REQUIRED",
          ...manual,
        }),
      );
      manualRequired.push(manual);
      continue;
    }

    const res = await tryArbitrateDisputedPriceMarket({
      market: m,
      rpcPool: params.rpcPool,
      config: params.config,
      arbiterKeypair: params.arbiterKeypair,
      maxAgeSec,
      feedMaxStalenessSec,
      nowSec,
      dryRun,
      prefetchedRingInfo: ringInfoByMarketPda.get(m.address),
    });
    if (res.status === "arbitrated") {
      arbitratedMarketIds.push(m.marketId);
      finalizedMarketIds.push(m.marketId);
      arbitrated.push(res.record);
      if (res.record.signature) signatures.push(res.record.signature);
    } else {
      skipped.push({ marketId: m.marketId, reason: res.reason });
    }
  }

  return {
    dryRun,
    arbitratedMarketIds,
    finalizedMarketIds,
    arbitrated,
    manualRequired,
    skipped,
    signatures,
  };
}
