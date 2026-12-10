/**
 * Canonical Solana cluster & program constants for the read-only storefront.
 * Zero wallet adapters, zero private keys, zero transaction signing.
 */

export type SolanaCluster = "devnet" | "localnet" | "mainnet-beta";

export const SOLANA_PROGRAM_ID =
  process.env.NEXT_PUBLIC_PROGRAM_ID ?? "6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP";

export const SOLANA_USDC_MINT =
  process.env.NEXT_PUBLIC_USDC_MINT ?? "29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU";

export const SOLANA_PYTH_BTC_USD_FEED =
  process.env.NEXT_PUBLIC_PYTH_BTC_USD_FEED ?? "4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo";

export const SOLANA_PYTH_SOL_USD_FEED =
  process.env.NEXT_PUBLIC_PYTH_SOL_USD_FEED ?? "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE";

export const SOLANA_EXPLORER_BASE = "https://solscan.io";

export function resolveSolanaCluster(rawChainId?: string): SolanaCluster {
  const normalized = (rawChainId ?? process.env.NEXT_PUBLIC_CHAIN_ID ?? "devnet")
    .trim()
    .toLowerCase();
  if (normalized === "localnet" || normalized === "31337") return "localnet";
  if (normalized === "mainnet-beta" || normalized === "mainnet" || normalized === "56") {
    return "mainnet-beta";
  }
  return "devnet";
}

export function solscanAccountUrl(address: string, cluster?: SolanaCluster): string {
  const active = cluster ?? resolveSolanaCluster();
  const suffix =
    active === "mainnet-beta" ? "" : `?cluster=${active === "localnet" ? "custom" : "devnet"}`;
  return `${SOLANA_EXPLORER_BASE}/account/${address}${suffix}`;
}

export function solscanTxUrl(signature: string, cluster?: SolanaCluster): string {
  const active = cluster ?? resolveSolanaCluster();
  const suffix =
    active === "mainnet-beta" ? "" : `?cluster=${active === "localnet" ? "custom" : "devnet"}`;
  return `${SOLANA_EXPLORER_BASE}/tx/${signature}${suffix}`;
}
