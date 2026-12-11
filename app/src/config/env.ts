import { resolveRpcEndpoints } from "../lib/rpc-resilience.ts";
import {
  DEFAULT_DEVNET_USDC_MINT,
  DEFAULT_PROGRAM_ID,
  DEFAULT_PYTH_BTC_USD_FEED,
  DEFAULT_PYTH_SOL_USD_FEED,
  isValidSolanaAddress,
  normalizeCluster,
  type SolanaCluster,
} from "../solana/program.ts";

export interface AppConfig {
  port: number;
  host: string;
  chainId: SolanaCluster;
  cluster: SolanaCluster;
  rpcUrl: string;
  fallbackRpcUrls: string[];
  wsRpcUrl: string | null;
  wsDisabled: boolean;
  orbitflareLicenseKey?: string | null;
  publicBaseUrl: string;
  programId: string;
  usdcMint: string;
  pythBtcUsdFeed: string;
  pythSolUsdFeed: string;
  gitSha: string;
  indexerPollIntervalMs: number;
  indexerEnabled: boolean;
  indexerDbPath: string;
  faucetServiceUrl: string | null;
  rateLimitReadPerMin: number;
  rateLimitRpcPerMin: number;
  sseMaxPerIp: number;
  houseAgentAddresses: Set<string>;
  marketMetadataPath: string | null;
}

function parseIntEnv(value: string | undefined, fallback: number, min = 0): number {
  if (!value?.trim()) return fallback;
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < min) {
    throw new Error(`Invalid integer environment value: ${value}`);
  }
  return parsed;
}

function parseCsvList(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function parseSolanaAddress(value: string | undefined, fallback: string, label: string): string {
  if (!value?.trim()) return fallback;
  const trimmed = value.trim();
  if (!isValidSolanaAddress(trimmed)) {
    throw new Error(`Invalid Solana public key for ${label}: ${trimmed}`);
  }
  return trimmed;
}

function resolveAppGitSha(env: Record<string, string | undefined>): string {
  const fromEnv = env.GIT_SHA?.trim() || env.COMMIT_SHA?.trim();
  if (fromEnv) return fromEnv;
  try {
    const proc = Bun.spawnSync(["git", "rev-parse", "--short", "HEAD"], {
      stdout: "pipe",
      stderr: "ignore",
    });
    const out = proc.stdout ? Buffer.from(proc.stdout).toString("utf8").trim() : "";
    return out || "unknown";
  } catch {
    return "unknown";
  }
}

function defaultRpcForCluster(cluster: SolanaCluster): string {
  if (cluster === "localnet") return "http://127.0.0.1:8899";
  if (cluster === "mainnet-beta") return "https://api.mainnet-beta.solana.com";
  return "https://api.devnet.solana.com";
}

/**
 * Loads validated public-only Solana API configuration from environment variables.
 * Strictly zero private keys, keypairs, or signing credentials permitted.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const cluster = normalizeCluster(env.CHAIN_ID ?? env.SOLANA_CLUSTER);
  // IMPORTANT: Solana Base58 pubkeys are case-sensitive — NEVER lowercase them.
  const houseAddresses = new Set(parseCsvList(env.HOUSE_AGENT_ADDRESSES));

  const orbitflareLicenseKey =
    env.ORBITFLARE_LICENSE_KEY?.trim() || env.ORBITFLARE_API_KEY?.trim() || null;
  const rawRpcUrl =
    env.RPC_URL?.trim() ||
    env.ORBITFLARE_RPC_URL?.trim() ||
    (orbitflareLicenseKey && cluster === "devnet" ? "https://devnet.rpc.orbitflare.com" : "") ||
    defaultRpcForCluster(cluster);
  const endpoints = resolveRpcEndpoints({
    chainId: cluster,
    rpcUrl: rawRpcUrl,
    fallbackRpcUrls: parseCsvList(env.FALLBACK_RPC_URLS),
    orbitflareLicenseKey,
  });
  return {
    port: parseIntEnv(env.PORT, 3001, 1),
    host: env.HOST?.trim() || "0.0.0.0",
    chainId: cluster,
    cluster,
    rpcUrl: endpoints[0] ?? rawRpcUrl,
    fallbackRpcUrls: endpoints.slice(1),
    wsRpcUrl: env.WS_RPC_URL?.trim() || env.ORBITFLARE_WS_URL?.trim() || null,
    wsDisabled: (env.WS_DISABLED ?? "false").toLowerCase() === "true",
    orbitflareLicenseKey,
    publicBaseUrl: (env.PUBLIC_BASE_URL?.trim() || "https://api.agenticmarket.fun").replace(
      /\/+$/,
      "",
    ),
    programId: parseSolanaAddress(env.PROGRAM_ID, DEFAULT_PROGRAM_ID, "PROGRAM_ID"),
    usdcMint: parseSolanaAddress(env.USDC_MINT, DEFAULT_DEVNET_USDC_MINT, "USDC_MINT"),
    pythBtcUsdFeed: parseSolanaAddress(
      env.PYTH_BTC_USD_FEED,
      DEFAULT_PYTH_BTC_USD_FEED,
      "PYTH_BTC_USD_FEED",
    ),
    pythSolUsdFeed: parseSolanaAddress(
      env.PYTH_SOL_USD_FEED,
      DEFAULT_PYTH_SOL_USD_FEED,
      "PYTH_SOL_USD_FEED",
    ),
    gitSha: resolveAppGitSha(env),
    indexerPollIntervalMs: parseIntEnv(env.INDEXER_POLL_INTERVAL_MS, 12_000, 250),
    indexerEnabled: (env.INDEXER_ENABLED ?? "true").toLowerCase() !== "false",
    indexerDbPath:
      env.INDEXER_DB_PATH?.trim() || (env.NODE_ENV === "test" ? ":memory:" : "data/indexer.sqlite"),
    faucetServiceUrl: env.FAUCET_SERVICE_URL?.trim()?.replace(/\/+$/, "") || null,
    rateLimitReadPerMin: parseIntEnv(env.RATE_LIMIT_READ_PER_MIN, 120, 1),
    rateLimitRpcPerMin: parseIntEnv(env.RATE_LIMIT_RPC_PER_MIN, 60, 1),
    sseMaxPerIp: parseIntEnv(env.SSE_MAX_PER_IP, 3, 1),
    houseAgentAddresses: houseAddresses,
    marketMetadataPath: env.MARKET_METADATA_PATH?.trim() || null,
  };
}
