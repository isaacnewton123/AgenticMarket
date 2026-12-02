import {
  type Chain,
  createPublicClient,
  createWalletClient,
  fallback,
  type Hex,
  http,
  type PublicClient,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bsc, bscTestnet, foundry } from "viem/chains";
import type { WorkerConfig } from "../config/env.ts";

export function resolveChain(chainId: number): Chain {
  if (chainId === 56) return bsc;
  if (chainId === 97) return bscTestnet;
  return foundry;
}

export function createWorkerPublicClient(config: WorkerConfig): PublicClient {
  const urls = [config.rpcUrl, ...config.fallbackRpcUrls].filter(Boolean);
  const transports = urls.map((url) =>
    http(url, {
      timeout: 8_000,
      retryCount: 1,
    }),
  );
  const primary = transports[0];
  if (!primary) {
    throw new Error("No RPC URLs available for worker public client.");
  }

  return createPublicClient({
    chain: resolveChain(config.chainId),
    transport: transports.length > 1 ? fallback(transports, { rank: false }) : primary,
  });
}

export function createWorkerWalletClient(
  config: WorkerConfig,
  privateKey: Hex,
  rpcUrlsOverride?: string[],
): WalletClient {
  const urls = (rpcUrlsOverride ?? [config.rpcUrl, ...config.fallbackRpcUrls]).filter(Boolean);
  const transports = urls.map((url) =>
    http(url, {
      timeout: 10_000,
      retryCount: 1,
    }),
  );
  const primary = transports[0];
  if (!primary) {
    throw new Error("No RPC URLs available for worker wallet client.");
  }
  const account = privateKeyToAccount(privateKey);
  return createWalletClient({
    account,
    chain: resolveChain(config.chainId),
    transport: transports.length > 1 ? fallback(transports, { rank: false }) : primary,
  });
}

/**
 * Guardian MUST route pause() exclusively through MEV-protected private RPC endpoints
 * (with automatic failover to PRIVATE_RPC_FALLBACK_URL) to prevent public-mempool front-running.
 */
export function createGuardianPrivateClients(
  config: WorkerConfig,
  privateKey: Hex,
): { publicClient: PublicClient; walletClient: WalletClient; endpoints: string[] } {
  const endpoints = [config.privateRpcUrl, config.privateRpcFallbackUrl].filter((u): u is string =>
    Boolean(u),
  );
  const transports = endpoints.map((url) =>
    http(url, {
      timeout: 6_000,
      retryCount: 0,
    }),
  );
  const primary = transports[0];
  if (!primary) {
    throw new Error(
      "Guardian requires PRIVATE_RPC_URL (MEV-protected RPC) and refuses to broadcast pause() over public mempool RPCs.",
    );
  }
  const transport = transports.length > 1 ? fallback(transports, { rank: false }) : primary;
  const chain = resolveChain(config.chainId);
  const account = privateKeyToAccount(privateKey);

  return {
    publicClient: createPublicClient({ chain, transport }),
    walletClient: createWalletClient({ account, chain, transport }),
    endpoints,
  };
}
