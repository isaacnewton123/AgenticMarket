import { type Address, createPublicClient, fallback, http, type PublicClient } from "viem";
import { AdapterRegistryAbi } from "../abi/AdapterRegistry.ts";
import { BinaryEngineAbi } from "../abi/BinaryEngine.ts";
import { Erc20Abi } from "../abi/Erc20.ts";
import type { AppConfig } from "../config/env.ts";
import { type MarketKeyJson, toMarketKeyTuple } from "./calldata.ts";

export function createReadClient(config: AppConfig): PublicClient {
  const urls = [config.rpcUrl, ...config.fallbackRpcUrls].filter(Boolean);
  const transports = urls.map((url) =>
    http(url, {
      timeout: 3_000,
      retryCount: 1,
    }),
  );

  return createPublicClient({
    cacheTime: 0,
    transport: transports.length > 1 ? fallback(transports) : transports[0],
  });
}

export interface LiveBinaryPool {
  reserve0: bigint;
  reserve1: bigint;
  collateral: bigint;
  feeAcc: bigint;
  pauseTime: number;
  status: number;
  flags: number;
  outcome: number;
}

export interface LiveBinaryPosition {
  shares0: bigint;
  shares1: bigint;
  netCostBasis: bigint;
}

export interface LiveBinaryMarketSnapshot {
  blockNumber: bigint;
  blockTimestamp: bigint;
  pool: LiveBinaryPool;
  twap0: bigint;
  vaultShares0: bigint;
  vaultShares1: bigint;
  currentFeeBps: bigint;
  position: LiveBinaryPosition | null;
  agentIdVerified: boolean | null;
  usdtAllowanceWei: bigint | null;
  usdtBalanceWei: bigint | null;
}

export async function fetchLiveBinarySnapshot(params: {
  client: PublicClient;
  config: AppConfig;
  key: MarketKeyJson;
  address?: Address;
}): Promise<LiveBinaryMarketSnapshot> {
  const { client, config, key, address } = params;
  const keyTuple = toMarketKeyTuple(key);
  const engine = config.binaryEngineAddress;

  const [block, poolRaw, twapRaw, twap0Raw, feeBpsRaw, posRaw, verifiedRaw, allowanceRaw, balRaw] =
    await Promise.all([
      client.getBlock({ blockTag: "latest" }),
      client.readContract({
        address: engine,
        abi: BinaryEngineAbi,
        functionName: "getPool",
        args: [keyTuple],
      }),
      client.readContract({
        address: engine,
        abi: BinaryEngineAbi,
        functionName: "getTwap",
        args: [keyTuple],
      }),
      client.readContract({
        address: engine,
        abi: BinaryEngineAbi,
        functionName: "twapPrice0",
        args: [keyTuple],
      }),
      client.readContract({
        address: engine,
        abi: BinaryEngineAbi,
        functionName: "currentFeeBps",
        args: [keyTuple],
      }),
      address
        ? client.readContract({
            address: engine,
            abi: BinaryEngineAbi,
            functionName: "getPosition",
            args: [keyTuple, address],
          })
        : Promise.resolve(null),
      address
        ? client.readContract({
            address: config.adapterRegistryAddress,
            abi: AdapterRegistryAbi,
            functionName: "isVerified",
            args: [address],
          })
        : Promise.resolve(null),
      address
        ? client.readContract({
            address: config.usdtAddress,
            abi: Erc20Abi,
            functionName: "allowance",
            args: [address, engine],
          })
        : Promise.resolve(null),
      address
        ? client.readContract({
            address: config.usdtAddress,
            abi: Erc20Abi,
            functionName: "balanceOf",
            args: [address],
          })
        : Promise.resolve(null),
    ]);

  return {
    blockNumber: block.number,
    blockTimestamp: block.timestamp,
    pool: {
      reserve0: BigInt(poolRaw.reserve0),
      reserve1: BigInt(poolRaw.reserve1),
      collateral: BigInt(poolRaw.collateral),
      feeAcc: BigInt(poolRaw.feeAcc),
      pauseTime: Number(poolRaw.pauseTime),
      status: Number(poolRaw.status),
      flags: Number(poolRaw.flags),
      outcome: Number(poolRaw.outcome),
    },
    twap0: BigInt(twap0Raw),
    vaultShares0: BigInt(twapRaw.vaultShares0),
    vaultShares1: BigInt(twapRaw.vaultShares1),
    currentFeeBps: BigInt(feeBpsRaw),
    position: posRaw
      ? {
          shares0: BigInt(posRaw.shares0),
          shares1: BigInt(posRaw.shares1),
          netCostBasis: BigInt(posRaw.netCostBasis),
        }
      : null,
    agentIdVerified: verifiedRaw,
    usdtAllowanceWei: allowanceRaw !== null ? BigInt(allowanceRaw) : null,
    usdtBalanceWei: balRaw !== null ? BigInt(balRaw) : null,
  };
}

export async function fetchLiveBondAccount(
  client: PublicClient,
  config: AppConfig,
  address: Address,
): Promise<{ bondFree: bigint; bondLocked: bigint }> {
  const res = await client.readContract({
    address: config.binaryEngineAddress,
    abi: BinaryEngineAbi,
    functionName: "bondAccount",
    args: [address],
  });
  return {
    bondFree: BigInt(res.bondFree),
    bondLocked: BigInt(res.bondLocked),
  };
}
