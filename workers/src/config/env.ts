import { resolveRpcEndpoints } from "../../../app/src/lib/rpc-resilience.ts";
import {
  DEFAULT_DEVNET_USDC_MINT,
  DEFAULT_PROGRAM_ID,
  DEFAULT_PYTH_BTC_USD_FEED,
  DEFAULT_PYTH_SOL_USD_FEED,
  isValidSolanaAddress,
  normalizeCluster,
  type SolanaCluster,
} from "../../../app/src/solana/program.ts";
import { resolveWorkerGitSha } from "../lib/heartbeat.ts";

export type WorkerMode =
  | "keeper"
  | "resolver"
  | "watcher"
  | "guardian"
  | "curator"
  | "faucet"
  | "arbiter";

export const DEFAULT_LLM_PRIMARY_MODEL = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning";
export const DEFAULT_LLM_NIM_MODEL = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning";
export const DEFAULT_LLM_GEMINI_MODEL = "gemini-3.5-flash";
export const DEFAULT_LLM_TIMEOUT_MS = 120_000;
export const DEFAULT_SOURCE_FETCH_TIMEOUT_MS = 12_000;
export const DEFAULT_EVENT_RESOLVER_BACKOFF_SEC = 900;
export const DEFAULT_EVENT_RESOLVER_MAX_LLM_CALLS_PER_TICK = 6;
export const DEFAULT_CURATOR_DRAFT_INTERVAL_SEC = 3600;
export const DEFAULT_CURATOR_MAX_PENDING_DRAFTS = 5;
export const DEFAULT_CURATOR_MAX_LLM_CALLS_PER_TICK = 4;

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
  orbitflareLicenseKey?: string | null;
  privateRpcUrl: string | null;
  privateRpcFallbackUrl: string | null;
  programId: string;
  usdcMint: string;
  pythBtcUsdFeed: string;
  pythSolUsdFeed: string;
  authorityKeypairRaw: string | null;
  keeperKeypairRaw: string | null;
  guardianKeypairRaw: string | null;
  resolverKeypairRaw: string | null;
  arbiterKeypairRaw: string | null;
  faucetKeypairRaw: string | null;
  pollIntervalMs: number;
  checkpointIntervalSec: number;
  feedMaxStalenessSec: number;
  maxConfBps: number;
  minKeeperSolLamports: bigint;
  minResolverSolLamports: bigint;
  minResolverUsdcUnits: bigint;
  faucetMinClaimsAlert: number;
  stuckMarketGraceSec: number;
  workerHeartbeatStaleSec: number;
  watcherExpectedWorkers: WorkerMode[];
  workerHeartbeatDir: string | null;
  workerHealthPort: number | null;
  faucetServiceUrl: string | null;
  gitSha: string;
  activeFloatUnits: bigint;
  alertWebhookUrl: string | null;
  apiBaseUrl: string | null;
  llmTiers: LlmTierConfig[];
  llmTimeoutMs: number;
  sourceFetchTimeoutMs: number;
  eventResolverBackoffSec: number;
  eventResolverMaxLlmCallsPerTick: number;
  eventResolverStatePath: string;
  faucetHost: string;
  faucetPort: number;
  faucetDbPath: string;
  faucetDripUsdcUnits: bigint;
  faucetDripSolLamports: bigint;
  faucetMinSolReserveLamports: bigint;
  faucetAddressCooldownSec: number;
  faucetVisitorCooldownSec: number;
  faucetMaxClaimsPerVisitor: number;
  faucetDailyCapClaims: number;
  marketMetadataPath: string;
  curatorSpecsPath: string | null;
  curatorDraftsPath: string;
  curatorDraftIntervalSec: number;
  curatorMaxPendingDrafts: number;
  curatorMaxLlmCallsPerTick: number;
  curatorCandidateUrls: string[];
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

  if (mode === "faucet") {
    if (chainId !== "devnet") {
      throw new Error(
        `Safety guard: --mode=faucet is strictly restricted to Solana devnet (got CHAIN_ID=${chainId}).`,
      );
    }
    const candidateUrls = [env.RPC_URL?.trim(), ...parseCsvList(env.FALLBACK_RPC_URLS)].filter(
      Boolean,
    );
    if (candidateUrls.some((url) => /mainnet/i.test(url ?? ""))) {
      throw new Error("Safety guard: --mode=faucet refuses mainnet RPC endpoints.");
    }
  } else if (chainId === "mainnet-beta" && !allowMainnetBroadcast && mode !== "watcher") {
    throw new Error(
      "Safety guard: CHAIN_ID=mainnet-beta is blocked for signing workers unless ALLOW_MAINNET_BROADCAST=true is explicitly set by the Operator.",
    );
  }

  // Least-privilege isolation: only read the keypair secret belonging to this worker mode.
  // Accept both `*_KEYPAIR` and `*_KEYPAIR_JSON` (matching deploy/env.*.example and DEVNET.md).
  // Security invariant (P3): --mode=curator NEVER holds or loads any keypair or signs transactions.
  const rawKeeper =
    mode === "keeper"
      ? env.KEEPER_KEYPAIR?.trim() || env.KEEPER_KEYPAIR_JSON?.trim() || null
      : null;
  const rawAuthority =
    mode === "keeper" || mode === "guardian"
      ? env.AUTHORITY_KEYPAIR?.trim() || env.AUTHORITY_KEYPAIR_JSON?.trim() || null
      : null;
  const rawGuardian =
    mode === "guardian"
      ? env.GUARDIAN_KEYPAIR?.trim() || env.GUARDIAN_KEYPAIR_JSON?.trim() || null
      : null;
  const rawResolver =
    mode === "resolver"
      ? env.RESOLVER_KEYPAIR?.trim() || env.RESOLVER_KEYPAIR_JSON?.trim() || null
      : null;
  const rawArbiter =
    mode === "arbiter"
      ? env.ARBITER_KEYPAIR?.trim() || env.ARBITER_KEYPAIR_JSON?.trim() || null
      : null;
  const faucetKeypairRaw =
    mode === "faucet"
      ? env.FAUCET_KEYPAIR?.trim() || env.FAUCET_KEYPAIR_JSON?.trim() || null
      : null;

  const keeperKeypairRaw = mode === "keeper" ? rawKeeper : null;
  const authorityKeypairRaw =
    mode === "keeper"
      ? rawAuthority || rawKeeper
      : mode === "guardian"
        ? rawAuthority || rawGuardian
        : null;
  const guardianKeypairRaw = mode === "guardian" ? rawGuardian || rawAuthority : null;
  const resolverKeypairRaw = mode === "resolver" ? rawResolver : null;
  const arbiterKeypairRaw = mode === "arbiter" ? rawArbiter : null;

  const llmTiers: LlmTierConfig[] = [];
  if (env.LLM_PRIMARY_URL?.trim()) {
    llmTiers.push({
      name: "nemotron-primary",
      url: env.LLM_PRIMARY_URL.trim(),
      apiKey: env.LLM_PRIMARY_API_KEY?.trim() ?? "",
      model: env.LLM_PRIMARY_MODEL?.trim() || DEFAULT_LLM_PRIMARY_MODEL,
    });
  }
  if (env.LLM_NIM_URL?.trim() && env.LLM_NIM_API_KEY?.trim()) {
    llmTiers.push({
      name: "nvidia-nim",
      url: env.LLM_NIM_URL.trim(),
      apiKey: env.LLM_NIM_API_KEY.trim(),
      model: env.LLM_NIM_MODEL?.trim() || DEFAULT_LLM_NIM_MODEL,
    });
  }
  if (env.LLM_GEMINI_URL?.trim() && env.LLM_GEMINI_API_KEY?.trim()) {
    llmTiers.push({
      name: "gemini-flash",
      url: env.LLM_GEMINI_URL.trim(),
      apiKey: env.LLM_GEMINI_API_KEY.trim(),
      model: env.LLM_GEMINI_MODEL?.trim() || DEFAULT_LLM_GEMINI_MODEL,
    });
  }

  const defaultPollIntervalMs =
    mode === "curator"
      ? 300_000
      : mode === "watcher"
        ? 90_000
        : mode === "guardian"
          ? 30_000
          : 60_000;
  const orbitflareLicenseKey =
    env.ORBITFLARE_LICENSE_KEY?.trim() || env.ORBITFLARE_API_KEY?.trim() || null;
  const rawRpcUrl =
    env.RPC_URL?.trim() ||
    env.ORBITFLARE_RPC_URL?.trim() ||
    (orbitflareLicenseKey && chainId === "devnet" ? "https://devnet.rpc.orbitflare.com" : "") ||
    defaultRpcForCluster(chainId);
  const endpoints = resolveRpcEndpoints({
    chainId,
    rpcUrl: rawRpcUrl,
    fallbackRpcUrls: parseCsvList(env.FALLBACK_RPC_URLS),
    orbitflareLicenseKey,
  });

  return {
    chainId,
    allowMainnetBroadcast,
    rpcUrl: endpoints[0] ?? rawRpcUrl,
    fallbackRpcUrls: endpoints.slice(1),
    orbitflareLicenseKey,
    privateRpcUrl: env.PRIVATE_RPC_URL?.trim() || null,
    privateRpcFallbackUrl: env.PRIVATE_RPC_FALLBACK_URL?.trim() || null,
    programId: parseSolanaPubkey(env.PROGRAM_ID, DEFAULT_PROGRAM_ID, "PROGRAM_ID"),
    usdcMint: parseSolanaPubkey(env.USDC_MINT, DEFAULT_DEVNET_USDC_MINT, "USDC_MINT"),
    pythBtcUsdFeed: parseSolanaPubkey(
      env.PYTH_BTC_USD_FEED,
      DEFAULT_PYTH_BTC_USD_FEED,
      "PYTH_BTC_USD_FEED",
    ),
    pythSolUsdFeed: parseSolanaPubkey(
      env.PYTH_SOL_USD_FEED,
      DEFAULT_PYTH_SOL_USD_FEED,
      "PYTH_SOL_USD_FEED",
    ),
    authorityKeypairRaw,
    keeperKeypairRaw,
    guardianKeypairRaw,
    resolverKeypairRaw,
    arbiterKeypairRaw,
    faucetKeypairRaw,
    pollIntervalMs: parseIntEnv(env.POLL_INTERVAL_MS, defaultPollIntervalMs, 500),
    checkpointIntervalSec: parseIntEnv(env.CHECKPOINT_INTERVAL_SEC, 120, 15),
    feedMaxStalenessSec: parseIntEnv(env.FEED_MAX_STALENESS_SEC, 60, 5),
    maxConfBps: parseIntEnv(env.MAX_CONF_BPS, 100, 1),
    minKeeperSolLamports: parseBigIntEnv(env.MIN_KEEPER_SOL_LAMPORTS, 50_000_000n),
    minResolverSolLamports: parseBigIntEnv(env.MIN_RESOLVER_SOL_LAMPORTS, 50_000_000n),
    minResolverUsdcUnits: parseBigIntEnv(env.MIN_RESOLVER_USDC_UNITS, 30_000_000n),
    faucetMinClaimsAlert: parseIntEnv(env.FAUCET_MIN_CLAIMS_ALERT, 5, 1),
    stuckMarketGraceSec: parseIntEnv(env.STUCK_MARKET_GRACE_SEC, 1800, 60),
    workerHeartbeatStaleSec: parseIntEnv(env.WORKER_HEARTBEAT_STALE_SEC, 300, 30),
    watcherExpectedWorkers: parseCsvList(env.WATCHER_EXPECTED_WORKERS).filter(
      (m): m is WorkerMode =>
        m === "keeper" ||
        m === "resolver" ||
        m === "arbiter" ||
        m === "curator" ||
        m === "guardian" ||
        m === "faucet" ||
        m === "watcher",
    ),
    workerHeartbeatDir:
      env.WORKER_HEARTBEAT_DIR?.trim() || (env.NODE_ENV === "test" ? null : "data/heartbeats"),
    workerHealthPort: env.WORKER_HEALTH_PORT?.trim()
      ? parseIntEnv(env.WORKER_HEALTH_PORT, 3010, 1)
      : null,
    faucetServiceUrl: env.FAUCET_SERVICE_URL?.trim()?.replace(/\/+$/, "") || null,
    gitSha: resolveWorkerGitSha(env),
    activeFloatUnits: parseBigIntEnv(env.ACTIVE_FLOAT_UNITS, 1_120_000_000n),
    alertWebhookUrl: env.ALERT_WEBHOOK_URL?.trim() || null,
    apiBaseUrl: env.API_BASE_URL?.trim() || null,
    llmTiers,
    llmTimeoutMs: parseIntEnv(env.LLM_TIMEOUT_MS, DEFAULT_LLM_TIMEOUT_MS, 1000),
    sourceFetchTimeoutMs: parseIntEnv(
      env.SOURCE_FETCH_TIMEOUT_MS,
      DEFAULT_SOURCE_FETCH_TIMEOUT_MS,
      1000,
    ),
    eventResolverBackoffSec: parseIntEnv(
      env.EVENT_RESOLVER_BACKOFF_SEC,
      DEFAULT_EVENT_RESOLVER_BACKOFF_SEC,
      60,
    ),
    eventResolverMaxLlmCallsPerTick: parseIntEnv(
      env.EVENT_RESOLVER_MAX_LLM_CALLS_PER_TICK,
      DEFAULT_EVENT_RESOLVER_MAX_LLM_CALLS_PER_TICK,
      1,
    ),
    eventResolverStatePath:
      env.EVENT_RESOLVER_STATE_PATH?.trim() ||
      (env.NODE_ENV === "test" ? "" : "data/event-resolver-state.json"),
    faucetHost: env.FAUCET_HOST?.trim() || "127.0.0.1",
    faucetPort: parseIntEnv(env.FAUCET_PORT, 3002, 1),
    faucetDbPath:
      env.FAUCET_DB_PATH?.trim() || (env.NODE_ENV === "test" ? ":memory:" : "data/faucet.sqlite"),
    faucetDripUsdcUnits: parseBigIntEnv(env.FAUCET_DRIP_USDC_UNITS, 25_000_000n),
    faucetDripSolLamports: parseBigIntEnv(env.FAUCET_DRIP_SOL_LAMPORTS, 20_000_000n),
    faucetMinSolReserveLamports: parseBigIntEnv(env.FAUCET_MIN_SOL_RESERVE_LAMPORTS, 5_000_000n),
    faucetAddressCooldownSec: parseIntEnv(env.FAUCET_ADDRESS_COOLDOWN_SEC, 86_400, 1),
    faucetVisitorCooldownSec: parseIntEnv(env.FAUCET_VISITOR_COOLDOWN_SEC, 86_400, 1),
    faucetMaxClaimsPerVisitor: parseIntEnv(env.FAUCET_MAX_CLAIMS_PER_VISITOR, 1, 1),
    faucetDailyCapClaims: parseIntEnv(env.FAUCET_DAILY_CAP_CLAIMS, 40, 1),
    marketMetadataPath: env.MARKET_METADATA_PATH?.trim() || "../app/data/market-metadata.json",
    curatorSpecsPath: env.CURATOR_SPECS_PATH?.trim() || null,
    curatorDraftsPath:
      env.CURATOR_DB_PATH?.trim() ||
      env.CURATOR_DRAFTS_PATH?.trim() ||
      (env.NODE_ENV === "test" ? "" : "data/curator.sqlite"),
    curatorDraftIntervalSec: parseIntEnv(
      env.CURATOR_DRAFT_INTERVAL_SEC,
      DEFAULT_CURATOR_DRAFT_INTERVAL_SEC,
      60,
    ),
    curatorMaxPendingDrafts: parseIntEnv(
      env.CURATOR_MAX_PENDING_DRAFTS,
      DEFAULT_CURATOR_MAX_PENDING_DRAFTS,
      1,
    ),
    curatorMaxLlmCallsPerTick: parseIntEnv(
      env.CURATOR_MAX_LLM_CALLS_PER_TICK,
      DEFAULT_CURATOR_MAX_LLM_CALLS_PER_TICK,
      1,
    ),
    curatorCandidateUrls: parseCsvList(env.CURATOR_CANDIDATE_URLS),
  };
}
