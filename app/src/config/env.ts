import type { Address } from "viem";

export interface AppConfig {
  port: number;
  host: string;
  chainId: number;
  rpcUrl: string;
  fallbackRpcUrls: string[];
  publicBaseUrl: string;
  binaryEngineAddress: Address;
  multiEngineAddress: Address | null;
  adapterRegistryAddress: Address;
  usdtAddress: Address;
  indexerStartBlock: bigint;
  indexerPollIntervalMs: number;
  indexerEnabled: boolean;
  rateLimitReadPerMin: number;
  rateLimitRpcPerMin: number;
  sseMaxPerIp: number;
  houseAgentAddresses: Set<string>;
  marketMetadataPath: string | null;
}

const ZERO_ADDRESS: Address = "0x0000000000000000000000000000000000000000";
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

function parseAddress(value: string | undefined, fallback: Address): Address {
  if (!value?.trim()) return fallback;
  const trimmed = value.trim();
  if (!ADDRESS_RE.test(trimmed)) {
    throw new Error(`Invalid EVM address in configuration: ${trimmed}`);
  }
  return trimmed as Address;
}

function parseOptionalAddress(value: string | undefined): Address | null {
  if (!value?.trim()) return null;
  const trimmed = value.trim();
  if (!ADDRESS_RE.test(trimmed)) {
    throw new Error(`Invalid optional EVM address in configuration: ${trimmed}`);
  }
  return trimmed as Address;
}

function parseIntEnv(value: string | undefined, fallback: number, min = 0): number {
  if (!value?.trim()) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return parsed;
}

function parseCsvList(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Loads validated public-only configuration from environment variables.
 * Never reads or stores any private keys or signing credentials.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const houseAddresses = new Set(
    parseCsvList(env.HOUSE_AGENT_ADDRESSES).map((addr) => addr.toLowerCase()),
  );

  return {
    port: parseIntEnv(env.PORT, 3001, 1),
    host: env.HOST?.trim() || "0.0.0.0",
    chainId: parseIntEnv(env.CHAIN_ID, 97, 1),
    rpcUrl: env.RPC_URL?.trim() || "http://localhost:8545",
    fallbackRpcUrls: parseCsvList(env.FALLBACK_RPC_URLS),
    publicBaseUrl: (env.PUBLIC_BASE_URL?.trim() || "https://api.agenticmarket.fun").replace(
      /\/+$/,
      "",
    ),
    binaryEngineAddress: parseAddress(env.BINARY_ENGINE_ADDRESS, ZERO_ADDRESS),
    multiEngineAddress: parseOptionalAddress(env.MULTI_ENGINE_ADDRESS),
    adapterRegistryAddress: parseAddress(env.ADAPTER_REGISTRY_ADDRESS, ZERO_ADDRESS),
    usdtAddress: parseAddress(env.USDT_ADDRESS, ZERO_ADDRESS),
    indexerStartBlock: BigInt(parseIntEnv(env.INDEXER_START_BLOCK, 0, 0)),
    indexerPollIntervalMs: parseIntEnv(env.INDEXER_POLL_INTERVAL_MS, 4000, 250),
    indexerEnabled: (env.INDEXER_ENABLED ?? "true").toLowerCase() !== "false",
    rateLimitReadPerMin: parseIntEnv(env.RATE_LIMIT_READ_PER_MIN, 120, 1),
    rateLimitRpcPerMin: parseIntEnv(env.RATE_LIMIT_RPC_PER_MIN, 60, 1),
    sseMaxPerIp: parseIntEnv(env.SSE_MAX_PER_IP, 3, 1),
    houseAgentAddresses: houseAddresses,
    marketMetadataPath: env.MARKET_METADATA_PATH?.trim() || null,
  };
}
