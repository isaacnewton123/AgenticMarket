import type { Address, PublicClient } from "viem";
import { BinaryEngineAbi } from "../../../app/src/abi/BinaryEngine.ts";
import type { MarketKeyTuple } from "../lib/market-rules.ts";

const WEI_PER_UNIT = 1_000_000_000_000n; // 1e12 (18-dec USDT <-> 6-dec internal)

const Erc20BalanceAbi = [
  {
    type: "function",
    name: "balanceOf",
    inputs: [{ name: "account", type: "address", internalType: "address" }],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
] as const;

export type AlertSeverity = "P0" | "P1" | "WARN";

export interface WatcherAlert {
  severity: AlertSeverity;
  code:
    | "INV1_SOLVENCY_DEFICIT"
    | "INV5_SCALING_DRIFT"
    | "VAULT_BUFFER_LOW"
    | "LEAKY_BUCKET_HIGH"
    | "KEEPER_GAS_LOW";
  message: string;
  details: Record<string, string | number | boolean>;
}

export interface SolvencyReport {
  checkedAtIso: string;
  blockNumber: bigint;
  engineUsdtWei: bigint;
  requiredWei: bigint;
  deficitWei: bigint;
  surplusWei: bigint;
  solvencyOk: boolean;
  exactScalingOk: boolean;
  vaultBalanceUnits: bigint;
  marketLiabilityUnits: bigint;
  bondLiabilityUnits: bigint;
  totalAccountedUnits: bigint;
  leakyBucketUtilizationPct: number;
  keeperGasWei: bigint | null;
  alerts: WatcherAlert[];
}

export interface CheckSolvencyParams {
  client: PublicClient;
  binaryEngineAddress: Address;
  usdtAddress: Address;
  marketKeys: MarketKeyTuple[];
  bondAccounts?: Address[];
  keeperAddress?: Address;
  minKeeperGasWei?: bigint;
  activeFloatUnits?: bigint;
  donatedWei?: bigint;
  /** Test-only hook for simulating a solvency deficit without mutating live chain state. */
  overrideEngineUsdtWei?: bigint;
}

/**
 * Verifies INV-1 (Global Cross-Market Solvency) and INV-5 (Exact 1e12 Boundary Alignment)
 * directly against live on-chain BinaryEngine storage & USDT.balanceOf(BinaryEngine):
 *
 *   totalAccountedUnits = vaultBalance + sum(bondFree + bondLocked) + sum(pool.collateral + pool.feeAcc)
 *   INV-1: (USDT.balanceOf(Engine) - donatedWei) >= totalAccountedUnits * 1e12
 *   INV-5: (USDT.balanceOf(Engine) - donatedWei) % 1e12 == 0
 */
export async function checkGlobalSolvency(params: CheckSolvencyParams): Promise<SolvencyReport> {
  const [blockNumber, vaultState, liveUsdtWei] = await Promise.all([
    params.client.getBlockNumber({ cacheTime: 0 }),
    params.client.readContract({
      address: params.binaryEngineAddress,
      abi: BinaryEngineAbi,
      functionName: "vaultState",
    }),
    params.overrideEngineUsdtWei !== undefined
      ? Promise.resolve(params.overrideEngineUsdtWei)
      : params.client.readContract({
          address: params.usdtAddress,
          abi: Erc20BalanceAbi,
          functionName: "balanceOf",
          args: [params.binaryEngineAddress],
        }),
  ]);

  const vaultBalanceUnits = BigInt(vaultState.vaultBalance);

  // Sum active & unsettled markets: pool.collateral + pool.feeAcc
  let marketLiabilityUnits = 0n;
  const pools = await Promise.all(
    params.marketKeys.map((key) =>
      params.client.readContract({
        address: params.binaryEngineAddress,
        abi: BinaryEngineAbi,
        functionName: "getPool",
        args: [key],
      }),
    ),
  );
  for (const pool of pools) {
    marketLiabilityUnits += BigInt(pool.collateral) + BigInt(pool.feeAcc);
  }

  // Sum tracked bond accounts: bondFree + bondLocked
  let bondLiabilityUnits = 0n;
  const uniqueBondAccounts = [...new Set((params.bondAccounts ?? []).map((a) => a.toLowerCase()))];
  const bonds = await Promise.all(
    uniqueBondAccounts.map((addr) =>
      params.client.readContract({
        address: params.binaryEngineAddress,
        abi: BinaryEngineAbi,
        functionName: "bondAccount",
        args: [addr as Address],
      }),
    ),
  );
  for (const b of bonds) {
    bondLiabilityUnits += BigInt(b.bondFree) + BigInt(b.bondLocked);
  }

  const totalAccountedUnits = vaultBalanceUnits + marketLiabilityUnits + bondLiabilityUnits;
  const requiredWei = totalAccountedUnits * WEI_PER_UNIT;
  const donatedWei = params.donatedWei ?? 0n;
  const protocolUsdtWei = liveUsdtWei >= donatedWei ? liveUsdtWei - donatedWei : 0n;

  const solvencyOk = liveUsdtWei >= donatedWei && protocolUsdtWei >= requiredWei;
  const deficitWei = solvencyOk ? 0n : requiredWei - protocolUsdtWei;
  const surplusWei = solvencyOk ? protocolUsdtWei - requiredWei : 0n;
  const exactScalingOk = protocolUsdtWei % WEI_PER_UNIT === 0n;

  const maxOutflow = BigInt(vaultState.maxOutflowPerWindow);
  const bucketLevel = BigInt(vaultState.bucketLevel);
  const leakyBucketUtilizationPct =
    maxOutflow > 0n ? Number((bucketLevel * 10_000n) / maxOutflow) / 100 : 0;

  let keeperGasWei: bigint | null = null;
  if (params.keeperAddress) {
    keeperGasWei = await params.client.getBalance({ address: params.keeperAddress });
  }

  const alerts: WatcherAlert[] = [];

  if (!solvencyOk) {
    alerts.push({
      severity: "P0",
      code: "INV1_SOLVENCY_DEFICIT",
      message: `CRITICAL INV-1 breach: BinaryEngine USDT balance (${liveUsdtWei}) is below required liability (${requiredWei}) by ${deficitWei} wei.`,
      details: {
        engineUsdtWei: liveUsdtWei.toString(),
        requiredWei: requiredWei.toString(),
        deficitWei: deficitWei.toString(),
      },
    });
  }

  if (!exactScalingOk) {
    alerts.push({
      severity: "WARN",
      code: "INV5_SCALING_DRIFT",
      message: `USDT balance has non-zero 1e12 remainder (${protocolUsdtWei % WEI_PER_UNIT} wei); check for unsolicited direct ERC-20 donation.`,
      details: {
        remainderWei: (protocolUsdtWei % WEI_PER_UNIT).toString(),
      },
    });
  }

  if (leakyBucketUtilizationPct > 70) {
    alerts.push({
      severity: "P1",
      code: "LEAKY_BUCKET_HIGH",
      message: `Vault 7-day Leaky Bucket utilization reached ${leakyBucketUtilizationPct.toFixed(1)}% (> 70% threshold).`,
      details: {
        bucketLevelUnits: bucketLevel.toString(),
        maxOutflowUnits: maxOutflow.toString(),
        utilizationPct: leakyBucketUtilizationPct,
      },
    });
  }

  if (params.activeFloatUnits !== undefined && params.activeFloatUnits > 0n) {
    const minBuffer = (params.activeFloatUnits * 15n) / 10n; // 1.5x Active Float
    if (vaultBalanceUnits < minBuffer) {
      alerts.push({
        severity: "P1",
        code: "VAULT_BUFFER_LOW",
        message: `Vault balance (${vaultBalanceUnits} units) dropped below 1.5x Active Float (${minBuffer} units).`,
        details: {
          vaultBalanceUnits: vaultBalanceUnits.toString(),
          recommendedMinUnits: minBuffer.toString(),
        },
      });
    }
  }

  if (
    keeperGasWei !== null &&
    params.minKeeperGasWei !== undefined &&
    keeperGasWei < params.minKeeperGasWei
  ) {
    alerts.push({
      severity: "P1",
      code: "KEEPER_GAS_LOW",
      message: `Keeper native gas balance (${keeperGasWei} wei) is below minimum threshold (${params.minKeeperGasWei} wei).`,
      details: {
        keeperAddress: params.keeperAddress ?? "",
        keeperGasWei: keeperGasWei.toString(),
        minKeeperGasWei: params.minKeeperGasWei.toString(),
      },
    });
  }

  return {
    checkedAtIso: new Date().toISOString(),
    blockNumber,
    engineUsdtWei: liveUsdtWei,
    requiredWei,
    deficitWei,
    surplusWei,
    solvencyOk,
    exactScalingOk,
    vaultBalanceUnits,
    marketLiabilityUnits,
    bondLiabilityUnits,
    totalAccountedUnits,
    leakyBucketUtilizationPct,
    keeperGasWei,
    alerts,
  };
}

export async function dispatchAlerts(
  alerts: readonly WatcherAlert[],
  webhookUrl: string | null,
): Promise<void> {
  if (alerts.length === 0) return;
  for (const alert of alerts) {
    console.error(JSON.stringify({ type: "AGENTIC_MARKET_ALERT", ...alert }));
  }
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ service: "agentic-market-solvency-watcher", alerts }),
    });
  } catch (err) {
    console.error("Failed to deliver alert webhook:", err);
  }
}
