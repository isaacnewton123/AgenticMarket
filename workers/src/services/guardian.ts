import { buildPauseInstruction, decodeMarketAccount } from "../../../app/src/solana/program.ts";
import type { WorkerConfig } from "../config/env.ts";
import { createGuardianPrivatePool, parseSolanaKeypair } from "../lib/rpc-pool.ts";

export interface PauseExecutionResult {
  scope: "market" | "global";
  marketPda: string | null;
  marketId: `0x${string}` | null;
  signature: string;
  routedVia: string[];
  reason: string;
}

/**
 * Isolated Guardian pause executor for `agentic_market::pause`.
 * - Passing `marketPda` executes the strictly one-way per-market 72h pause (`MarketState::Paused`).
 * - Omitting `marketPda` executes the 72h global `Config` circuit breaker (blocks create_market/buy only).
 * Routes strictly over PRIVATE_RPC_URL to prevent public mempool front-running.
 */
export async function executeEmergencyPause(params: {
  config: WorkerConfig;
  marketPda?: string | null;
  reason: string;
  dryRun?: boolean;
}): Promise<PauseExecutionResult> {
  const secretRaw = params.config.guardianKeypairRaw ?? params.config.authorityKeypairRaw;
  if (!secretRaw) {
    throw new Error("GUARDIAN_KEYPAIR (or AUTHORITY_KEYPAIR) is required in guardian worker mode.");
  }
  const signer = parseSolanaKeypair(secretRaw);
  const rpcPool = createGuardianPrivatePool(params.config);

  let marketId: `0x${string}` | null = null;
  if (params.marketPda) {
    const info = await rpcPool.getAccountInfo(params.marketPda);
    if (!info) throw new Error(`Target Market PDA not found: ${params.marketPda}`);
    const decoded = decodeMarketAccount(params.marketPda, info.data);
    marketId = decoded.marketId;
  }

  const { spec } = buildPauseInstruction({
    programId: params.config.programId,
    authority: signer.publicKey.toBase58(),
    marketPda: params.marketPda ?? null,
  });

  if (params.dryRun) {
    return {
      scope: params.marketPda ? "market" : "global",
      marketPda: params.marketPda ?? null,
      marketId,
      signature: "DRY_RUN",
      routedVia: rpcPool.endpoints,
      reason: params.reason,
    };
  }

  const txRes = await rpcPool.sendSpecs([spec], [signer]);
  console.log(
    JSON.stringify({
      type: "GUARDIAN_PAUSE_SENT",
      scope: params.marketPda ? "market" : "global",
      marketPda: params.marketPda ?? null,
      marketId,
      signature: txRes.signature,
      reason: params.reason,
      privateRpcEndpoints: rpcPool.endpoints.length,
    }),
  );

  return {
    scope: params.marketPda ? "market" : "global",
    marketPda: params.marketPda ?? null,
    marketId,
    signature: txRes.signature,
    routedVia: rpcPool.endpoints,
    reason: params.reason,
  };
}
