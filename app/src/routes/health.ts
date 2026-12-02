import { Elysia } from "elysia";
import type { PublicClient } from "viem";
import type { AppConfig } from "../config/env.ts";
import type { MarketStore } from "../indexer/store.ts";

export function createHealthRoutes(deps: {
  client: PublicClient;
  config: AppConfig;
  store: MarketStore;
}) {
  return new Elysia({ name: "routes-health" }).get(
    "/health",
    async ({ set }) => {
      set.headers["cache-control"] = "no-store";
      const lastIndexedBlock = Number(deps.store.getLastIndexedBlock());
      try {
        const latestBlock = Number(await deps.client.getBlockNumber());
        return {
          status: "ok",
          service: "agentic-market-read-layer",
          version: "5.0.0",
          chainId: deps.config.chainId,
          rpcHealthy: true,
          latestBlock,
          lastIndexedBlock,
          indexerLagBlocks: Math.max(0, latestBlock - lastIndexedBlock),
          contracts: {
            binaryEngine: deps.config.binaryEngineAddress,
            multiEngine: deps.config.multiEngineAddress,
            adapterRegistry: deps.config.adapterRegistryAddress,
            usdt: deps.config.usdtAddress,
          },
        };
      } catch {
        set.status = 503;
        return {
          status: "degraded",
          service: "agentic-market-read-layer",
          version: "5.0.0",
          chainId: deps.config.chainId,
          rpcHealthy: false,
          latestBlock: null,
          lastIndexedBlock,
          indexerLagBlocks: null,
        };
      }
    },
    {
      detail: {
        tags: ["System"],
        summary: "Health & RPC liveness check",
        description: "Returns RPC connectivity, target chain ID, and indexer block lag.",
      },
    },
  );
}
