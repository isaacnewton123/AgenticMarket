import type { Keypair } from "@solana/web3.js";
import {
  buildPauseInstruction,
  decodeConfigAccount,
  deriveConfigPda,
  PAUSE_EXPIRY_SEC,
} from "../../../app/src/solana/program.ts";
import type { WorkerConfig } from "../config/env.ts";
import type { FetchFn } from "../lib/llm-client.ts";
import type { SolanaRpcPool } from "../lib/rpc-pool.ts";
import { checkGlobalSolvency, dispatchAlerts } from "./solvency-watcher.ts";

export type GuardianActionStatus =
  | "healthy"
  | "paused_tx_sent"
  | "dry_run_would_pause"
  | "already_paused"
  | "not_initialized";

export interface GuardianTickResult {
  status: GuardianActionStatus;
  dryRun: boolean;
  triggerCodes: string[];
  allAlertCodes: string[];
  signature: string | null;
  slot: number;
}

const GUARDIAN_PAUSE_TRIGGERS = new Set(["INV1_SOLVENCY_DEFICIT", "MARKET_LEDGER_DRIFT"]);

/**
 * P4 Automated Guardian Loop:
 * Inspects global solvency over `publicRpcPool`. Issues global `pause(None)` exclusively
 * through `privateRpcPool` ONLY when `INV1_SOLVENCY_DEFICIT` or `MARKET_LEDGER_DRIFT` occurs.
 * Exits (`sell`, `redeem`, `redeem_void`) remain permanently open on-chain.
 */
export async function runGuardianTick(params: {
  publicRpcPool: SolanaRpcPool;
  privateRpcPool: SolanaRpcPool | null;
  config: WorkerConfig;
  guardianKeypair: Keypair | null;
  nowSec?: number;
  dryRun?: boolean;
  overrideVaultTokenUnits?: bigint;
  confirmDelayMs?: number;
  driftRetryDelayMs?: number;
  fetchImpl?: FetchFn;
}): Promise<GuardianTickResult> {
  const dryRun = Boolean(params.dryRun);
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const confirmDelayMs =
    params.confirmDelayMs ?? (params.publicRpcPool.connections.length > 0 ? 2_500 : 15);

  const runCheck = () =>
    checkGlobalSolvency({
      rpcPool: params.publicRpcPool,
      programId: params.config.programId,
      usdcMint: params.config.usdcMint,
      minKeeperSolLamports: params.config.minKeeperSolLamports,
      minResolverSolLamports: params.config.minResolverSolLamports,
      minResolverUsdcUnits: params.config.minResolverUsdcUnits,
      activeFloatUnits: params.config.activeFloatUnits,
      overrideVaultTokenUnits: params.overrideVaultTokenUnits,
      driftRetryDelayMs: params.driftRetryDelayMs,
      nowSec,
      fetchImpl: params.fetchImpl,
    });

  let report = await runCheck();

  if (!report.configInitialized) {
    return {
      status: "not_initialized",
      dryRun,
      triggerCodes: [],
      allAlertCodes: [],
      signature: null,
      slot: report.slot,
    };
  }

  let allAlertCodes = report.alerts.map((a) => a.code);
  let triggerAlerts = report.alerts.filter((a) => GUARDIAN_PAUSE_TRIGGERS.has(a.code));
  let triggerCodes = triggerAlerts.map((a) => a.code);

  if (triggerAlerts.length === 0) {
    return {
      status: "healthy",
      dryRun,
      triggerCodes,
      allAlertCodes,
      signature: null,
      slot: report.slot,
    };
  }

  // Two-step confirmation gate: wait cleanly across multiple Solana slots (~2.5s on live RPC)
  // and re-verify before ever broadcasting global pause(None), preventing false pauses if an
  // upstream RPC replica had getProgramAccounts slightly lagging behind Config/Vault.
  if (confirmDelayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, confirmDelayMs));
  }
  const previousSlot = report.slot;
  const previousTriggerCodes = [...triggerCodes];
  report = await runCheck();
  if (!report.configInitialized) {
    return {
      status: "not_initialized",
      dryRun,
      triggerCodes: [],
      allAlertCodes: [],
      signature: null,
      slot: report.slot,
    };
  }
  allAlertCodes = report.alerts.map((a) => a.code);
  triggerAlerts = report.alerts.filter((a) => GUARDIAN_PAUSE_TRIGGERS.has(a.code));
  triggerCodes = triggerAlerts.map((a) => a.code);

  if (triggerAlerts.length === 0) {
    console.warn(
      JSON.stringify({
        type: "GUARDIAN_TRANSIENT_DRIFT_CLEARED",
        previousTriggerCodes,
        slotBefore: previousSlot,
        slotAfter: report.slot,
      }),
    );
    return {
      status: "healthy",
      dryRun,
      triggerCodes: [],
      allAlertCodes,
      signature: null,
      slot: report.slot,
    };
  }

  const configPda = deriveConfigPda(params.config.programId).toBase58();
  const cfgInfo = await params.publicRpcPool.getAccountInfo(configPda);
  if (!cfgInfo) {
    return {
      status: "not_initialized",
      dryRun,
      triggerCodes,
      allAlertCodes,
      signature: null,
      slot: report.slot,
    };
  }

  const decodedCfg = decodeConfigAccount(configPda, cfgInfo.data);
  const alreadyPaused = decodedCfg.paused && nowSec < decodedCfg.pausedAt + PAUSE_EXPIRY_SEC;
  if (alreadyPaused) {
    console.log(
      JSON.stringify({
        type: "GUARDIAN_ALREADY_PAUSED",
        pausedAt: decodedCfg.pausedAt,
        triggerCodes,
      }),
    );
    return {
      status: "already_paused",
      dryRun,
      triggerCodes,
      allAlertCodes,
      signature: null,
      slot: report.slot,
    };
  }

  await dispatchAlerts(triggerAlerts, params.config.alertWebhookUrl, params.fetchImpl);

  const signerPubkey =
    params.guardianKeypair?.publicKey.toBase58() ?? decodedCfg.guardian ?? decodedCfg.authority;
  const { spec } = buildPauseInstruction({
    programId: params.config.programId,
    authority: signerPubkey,
    marketPda: null,
  });

  if (dryRun) {
    console.log(
      JSON.stringify({
        type: "GUARDIAN_DRY_RUN_PAUSE",
        signerPubkey,
        triggerCodes,
        slot: report.slot,
      }),
    );
    return {
      status: "dry_run_would_pause",
      dryRun: true,
      triggerCodes,
      allAlertCodes,
      signature: null,
      slot: report.slot,
    };
  }

  if (!params.guardianKeypair) {
    throw new Error("GUARDIAN_KEYPAIR (or AUTHORITY_KEYPAIR) is required to submit pause().");
  }
  if (!params.privateRpcPool) {
    throw new Error("Guardian refuses to broadcast pause() without PRIVATE_RPC_URL.");
  }

  const res = await params.privateRpcPool.sendSpecs([spec], [params.guardianKeypair]);
  console.error(
    JSON.stringify({
      type: "GUARDIAN_PAUSE_EXECUTED",
      signature: res.signature,
      signerPubkey,
      triggerCodes,
      slot: report.slot,
    }),
  );

  return {
    status: "paused_tx_sent",
    dryRun: false,
    triggerCodes,
    allAlertCodes,
    signature: res.signature,
    slot: report.slot,
  };
}
