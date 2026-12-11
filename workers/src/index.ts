import { redactUrlSecrets, sanitizeUrlForLog } from "../../app/src/lib/rpc-resilience.ts";
import { loadWorkerConfig, type WorkerMode } from "./config/env.ts";
import { startWorkerHealthServer, writeWorkerHeartbeat } from "./lib/heartbeat.ts";
import {
  createGuardianPrivatePool,
  createWorkerRpcPool,
  parseSolanaKeypair,
} from "./lib/rpc-pool.ts";
import { runArbiterTick } from "./services/arbiter.ts";
import { runCuratorDraftTick } from "./services/curator-drafter.ts";
import { runResolverTick } from "./services/curator-resolver.ts";
import { PersistentCuratorDraftStore } from "./services/curator-store.ts";
import {
  createRpcFaucetChainAdapter,
  DemoFaucetService,
  startFaucetHttpServer,
} from "./services/faucet.ts";
import { runGuardianTick } from "./services/guardian.ts";
import { runKeeperTick } from "./services/price-engine.ts";
import { checkGlobalSolvency, dispatchAlerts } from "./services/solvency-watcher.ts";

function parseCliArgs(argv: string[]): {
  mode: WorkerMode;
  once: boolean;
  dryRun: boolean;
} {
  let mode: WorkerMode = "watcher";
  let once = false;
  let dryRun = process.env.WORKER_DRY_RUN?.trim().toLowerCase() === "true";

  for (const arg of argv) {
    if (arg.startsWith("--mode=")) {
      const value = arg.slice("--mode=".length) as WorkerMode;
      if (
        value === "keeper" ||
        value === "resolver" ||
        value === "watcher" ||
        value === "guardian" ||
        value === "curator" ||
        value === "faucet" ||
        value === "arbiter"
      ) {
        mode = value;
      } else {
        throw new Error(
          `Unsupported --mode=${value}. Expected keeper|resolver|watcher|guardian|curator|faucet|arbiter.`,
        );
      }
    } else if (arg === "--once") {
      once = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    }
  }
  return { mode, once, dryRun };
}

async function startPollingLoop(params: {
  mode: WorkerMode;
  gitSha: string;
  heartbeatDir: string | null;
  healthPort: number | null;
  once: boolean;
  pollIntervalMs: number;
  tick: () => Promise<void>;
}): Promise<void> {
  const startedAtMs = Date.now();
  const startedAtIso = new Date(startedAtMs).toISOString();
  let lastTickAtSec: number | null = null;
  let lastStatus: "ok" | "error" | "starting" = "starting";
  let lastError: string | null = null;

  const healthServer =
    !params.once && params.healthPort
      ? startWorkerHealthServer({
          port: params.healthPort,
          mode: params.mode,
          gitSha: params.gitSha,
          startedAtMs,
          getState: () => ({ lastTickAtSec, status: lastStatus, lastError }),
        })
      : null;

  const executeTick = async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    try {
      await params.tick();
      lastTickAtSec = nowSec;
      lastStatus = "ok";
      lastError = null;
      writeWorkerHeartbeat(params.heartbeatDir, {
        mode: params.mode,
        pid: process.pid,
        gitSha: params.gitSha,
        startedAtIso,
        lastTickAtSec: nowSec,
        lastTickAtIso: new Date(nowSec * 1000).toISOString(),
        status: "ok",
      });
    } catch (err) {
      const msg = redactUrlSecrets(err instanceof Error ? err.message : String(err));
      lastTickAtSec = nowSec;
      lastStatus = "error";
      lastError = msg;
      writeWorkerHeartbeat(params.heartbeatDir, {
        mode: params.mode,
        pid: process.pid,
        gitSha: params.gitSha,
        startedAtIso,
        lastTickAtSec: nowSec,
        lastTickAtIso: new Date(nowSec * 1000).toISOString(),
        status: "error",
        error: msg,
      });
      throw err;
    }
  };

  if (params.once) {
    try {
      await executeTick();
    } finally {
      healthServer?.stop(true);
    }
    return;
  }

  let inFlight = false;
  const safeTick = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      await executeTick();
    } catch (err) {
      console.error(
        JSON.stringify({
          type: "WORKER_TICK_ERROR",
          mode: params.mode,
          error: redactUrlSecrets(err instanceof Error ? err.message : String(err)),
        }),
      );
    } finally {
      inFlight = false;
    }
  };

  // Stagger initial poll across worker modes so Docker Compose boots don't spike RPC simultaneously
  const modeOffsetMs =
    Array.from(params.mode).reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % 5000;
  if (modeOffsetMs > 250) {
    await new Promise((r) => setTimeout(r, modeOffsetMs));
  }
  await safeTick();
  setInterval(() => {
    void safeTick();
  }, params.pollIntervalMs);
}

async function run() {
  const { mode, once, dryRun } = parseCliArgs(process.argv.slice(2));
  const config = loadWorkerConfig(mode);
  const rpcPool = createWorkerRpcPool(config);

  console.log(
    JSON.stringify({
      type: "WORKER_BOOT",
      mode,
      gitSha: config.gitSha,
      chainId: config.chainId,
      rpcEndpoint: sanitizeUrlForLog(config.rpcUrl),
      fallbackRpcCount: config.fallbackRpcUrls.length,
      programId: config.programId,
      usdcMint: config.usdcMint,
      pythBtcUsdFeed: config.pythBtcUsdFeed,
      pythSolUsdFeed: config.pythSolUsdFeed,
      once,
      dryRun,
    }),
  );

  if (mode === "watcher") {
    const tick = async () => {
      const report = await checkGlobalSolvency({
        rpcPool,
        programId: config.programId,
        usdcMint: config.usdcMint,
        activeFloatUnits: config.activeFloatUnits,
        minKeeperSolLamports: config.minKeeperSolLamports,
        minResolverSolLamports: config.minResolverSolLamports,
        minResolverUsdcUnits: config.minResolverUsdcUnits,
        faucetServiceUrl: config.faucetServiceUrl,
        faucetMinClaimsAlert: config.faucetMinClaimsAlert,
        stuckMarketGraceSec: config.stuckMarketGraceSec,
        workerHeartbeatDir: config.workerHeartbeatDir,
        expectedWorkers: config.watcherExpectedWorkers,
        workerHeartbeatStaleSec: config.workerHeartbeatStaleSec,
      });
      console.log(
        JSON.stringify({
          type: "SOLVENCY_CHECK",
          gitSha: config.gitSha,
          slot: report.slot,
          configInitialized: report.configInitialized,
          solvencyOk: report.solvencyOk,
          exactScalingOk: report.exactScalingOk,
          vaultTokenUnits: report.vaultTokenUnits.toString(),
          vaultBalanceUnits: report.vaultBalanceUnits.toString(),
          openMarketCount: report.openMarketCount,
          leakyBucketUtilizationPct: report.leakyBucketUtilizationPct,
          alertCount: report.alerts.length,
        }),
      );
      await dispatchAlerts(report.alerts, config.alertWebhookUrl);
      if (!report.solvencyOk && once && !dryRun) process.exit(1);
    };

    await startPollingLoop({
      mode,
      gitSha: config.gitSha,
      heartbeatDir: config.workerHeartbeatDir,
      healthPort: config.workerHealthPort,
      once,
      pollIntervalMs: config.pollIntervalMs,
      tick,
    });
    return;
  }

  if (mode === "keeper") {
    const keeperKeypair = config.keeperKeypairRaw
      ? parseSolanaKeypair(config.keeperKeypairRaw)
      : null;
    const authorityKeypair = config.authorityKeypairRaw
      ? parseSolanaKeypair(config.authorityKeypairRaw)
      : keeperKeypair;
    if (!dryRun && !keeperKeypair) {
      throw new Error("KEEPER_KEYPAIR is required in --mode=keeper (unless --dry-run).");
    }

    const tick = async () => {
      const res = await runKeeperTick({
        rpcPool,
        config,
        authorityKeypair,
        keeperKeypair,
        dryRun,
      });
      console.log(JSON.stringify({ type: "KEEPER_TICK", ...res }));
    };

    await startPollingLoop({
      mode,
      gitSha: config.gitSha,
      heartbeatDir: config.workerHeartbeatDir,
      healthPort: config.workerHealthPort,
      once,
      pollIntervalMs: config.pollIntervalMs,
      tick,
    });
    return;
  }

  if (mode === "resolver") {
    const resolverKeypair = config.resolverKeypairRaw
      ? parseSolanaKeypair(config.resolverKeypairRaw)
      : null;
    if (!dryRun && !resolverKeypair) {
      throw new Error("RESOLVER_KEYPAIR is required in --mode=resolver (unless --dry-run).");
    }
    console.log(
      JSON.stringify({
        type: "RESOLVER_READY",
        mode,
        metadataPath: config.marketMetadataPath,
        specsPath: config.curatorSpecsPath,
        llmReady: config.llmTiers.length > 0,
        llmTiersConfigured: config.llmTiers.map((t) => t.name),
      }),
    );

    const tick = async () => {
      const res = await runResolverTick({
        rpcPool,
        config,
        resolverKeypair,
        dryRun,
      });
      console.log(JSON.stringify({ type: "RESOLVER_TICK", ...res }));
    };

    await startPollingLoop({
      mode,
      gitSha: config.gitSha,
      heartbeatDir: config.workerHeartbeatDir,
      healthPort: config.workerHealthPort,
      once,
      pollIntervalMs: config.pollIntervalMs,
      tick,
    });
    return;
  }

  if (mode === "curator") {
    // Security invariant (P3): --mode=curator NEVER loads private keys, NEVER signs,
    // and NEVER auto-launches markets. Approved drafts are launched manually via operator CLI.
    const store = new PersistentCuratorDraftStore(config.curatorDraftsPath);
    console.log(
      JSON.stringify({
        type: "CURATOR_READY",
        mode,
        draftsPath: config.curatorDraftsPath || "(in-memory)",
        draftIntervalSec: config.curatorDraftIntervalSec,
        maxPendingDrafts: config.curatorMaxPendingDrafts,
        maxLlmCallsPerTick: config.curatorMaxLlmCallsPerTick,
        llmTiersConfigured: config.llmTiers.map((t) => t.name),
        pendingDrafts: store.countPending(),
        totalDrafts: store.list().length,
        autoLaunch: false,
      }),
    );

    const tick = async () => {
      const res = await runCuratorDraftTick({
        rpcPool,
        config,
        store,
        dryRun,
      });
      console.log(JSON.stringify({ type: "CURATOR_TICK", ...res }));
    };

    await startPollingLoop({
      mode,
      gitSha: config.gitSha,
      heartbeatDir: config.workerHeartbeatDir,
      healthPort: config.workerHealthPort,
      once,
      pollIntervalMs: config.pollIntervalMs,
      tick,
    });
    return;
  }

  if (mode === "arbiter") {
    const arbiterKeypair = config.arbiterKeypairRaw
      ? parseSolanaKeypair(config.arbiterKeypairRaw)
      : null;
    if (!dryRun && !arbiterKeypair) {
      throw new Error("ARBITER_KEYPAIR is required in --mode=arbiter (unless --dry-run).");
    }
    console.log(
      JSON.stringify({
        type: "ARBITER_READY",
        mode,
        arbiterPubkey: arbiterKeypair?.publicKey.toBase58() ?? "DRY_RUN",
        dryRun,
      }),
    );

    const tick = async () => {
      const res = await runArbiterTick({
        rpcPool,
        config,
        arbiterKeypair,
        dryRun,
      });
      console.log(JSON.stringify({ type: "ARBITER_TICK", ...res }));
    };

    await startPollingLoop({
      mode,
      gitSha: config.gitSha,
      heartbeatDir: config.workerHeartbeatDir,
      healthPort: config.workerHealthPort,
      once,
      pollIntervalMs: config.pollIntervalMs,
      tick,
    });
    return;
  }

  if (mode === "guardian") {
    const raw = config.guardianKeypairRaw ?? config.authorityKeypairRaw;
    if (!dryRun && !raw) {
      throw new Error("GUARDIAN_KEYPAIR is required in --mode=guardian (unless --dry-run).");
    }
    if (!dryRun && !config.privateRpcUrl) {
      throw new Error("PRIVATE_RPC_URL is required in --mode=guardian (unless --dry-run).");
    }
    const guardianKeypair = raw ? parseSolanaKeypair(raw) : null;
    const privateRpcPool = config.privateRpcUrl ? createGuardianPrivatePool(config) : null;
    console.log(
      JSON.stringify({
        type: "GUARDIAN_READY",
        gitSha: config.gitSha,
        guardianPubkey: guardianKeypair?.publicKey.toBase58() ?? "DRY_RUN",
        privateRpcConfigured: Boolean(config.privateRpcUrl),
        fallbackConfigured: Boolean(config.privateRpcFallbackUrl),
        dryRun,
      }),
    );

    const tick = async () => {
      const res = await runGuardianTick({
        publicRpcPool: rpcPool,
        privateRpcPool,
        config,
        guardianKeypair,
        dryRun,
      });
      console.log(JSON.stringify({ type: "GUARDIAN_TICK", gitSha: config.gitSha, ...res }));
    };

    await startPollingLoop({
      mode,
      gitSha: config.gitSha,
      heartbeatDir: config.workerHeartbeatDir,
      healthPort: config.workerHealthPort,
      once,
      pollIntervalMs: config.pollIntervalMs,
      tick,
    });
    return;
  }

  if (mode === "faucet") {
    const faucetKeypair = config.faucetKeypairRaw
      ? parseSolanaKeypair(config.faucetKeypairRaw)
      : null;
    const service = new DemoFaucetService({
      config,
      faucetKeypair,
      chain: createRpcFaucetChainAdapter(rpcPool, config),
    });
    const status = await service.getStatus();
    console.log(
      JSON.stringify({
        type: "FAUCET_READY",
        cluster: status.cluster,
        status: status.status,
        faucetAddress: status.faucetAddress,
        usdcRemainingUnits: status.usdcRemainingUnits,
        solRemainingLamports: status.solRemainingLamports,
      }),
    );
    if (once) {
      service.getLedger().close();
      return;
    }
    const server = startFaucetHttpServer({
      service,
      host: config.faucetHost,
      port: config.faucetPort,
    });
    const nowSec = Math.floor(Date.now() / 1000);
    writeWorkerHeartbeat(config.workerHeartbeatDir, {
      mode,
      pid: process.pid,
      gitSha: config.gitSha,
      startedAtIso: new Date(nowSec * 1000).toISOString(),
      lastTickAtSec: nowSec,
      lastTickAtIso: new Date(nowSec * 1000).toISOString(),
      status: "ok",
    });
    setInterval(
      () => {
        const tickSec = Math.floor(Date.now() / 1000);
        writeWorkerHeartbeat(config.workerHeartbeatDir, {
          mode,
          pid: process.pid,
          gitSha: config.gitSha,
          startedAtIso: new Date(nowSec * 1000).toISOString(),
          lastTickAtSec: tickSec,
          lastTickAtIso: new Date(tickSec * 1000).toISOString(),
          status: "ok",
        });
      },
      Math.max(15_000, config.pollIntervalMs),
    );
    console.log(
      `Agentic Market Devnet Faucet worker listening on http://${server.hostname}:${server.port} (gitSha=${config.gitSha})`,
    );
  }
}

await run();
