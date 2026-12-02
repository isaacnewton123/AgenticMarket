import type { Address, Hex } from "viem";

export type WorkerMode = "keeper" | "watcher" | "guardian" | "curator";

export interface LlmTierConfig {
  name: "nemotron-primary" | "nvidia-nim" | "gemini-flash";
  url: string;
  apiKey: string;
  model: string;
}

export interface WorkerConfig {
  chainId: number;
  allowMainnetBroadcast: boolean;
  rpcUrl: string;
  fallbackRpcUrls: string[];
  privateRpcUrl: string | null;
  privateRpcFallbackUrl: string | null;
  binaryEngineAddress: Address;
  adapterRegistryAddress: Address;
  usdtAddress: Address;
  btcUsdFeedAddress: Address;
  keeperPrivateKey: Hex | null;
  guardianPrivateKey: Hex | null;
  resolverPrivateKey: Hex | null;
  pollIntervalMs: number;
  feedMaxStalenessSec: number;
  minKeeperGasWei: bigint;
  activeFloatUnits: bigint;
  alertWebhookUrl: string | null;
  llmTiers: LlmTierConfig[];
  llmTimeoutMs: number;
}

const ZERO_ADDRESS: Address = "0x0000000000000000000000000000000000000000";
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const PRIVATE_KEY_RE = /^0x[0-9a-fA-F]{64}$/;

function parseAddress(value: string | undefined, fallback: Address): Address {
  if (!value?.trim()) return fallback;
  const trimmed = value.trim();
  if (!ADDRESS_RE.test(trimmed)) {
    throw new Error(`Invalid EVM address in worker config: ${trimmed}`);
  }
  return trimmed as Address;
}

function parseOptionalPrivateKey(value: string | undefined, name: string): Hex | null {
  if (!value?.trim()) return null;
  const trimmed = value.trim();
  if (!PRIVATE_KEY_RE.test(trimmed)) {
    throw new Error(`Invalid private key format for ${name} (expected 0x + 64 hex chars).`);
  }
  return trimmed as Hex;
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

/**
 * Loads validated operational configuration for a specific isolated worker process.
 * Enforces strict least-privilege key isolation and explicit mainnet broadcast gating.
 */
export function loadWorkerConfig(
  mode: WorkerMode,
  env: Record<string, string | undefined> = process.env,
): WorkerConfig {
  const chainId = parseIntEnv(env.CHAIN_ID, 97, 1);
  const allowMainnetBroadcast = (env.ALLOW_MAINNET_BROADCAST ?? "false").toLowerCase() === "true";

  if (chainId === 56 && !allowMainnetBroadcast && mode !== "watcher") {
    throw new Error(
      "Safety guard: CHAIN_ID=56 (BSC Mainnet) is blocked for signing workers unless ALLOW_MAINNET_BROADCAST=true is explicitly set by the Operator.",
    );
  }

  // Least-privilege isolation: only read the key belonging to this worker mode.
  const keeperPrivateKey =
    mode === "keeper"
      ? parseOptionalPrivateKey(env.KEEPER_PRIVATE_KEY, "KEEPER_PRIVATE_KEY")
      : null;
  const guardianPrivateKey =
    mode === "guardian"
      ? parseOptionalPrivateKey(env.GUARDIAN_PRIVATE_KEY, "GUARDIAN_PRIVATE_KEY")
      : null;
  const resolverPrivateKey =
    mode === "curator"
      ? parseOptionalPrivateKey(env.RESOLVER_PRIVATE_KEY, "RESOLVER_PRIVATE_KEY")
      : null;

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
    rpcUrl: env.RPC_URL?.trim() || "http://127.0.0.1:8545",
    fallbackRpcUrls: parseCsvList(env.FALLBACK_RPC_URLS),
    privateRpcUrl: env.PRIVATE_RPC_URL?.trim() || null,
    privateRpcFallbackUrl: env.PRIVATE_RPC_FALLBACK_URL?.trim() || null,
    binaryEngineAddress: parseAddress(env.BINARY_ENGINE_ADDRESS, ZERO_ADDRESS),
    adapterRegistryAddress: parseAddress(env.ADAPTER_REGISTRY_ADDRESS, ZERO_ADDRESS),
    usdtAddress: parseAddress(env.USDT_ADDRESS, ZERO_ADDRESS),
    btcUsdFeedAddress: parseAddress(env.BTC_USD_FEED_ADDRESS, ZERO_ADDRESS),
    keeperPrivateKey,
    guardianPrivateKey,
    resolverPrivateKey,
    pollIntervalMs: parseIntEnv(env.POLL_INTERVAL_MS, 15_000, 500),
    feedMaxStalenessSec: parseIntEnv(env.FEED_MAX_STALENESS_SEC, 7200, 60),
    minKeeperGasWei: parseBigIntEnv(env.MIN_KEEPER_GAS_WEI, 50_000_000_000_000_000n),
    activeFloatUnits: parseBigIntEnv(env.ACTIVE_FLOAT_UNITS, 1_120_000_000n),
    alertWebhookUrl: env.ALERT_WEBHOOK_URL?.trim() || null,
    llmTiers,
    llmTimeoutMs: parseIntEnv(env.LLM_TIMEOUT_MS, 30_000, 1000),
  };
}
