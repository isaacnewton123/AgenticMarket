import { Elysia } from "elysia";
import type { AppConfig } from "../config/env.ts";
import type { MarketStore } from "../indexer/store.ts";
import { CoalescingTtlCache } from "../lib/rpc-resilience.ts";
import type { SolanaReadClient } from "../lib/solana.ts";
import { deriveConfigPda, deriveVaultPda } from "../solana/program.ts";

export function createHealthRoutes(deps: {
  client: SolanaReadClient;
  config: AppConfig;
  store: MarketStore;
}) {
  const healthRpcCache = new CoalescingTtlCache();

  return new Elysia({ name: "routes-health" }).get(
    "/health",
    async ({ set }) => {
      set.headers["cache-control"] = "no-store";
      const lastIndexedSlot = Number(deps.store.getLastIndexedBlock());
      const configPda = deriveConfigPda(deps.config.programId).toBase58();
      const vaultPda = deriveVaultPda(deps.config.programId).toBase58();
      try {
        const { latestSlot, programDeployed } = await healthRpcCache.getOrLoad(
          `health:${deps.config.programId}`,
          5_000,
          async () => {
            const [slot, programAccount] = await Promise.all([
              deps.client.getSlot(),
              deps.client.getAccountInfo(deps.config.programId),
            ]);
            return {
              latestSlot: slot,
              programDeployed: Boolean(programAccount?.executable),
            };
          },
        );
        const lagSlots = Math.max(0, latestSlot - lastIndexedSlot);
        return {
          status: "ok",
          service: "agentic-market-read-layer",
          version: "1.2.0",
          gitSha: deps.config.gitSha,
          chainId: deps.config.chainId,
          cluster: deps.config.cluster,
          programId: deps.config.programId,
          programDeployed,
          rpcHealthy: true,
          latestSlot,
          lastIndexedSlot,
          indexerLagSlots: lagSlots,
          latestBlock: latestSlot,
          lastIndexedBlock: lastIndexedSlot,
          indexerLagBlocks: lagSlots,
          contracts: {
            programId: deps.config.programId,
            usdcMint: deps.config.usdcMint,
            pythBtcUsdFeed: deps.config.pythBtcUsdFeed,
            pythSolUsdFeed: deps.config.pythSolUsdFeed,
            configPda,
            vaultPda,
          },
        };
      } catch {
        set.status = 503;
        return {
          status: "degraded",
          service: "agentic-market-read-layer",
          version: "1.2.0",
          gitSha: deps.config.gitSha,
          chainId: deps.config.chainId,
          cluster: deps.config.cluster,
          programId: deps.config.programId,
          programDeployed: false,
          rpcHealthy: false,
          latestSlot: null,
          lastIndexedSlot,
          indexerLagSlots: null,
          latestBlock: null,
          lastIndexedBlock: lastIndexedSlot,
          indexerLagBlocks: null,
        };
      }
    },
    {
      detail: {
        tags: ["System"],
        summary: "Health & Solana RPC liveness check",
        description:
          "Returns Solana RPC connectivity, cluster/chainId, program ID deployment status, and indexer slot lag.",
      },
    },
  );
}
