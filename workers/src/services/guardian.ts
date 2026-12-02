import type { Hex } from "viem";
import { BinaryEngineAbi } from "../../../app/src/abi/BinaryEngine.ts";
import type { WorkerConfig } from "../config/env.ts";
import { computeMarketId, type MarketKeyTuple } from "../lib/market-rules.ts";
import { createGuardianPrivateClients } from "../lib/rpc-pool.ts";

export interface PauseExecutionResult {
  marketId: Hex;
  txHash: Hex;
  routedVia: string[];
  reason: string;
}

/**
 * Isolated one-way Guardian pause(MarketKey) executor.
 * Strictly refuses to broadcast over public mempool RPCs — uses PRIVATE_RPC_URL
 * (with automatic timeout failover to PRIVATE_RPC_FALLBACK_URL).
 */
export async function executeEmergencyPause(params: {
  config: WorkerConfig;
  marketKey: MarketKeyTuple;
  reason: string;
}): Promise<PauseExecutionResult> {
  if (!params.config.guardianPrivateKey) {
    throw new Error("GUARDIAN_PRIVATE_KEY is required in guardian worker mode.");
  }

  const { publicClient, walletClient, endpoints } = createGuardianPrivateClients(
    params.config,
    params.config.guardianPrivateKey,
  );
  const account = walletClient.account;
  if (!account) throw new Error("Guardian walletClient missing account.");

  // Pre-simulate to confirm market is still Active and caller holds ROLE_GUARDIAN
  await publicClient.simulateContract({
    address: params.config.binaryEngineAddress,
    abi: BinaryEngineAbi,
    functionName: "pause",
    args: [params.marketKey],
    account,
  });

  const txHash = await walletClient.writeContract({
    address: params.config.binaryEngineAddress,
    abi: BinaryEngineAbi,
    functionName: "pause",
    args: [params.marketKey],
    account,
    chain: walletClient.chain,
  });

  const marketId = computeMarketId(params.marketKey);
  console.log(
    JSON.stringify({
      type: "GUARDIAN_PAUSE_SENT",
      marketId,
      txHash,
      reason: params.reason,
      privateRpcEndpoints: endpoints.length,
    }),
  );

  return {
    marketId,
    txHash,
    routedVia: endpoints,
    reason: params.reason,
  };
}
