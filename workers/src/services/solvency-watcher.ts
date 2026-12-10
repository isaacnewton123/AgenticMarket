import { AccountLayout } from "@solana/spl-token";
import {
  accountDiscriminatorBase58,
  type DecodedConfig,
  type DecodedMarket,
  decodeConfigAccount,
  decodeMarketAccount,
  deriveConfigPda,
  deriveUsdcAta,
  deriveVaultPda,
  LEAK_WINDOW_SEC,
} from "../../../app/src/solana/program.ts";
import type { WorkerMode } from "../config/env.ts";
import { readWorkerHeartbeats, type WorkerHeartbeatRecord } from "../lib/heartbeat.ts";
import type { FetchFn } from "../lib/llm-client.ts";
import type { SolanaRpcPool } from "../lib/rpc-pool.ts";

export type AlertSeverity = "P0" | "P1" | "WARN";

export interface WatcherAlert {
  severity: AlertSeverity;
  code:
    | "INV1_SOLVENCY_DEFICIT"
    | "MARKET_LEDGER_DRIFT"
    | "VAULT_BUFFER_LOW"
    | "LEAKY_BUCKET_HIGH"
    | "KEEPER_SOL_LOW"
    | "RESOLVER_SOL_LOW"
    | "RESOLVER_USDC_LOW"
    | "FAUCET_BALANCE_LOW"
    | "MARKET_STUCK"
    | "MARKET_DISPUTED_PENDING_ARBITER"
    | "WORKER_HEARTBEAT_STALE";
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
  resolverPubkey?: string;
  resolverLamports?: bigint | null;
  minResolverSolLamports?: bigint;
  resolverUsdcUnits?: bigint | null;
  minResolverUsdcUnits?: bigint;
  faucetStatus?: {
    status: string;
    walletClaimsCapacity: number | null;
    usdcRemainingUnits?: string | null;
    solRemainingLamports?: string | null;
  } | null;
  faucetMinClaimsAlert?: number;
  stuckMarketGraceSec?: number;
  workerHeartbeats?: Record<string, WorkerHeartbeatRecord>;
  expectedWorkers?: readonly WorkerMode[];
  workerHeartbeatStaleSec?: number;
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
  for (const m of openMarkets) {
    openMarketCollateralSum += m.collateralUnits;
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

  if (
    params.resolverLamports !== undefined &&
    params.resolverLamports !== null &&
    params.minResolverSolLamports !== undefined &&
    params.resolverLamports < params.minResolverSolLamports
  ) {
    alerts.push({
      severity: "P1",
      code: "RESOLVER_SOL_LOW",
      message: `Resolver SOL balance (${params.resolverLamports} lamports) is below minimum (${params.minResolverSolLamports} lamports).`,
      details: {
        resolverPubkey: params.resolverPubkey ?? config.resolver,
        resolverLamports: params.resolverLamports.toString(),
        minResolverSolLamports: params.minResolverSolLamports.toString(),
      },
    });
  }

  if (
    params.resolverUsdcUnits !== undefined &&
    params.resolverUsdcUnits !== null &&
    params.minResolverUsdcUnits !== undefined &&
    params.resolverUsdcUnits < params.minResolverUsdcUnits
  ) {
    alerts.push({
      severity: "P1",
      code: "RESOLVER_USDC_LOW",
      message: `Resolver USDC balance (${params.resolverUsdcUnits} units) is below bond reserve minimum (${params.minResolverUsdcUnits} units).`,
      details: {
        resolverPubkey: params.resolverPubkey ?? config.resolver,
        resolverUsdcUnits: params.resolverUsdcUnits.toString(),
        minResolverUsdcUnits: params.minResolverUsdcUnits.toString(),
      },
    });
  }

  if (params.faucetStatus) {
    const minCap = params.faucetMinClaimsAlert ?? 5;
    const cap = params.faucetStatus.walletClaimsCapacity;
    if (
      params.faucetStatus.status === "empty" ||
      (cap !== null && cap !== undefined && cap <= minCap)
    ) {
      alerts.push({
        severity: cap === 0 || params.faucetStatus.status === "empty" ? "P1" : "WARN",
        code: "FAUCET_BALANCE_LOW",
        message: `Devnet Faucet balance running low (status=${params.faucetStatus.status}, capacity=${cap ?? 0} claims).`,
        details: {
          status: params.faucetStatus.status,
          walletClaimsCapacity: cap ?? 0,
          threshold: minCap,
        },
      });
    }
  }

  const stuckGrace = params.stuckMarketGraceSec ?? 1800;
  for (const m of params.markets) {
    if ((m.state === "Active" || m.state === "Closed") && nowSec > m.endTime + stuckGrace) {
      alerts.push({
        severity: "P1",
        code: "MARKET_STUCK",
        message: `Market ${m.marketId} (${m.kind}, state=${m.state}) appears stuck past endTime + ${stuckGrace}s without proposal.`,
        details: {
          marketId: m.marketId,
          kind: m.kind,
          state: m.state,
          endTime: m.endTime,
          overdueSec: nowSec - m.endTime,
        },
      });
    } else if (
      m.state === "Proposed" &&
      m.disputeDeadline > 0 &&
      nowSec > m.disputeDeadline + stuckGrace
    ) {
      alerts.push({
        severity: "WARN",
        code: "MARKET_STUCK",
        message: `Proposed market ${m.marketId} (${m.kind}) has not been finalized past disputeDeadline + ${stuckGrace}s.`,
        details: {
          marketId: m.marketId,
          kind: m.kind,
          state: m.state,
          disputeDeadline: m.disputeDeadline,
          overdueSec: nowSec - m.disputeDeadline,
        },
      });
    }

    if (m.state === "Disputed" && !m.arbitrated) {
      alerts.push({
        severity: m.kind === "TrendBinary" ? "P1" : "WARN",
        code: "MARKET_DISPUTED_PENDING_ARBITER",
        message: `Disputed ${m.kind} market ${m.marketId} is awaiting arbitration.`,
        details: {
          marketId: m.marketId,
          kind: m.kind,
          disputeTime: m.disputeTime,
          arbiter: m.arbiter,
        },
      });
    }
  }

  if (params.expectedWorkers && params.expectedWorkers.length > 0 && params.workerHeartbeats) {
    const staleThreshold = params.workerHeartbeatStaleSec ?? 300;
    for (const expectedMode of params.expectedWorkers) {
      const hb = params.workerHeartbeats[expectedMode];
      if (!hb) {
        alerts.push({
          severity: "P1",
          code: "WORKER_HEARTBEAT_STALE",
          message: `Expected worker "${expectedMode}" has not recorded a heartbeat yet.`,
          details: { mode: expectedMode, reason: "missing_heartbeat" },
        });
        continue;
      }
      const ageSec = nowSec - hb.lastTickAtSec;
      if (ageSec > staleThreshold) {
        alerts.push({
          severity: "P1",
          code: "WORKER_HEARTBEAT_STALE",
          message: `Worker "${expectedMode}" heartbeat is stale (${ageSec}s old > ${staleThreshold}s threshold).`,
          details: {
            mode: expectedMode,
            ageSec,
            thresholdSec: staleThreshold,
            lastTickAtIso: hb.lastTickAtIso,
          },
        });
      }
    }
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
  usdcMint?: string;
  keeperPubkey?: string;
  minKeeperSolLamports?: bigint;
  resolverPubkey?: string;
  minResolverSolLamports?: bigint;
  minResolverUsdcUnits?: bigint;
  faucetServiceUrl?: string | null;
  faucetMinClaimsAlert?: number;
  stuckMarketGraceSec?: number;
  workerHeartbeatDir?: string | null;
  expectedWorkers?: readonly WorkerMode[];
  workerHeartbeatStaleSec?: number;
  activeFloatUnits?: bigint;
  overrideVaultTokenUnits?: bigint;
  fetchImpl?: FetchFn;
}

/**
 * Read-only Watcher tick: verifies INV-1 Global Cross-Market Solvency (exact 6-decimal SPL USDC)
 * plus P4 operational alerts (resolver balances, faucet capacity, stuck/disputed markets, heartbeats)
 * directly against Solana accounts. Never signs or submits transactions.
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
  const resolverToCheck = params.resolverPubkey ?? config.resolver;
  const resolverAta = deriveUsdcAta(resolverToCheck, params.usdcMint ?? config.usdcMint).toBase58();

  const [keeperLamports, resolverLamports, resolverAtaInfo] = await Promise.all([
    params.rpcPool.getBalance(keeperToCheck),
    resolverToCheck === keeperToCheck
      ? Promise.resolve<bigint | null>(null)
      : params.rpcPool.getBalance(resolverToCheck),
    params.rpcPool.getAccountInfo(resolverAta),
  ]);

  const effectiveResolverLamports =
    resolverToCheck === keeperToCheck ? keeperLamports : resolverLamports;
  const resolverUsdcUnits = resolverAtaInfo
    ? AccountLayout.decode(resolverAtaInfo.data).amount
    : 0n;

  let faucetStatus: EvaluateSolvencyParams["faucetStatus"] = null;
  if (params.faucetServiceUrl) {
    const fetchFn = params.fetchImpl ?? ((input, init) => fetch(input, init));
    try {
      const res = await fetchFn(`${params.faucetServiceUrl}/status`, {
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        faucetStatus = (await res.json()) as EvaluateSolvencyParams["faucetStatus"];
      }
    } catch {
      // Non-fatal if optional faucet probe is unreachable during isolated runs
    }
  }

  const workerHeartbeats =
    params.workerHeartbeatDir && params.expectedWorkers?.length
      ? readWorkerHeartbeats(params.workerHeartbeatDir)
      : undefined;

  return evaluateSolvencyState({
    slot,
    config,
    vaultTokenUnits,
    markets,
    keeperPubkey: keeperToCheck,
    keeperLamports,
    minKeeperSolLamports: params.minKeeperSolLamports,
    resolverPubkey: resolverToCheck,
    resolverLamports: effectiveResolverLamports,
    minResolverSolLamports: params.minResolverSolLamports,
    resolverUsdcUnits,
    minResolverUsdcUnits: params.minResolverUsdcUnits,
    faucetStatus,
    faucetMinClaimsAlert: params.faucetMinClaimsAlert,
    stuckMarketGraceSec: params.stuckMarketGraceSec,
    workerHeartbeats,
    expectedWorkers: params.expectedWorkers,
    workerHeartbeatStaleSec: params.workerHeartbeatStaleSec,
    activeFloatUnits: params.activeFloatUnits,
  });
}

export async function dispatchAlerts(
  alerts: readonly WatcherAlert[],
  webhookUrl: string | null,
  fetchImpl: FetchFn = (input, init) => fetch(input, init),
): Promise<void> {
  if (alerts.length === 0) return;
  for (const alert of alerts) {
    console.error(JSON.stringify({ type: "AGENTIC_MARKET_ALERT", ...alert }));
  }
  if (!webhookUrl) return;
  try {
    await fetchImpl(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ service: "agentic-market-solvency-watcher", alerts }),
    });
  } catch (err) {
    console.error("Failed to deliver alert webhook:", err);
  }
}
