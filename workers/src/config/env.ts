import {
  DEFAULT_DEVNET_USDC_MINT,
  DEFAULT_PROGRAM_ID,
  DEFAULT_PYTH_BTC_USD_FEED,
  isValidSolanaAddress,
  normalizeCluster,
  type SolanaCluster,
} from "../../../app/src/solana/program.ts";

export type WorkerMode = "keeper" | "resolver" | "watcher" | "guardian" | "curator";

export interface LlmTierConfig {
  name: "nemotron-primary" | "nvidia-nim" | "gemini-flash";
  url: string;
  apiKey: string;
  model: string;
}

export interface WorkerConfig {
  chainId: SolanaCluster;
  allowMainnetBroadcast: boolean;
  rpcUrl: string;
  fallbackRpcUrls: string[];
  privateRpcUrl: string | null;
  privateRpcFallbackUrl: string | null;
  programId: string;
  usdcMint: string;
  pythBtcUsdFeed: string;
  authorityKeypairRaw: string | null;
  keeperKeypairRaw: string | null;
  guardianKeypairRaw: string | null;
  resolverKeypairRaw: string | null;
  pollIntervalMs: number;
  checkpointIntervalSec: number;
  feedMaxStalenessSec: number;
  maxConfBps: number;
  minKeeperSolLamports: bigint;
  activeFloatUnits: bigint;
  alertWebhookUrl: string | null;
  llmTiers: LlmTierConfig[];
  llmTimeoutMs: number;
}

function parseSolanaPubkey(value: string | undefined, fallback: string, label: string): string {
  if (!value?.trim()) return fallback;
  const trimmed = value.trim();
  if (!isValidSolanaAddress(trimmed)) {
    throw new Error(`Invalid Solana public key for ${label}: ${trimmed}`);
  }
  return trimmed;
}

function parseIntEnv(value: string | undefined, fallback: number, min = 0): number {
  if (!value?.trim()) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return parsed;
}

function parseBigIntEnv(value: string | undefined, fallback: bigint): bigint {
  if (!value?.trim()) return fallback;
  const trimmed = value.trim();
  if (!/^[0-9]+$/.test(trimmed)) {
    throw new Error(`Invalid unsigned integer env value: ${trimmed}`);
  }
  return BigInt(trimmed);
}

function parseCsvList(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function defaultRpcForCluster(cluster: SolanaCluster): string {
  if (cluster === "localnet") return "http://127.0.0.1:8899";
  if (cluster === "mainnet-beta") return "https://api.mainnet-beta.solana.com";
  return "https://api.devnet.solana.com";
}

/**
 * Loads validated operational configuration for a specific isolated Solana worker process.
 * Enforces least-privilege key isolation and explicit mainnet-beta broadcast gating.
 */
export function loadWorkerConfig(
  mode: WorkerMode,
  env: Record<string, string | undefined> = process.env,
): WorkerConfig {
  const chainId = normalizeCluster(env.CHAIN_ID);
  const allowMainnetBroadcast = (env.ALLOW_MAINNET_BROADCAST ?? "false").toLowerCase() === "true";

  if (chainId === "mainnet-beta" && !allowMainnetBroadcast && mode !== "watcher") {
    throw new Error(
      "Safety guard: CHAIN_ID=mainnet-beta is blocked for signing workers unless ALLOW_MAINNET_BROADCAST=true is explicitly set by the Operator.",
    );
  }

  // Least-privilege isolation: only read the keypair secret belonging to this worker mode.
  // Accept both `*_KEYPAIR` and `*_KEYPAIR_JSON` (matching deploy/env.*.example and DEVNET.md).
  const rawKeeper = env.KEEPER_KEYPAIR?.trim() || env.KEEPER_KEYPAIR_JSON?.trim() || null;
  const rawAuthority = env.AUTHORITY_KEYPAIR?.trim() || env.AUTHORITY_KEYPAIR_JSON?.trim() || null;
  const rawGuardian = env.GUARDIAN_KEYPAIR?.trim() || env.GUARDIAN_KEYPAIR_JSON?.trim() || null;
  const rawResolver = env.RESOLVER_KEYPAIR?.trim() || env.RESOLVER_KEYPAIR_JSON?.trim() || null;

  const keeperKeypairRaw = mode === "keeper" ? rawKeeper : null;
  const authorityKeypairRaw =
    mode === "keeper"
      ? rawAuthority || rawKeeper
      : mode === "guardian"
        ? rawAuthority || rawGuardian
        : null;
  const guardianKeypairRaw = mode === "guardian" ? rawGuardian || rawAuthority : null;
  const resolverKeypairRaw = mode === "resolver" || mode === "curator" ? rawResolver : null;

  const llmTiers: LlmTierConfig[] = [];
  if (env.LLM_PRIMARY_URL?.trim()) {
    llmTiers.push({
      name: "nemotron-primary",
      url: env.LLM_PRIMARY_URL.trim(),
      apiKey: env.LLM_PRIMARY_API_KEY?.trim() ?? "",
      model: env.LLM_PRIMARY_MODEL?.trim() || "nvidia/nemotron-3-ultra-550b",
    });
  }
  if (env.LLM_NIM_URL?.trim() && env.LLM_NIM_API_KEY?.trim()) {
    llmTiers.push({
      name: "nvidia-nim",
      url: env.LLM_NIM_URL.trim(),
      apiKey: env.LLM_NIM_API_KEY.trim(),
      model: env.LLM_NIM_MODEL?.trim() || "nvidia/nemotron-3-ultra-550b",
    });
  }
  if (env.LLM_GEMINI_URL?.trim() && env.LLM_GEMINI_API_KEY?.trim()) {
    llmTiers.push({
      name: "gemini-flash",
      url: env.LLM_GEMINI_URL.trim(),
      apiKey: env.LLM_GEMINI_API_KEY.trim(),
      model: env.LLM_GEMINI_MODEL?.trim() || "gemini-3.5-flash",
    });
  }

  return {
    chainId,
    allowMainnetBroadcast,
    rpcUrl: env.RPC_URL?.trim() || defaultRpcForCluster(chainId),
    fallbackRpcUrls: parseCsvList(env.FALLBACK_RPC_URLS),
    privateRpcUrl: env.PRIVATE_RPC_URL?.trim() || null,
    privateRpcFallbackUrl: env.PRIVATE_RPC_FALLBACK_URL?.trim() || null,
    programId: parseSolanaPubkey(env.PROGRAM_ID, DEFAULT_PROGRAM_ID, "PROGRAM_ID"),
    usdcMint: parseSolanaPubkey(env.USDC_MINT, DEFAULT_DEVNET_USDC_MINT, "USDC_MINT"),
    pythBtcUsdFeed: parseSolanaPubkey(
      env.PYTH_BTC_USD_FEED,
      DEFAULT_PYTH_BTC_USD_FEED,
      "PYTH_BTC_USD_FEED",
    ),
    authorityKeypairRaw,
    keeperKeypairRaw,
    guardianKeypairRaw,
    resolverKeypairRaw,
    pollIntervalMs: parseIntEnv(env.POLL_INTERVAL_MS, 15_000, 500),
    checkpointIntervalSec: parseIntEnv(env.CHECKPOINT_INTERVAL_SEC, 120, 15),
    feedMaxStalenessSec: parseIntEnv(env.FEED_MAX_STALENESS_SEC, 60, 5),
    maxConfBps: parseIntEnv(env.MAX_CONF_BPS, 100, 1),
    minKeeperSolLamports: parseBigIntEnv(env.MIN_KEEPER_SOL_LAMPORTS, 50_000_000n),
    activeFloatUnits: parseBigIntEnv(env.ACTIVE_FLOAT_UNITS, 1_120_000_000n),
    alertWebhookUrl: env.ALERT_WEBHOOK_URL?.trim() || null,
    llmTiers,
    llmTimeoutMs: parseIntEnv(env.LLM_TIMEOUT_MS, 30_000, 1000),
  };
}
