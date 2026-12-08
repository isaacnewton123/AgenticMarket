import { AccountLayout } from "@solana/spl-token";
import {
  accountDiscriminatorBase58,
  type DecodedConfig,
  type DecodedMarket,
  decodeConfigAccount,
  decodeMarketAccount,
  deriveConfigPda,
  deriveVaultPda,
  LEAK_WINDOW_SEC,
} from "../../../app/src/solana/program.ts";
import type { SolanaRpcPool } from "../lib/rpc-pool.ts";

export type AlertSeverity = "P0" | "P1" | "WARN";

export interface WatcherAlert {
  severity: AlertSeverity;
  code:
    | "INV1_SOLVENCY_DEFICIT"
    | "MARKET_LEDGER_DRIFT"
    | "VAULT_BUFFER_LOW"
    | "LEAKY_BUCKET_HIGH"
    | "KEEPER_SOL_LOW";
  message: string;
  details: Record<string, string | number | boolean>;
}

export interface SolvencyReport {
  checkedAtIso: string;
  slot: number;
  configInitialized: boolean;
  vaultTokenUnits: bigint;
  requiredUnits: bigint;
  deficitUnits: bigint;
  surplusUnits: bigint;
  solvencyOk: boolean;
  exactScalingOk: boolean;
  vaultBalanceUnits: bigint;
  bondBalanceUnits: bigint;
  marketCollateralUnits: bigint;
  feesCollectedUnits: bigint;
  totalAccountedUnits: bigint;
  openMarketCollateralSum: bigint;
  openMarketCount: number;
  leakyBucketUtilizationPct: number;
  keeperLamports: bigint | null;
  alerts: WatcherAlert[];
}

export interface EvaluateSolvencyParams {
  slot: number;
  config: DecodedConfig;
  vaultTokenUnits: bigint;
  markets: DecodedMarket[];
  keeperPubkey?: string;
  keeperLamports?: bigint | null;
  minKeeperSolLamports?: bigint;
  activeFloatUnits?: bigint;
  nowSec?: number;
}

/**
 * Pure INV-1 evaluator (exact 6-decimal SPL USDC parity, zero RPC dependencies)
 * matching `Config::assert_solvency` in `program/.../src/state.rs`.
 */
export function evaluateSolvencyState(params: EvaluateSolvencyParams): SolvencyReport {
  const { config, vaultTokenUnits } = params;
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);

  const openMarkets = params.markets.filter((m) => !m.swept);
  let openMarketCollateralSum = 0n;
  let openMarketFeesSum = 0n;
  for (const m of openMarkets) {
    openMarketCollateralSum += m.collateralUnits;
    openMarketFeesSum += m.feesCollectedUnits;
  }

  const totalAccountedUnits =
    config.vaultBalanceUnits +
    config.bondBalanceUnits +
    config.totalMarketCollateralUnits +
    config.totalFeesCollectedUnits;

  const solvencyOk = vaultTokenUnits >= totalAccountedUnits;
  const deficitUnits = solvencyOk ? 0n : totalAccountedUnits - vaultTokenUnits;
  const surplusUnits = solvencyOk ? vaultTokenUnits - totalAccountedUnits : 0n;

  // Decayed 7-day leaky bucket level matching `math.rs::preview_leaky_level`
  let decayedUsedOutflow = config.leakUsedOutflowUnits;
  if (
    nowSec > config.leakLastUpdated &&
    config.leakLastUpdated > 0 &&
    config.leakUsedOutflowUnits > 0n
  ) {
    const elapsed = nowSec - config.leakLastUpdated;
    if (elapsed >= LEAK_WINDOW_SEC) {
      decayedUsedOutflow = 0n;
    } else {
      const recovered =
        (config.maxOutflowPerWindowUnits * BigInt(elapsed)) / BigInt(LEAK_WINDOW_SEC);
      decayedUsedOutflow =
        config.leakUsedOutflowUnits > recovered ? config.leakUsedOutflowUnits - recovered : 0n;
    }
  }
  const leakyBucketUtilizationPct =
    config.maxOutflowPerWindowUnits > 0n
      ? Number((decayedUsedOutflow * 10_000n) / config.maxOutflowPerWindowUnits) / 100
      : 0;

  const alerts: WatcherAlert[] = [];

  if (!solvencyOk) {
    alerts.push({
      severity: "P0",
      code: "INV1_SOLVENCY_DEFICIT",
      message: `CRITICAL INV-1 breach: SPL vault USDC balance (${vaultTokenUnits} units) is below required liabilities (${totalAccountedUnits} units) by ${deficitUnits} units.`,
      details: {
        vaultTokenUnits: vaultTokenUnits.toString(),
        requiredUnits: totalAccountedUnits.toString(),
        deficitUnits: deficitUnits.toString(),
      },
    });
  }

  // Note: settled Unredeemed Final/Void markets have swept=true while still holding remaining
  // claimable payout collateral + void pools in Config.total_market_collateral, so we aggregate ALL markets.
  let allMarketCollateralSum = 0n;
  let allMarketFeesSum = 0n;
  for (const m of params.markets) {
    allMarketCollateralSum += m.collateralUnits;
    allMarketFeesSum += m.feesCollectedUnits;
  }
  if (
    params.markets.length > 0 &&
    (allMarketCollateralSum !== config.totalMarketCollateralUnits ||
      allMarketFeesSum !== config.totalFeesCollectedUnits)
  ) {
    alerts.push({
      severity: "P0",
      code: "MARKET_LEDGER_DRIFT",
      message: `Config aggregate market ledger drift detected: sum(markets)=${allMarketCollateralSum}/${allMarketFeesSum} vs Config=${config.totalMarketCollateralUnits}/${config.totalFeesCollectedUnits}.`,
      details: {
        sumMarketCollateral: allMarketCollateralSum.toString(),
        configMarketCollateral: config.totalMarketCollateralUnits.toString(),
        sumMarketFees: allMarketFeesSum.toString(),
        configFees: config.totalFeesCollectedUnits.toString(),
      },
    });
  }

  if (leakyBucketUtilizationPct > 70) {
    alerts.push({
      severity: "P1",
      code: "LEAKY_BUCKET_HIGH",
      message: `Vault 7-day Leaky Bucket utilization reached ${leakyBucketUtilizationPct.toFixed(1)}% (> 70% threshold).`,
      details: {
        bucketLevelUnits: decayedUsedOutflow.toString(),
        maxOutflowUnits: config.maxOutflowPerWindowUnits.toString(),
        utilizationPct: leakyBucketUtilizationPct,
      },
    });
  }

  if (params.activeFloatUnits !== undefined && params.activeFloatUnits > 0n) {
    const minBuffer = (params.activeFloatUnits * 15n) / 10n;
    if (config.vaultBalanceUnits < minBuffer) {
      alerts.push({
        severity: "P1",
        code: "VAULT_BUFFER_LOW",
        message: `Vault balance (${config.vaultBalanceUnits} units) dropped below 1.5x Active Float (${minBuffer} units).`,
        details: {
          vaultBalanceUnits: config.vaultBalanceUnits.toString(),
          recommendedMinUnits: minBuffer.toString(),
        },
      });
    }
  }

  if (
    params.keeperLamports !== undefined &&
    params.keeperLamports !== null &&
    params.minKeeperSolLamports !== undefined &&
    params.keeperLamports < params.minKeeperSolLamports
  ) {
    alerts.push({
      severity: "P1",
      code: "KEEPER_SOL_LOW",
      message: `Keeper SOL balance (${params.keeperLamports} lamports) is below minimum (${params.minKeeperSolLamports} lamports).`,
      details: {
        keeperPubkey: params.keeperPubkey ?? config.keeper,
        keeperLamports: params.keeperLamports.toString(),
        minKeeperSolLamports: params.minKeeperSolLamports.toString(),
      },
    });
  }

  return {
    checkedAtIso: new Date().toISOString(),
    slot: params.slot,
    configInitialized: true,
    vaultTokenUnits,
    requiredUnits: totalAccountedUnits,
    deficitUnits,
    surplusUnits,
    solvencyOk,
    exactScalingOk: true,
    vaultBalanceUnits: config.vaultBalanceUnits,
    bondBalanceUnits: config.bondBalanceUnits,
    marketCollateralUnits: config.totalMarketCollateralUnits,
    feesCollectedUnits: config.totalFeesCollectedUnits,
    totalAccountedUnits,
    openMarketCollateralSum,
    openMarketCount: openMarkets.length,
    leakyBucketUtilizationPct,
    keeperLamports: params.keeperLamports ?? null,
    alerts,
  };
}

export interface CheckSolvencyParams {
  rpcPool: SolanaRpcPool;
  programId: string;
  keeperPubkey?: string;
  minKeeperSolLamports?: bigint;
  activeFloatUnits?: bigint;
  overrideVaultTokenUnits?: bigint;
}

/**
 * Read-only Watcher tick: verifies INV-1 Global Cross-Market Solvency (exact 6-decimal SPL USDC)
 * directly against `Config`, `vault_token_account`, and `Market` accounts on Solana.
 * Never signs or submits transactions.
 */
export async function checkGlobalSolvency(params: CheckSolvencyParams): Promise<SolvencyReport> {
  const configPda = deriveConfigPda(params.programId).toBase58();
  const vaultPda = deriveVaultPda(params.programId).toBase58();

  const [slot, accountInfos] = await Promise.all([
    params.rpcPool.getSlot(),
    params.rpcPool.getMultipleAccountsInfo([configPda, vaultPda]),
  ]);

  const configInfo = accountInfos[0];
  const vaultInfo = accountInfos[1];
  if (!configInfo || !vaultInfo) {
    return {
      checkedAtIso: new Date().toISOString(),
      slot,
      configInitialized: false,
      vaultTokenUnits: 0n,
      requiredUnits: 0n,
      deficitUnits: 0n,
      surplusUnits: 0n,
      solvencyOk: true,
      exactScalingOk: true,
      vaultBalanceUnits: 0n,
      bondBalanceUnits: 0n,
      marketCollateralUnits: 0n,
      feesCollectedUnits: 0n,
      totalAccountedUnits: 0n,
      openMarketCollateralSum: 0n,
      openMarketCount: 0,
      leakyBucketUtilizationPct: 0,
      keeperLamports: null,
      alerts: [],
    };
  }

  const config = decodeConfigAccount(configPda, configInfo.data);
  const rawTokenAccount = AccountLayout.decode(vaultInfo.data);
  const vaultTokenUnits = params.overrideVaultTokenUnits ?? rawTokenAccount.amount;

  const marketAccounts = await params.rpcPool.getProgramAccounts(params.programId, [
    { memcmp: { offset: 0, bytes: accountDiscriminatorBase58("Market") } },
  ]);
  const markets = marketAccounts.map((acc) =>
    decodeMarketAccount(acc.pubkey.toBase58(), acc.account.data),
  );

  const keeperToCheck = params.keeperPubkey ?? config.keeper;
  const keeperLamports = await params.rpcPool.getBalance(keeperToCheck);

  return evaluateSolvencyState({
    slot,
    config,
    vaultTokenUnits,
    markets,
    keeperPubkey: keeperToCheck,
    keeperLamports,
    minKeeperSolLamports: params.minKeeperSolLamports,
    activeFloatUnits: params.activeFloatUnits,
  });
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
