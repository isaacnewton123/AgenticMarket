import { privateKeyToAccount } from "viem/accounts";
import { loadWorkerConfig, type WorkerMode } from "./config/env.ts";
import { createWorkerPublicClient, createWorkerWalletClient } from "./lib/rpc-pool.ts";
import { DraftVetoQueue } from "./services/curator-resolver.ts";
import { runPriceEngineLaunchTick } from "./services/price-engine.ts";
import { checkGlobalSolvency, dispatchAlerts } from "./services/solvency-watcher.ts";

function parseMode(argv: string[]): { mode: WorkerMode; once: boolean } {
  let mode: WorkerMode = "watcher";
  let once = false;

  for (const arg of argv) {
    if (arg.startsWith("--mode=")) {
      const value = arg.slice("--mode=".length) as WorkerMode;
      if (
        value === "keeper" ||
        value === "watcher" ||
        value === "guardian" ||
        value === "curator"
      ) {
        mode = value;
      } else {
        throw new Error(`Unsupported --mode=${value}. Expected keeper|watcher|guardian|curator.`);
      }
    } else if (arg === "--once") {
      once = true;
    }
  }
  return { mode, once };
}

async function run() {
  const { mode, once } = parseMode(process.argv.slice(2));
  const config = loadWorkerConfig(mode);
  const publicClient = createWorkerPublicClient(config);

  console.log(
    JSON.stringify({
      type: "WORKER_BOOT",
      mode,
      chainId: config.chainId,
      binaryEngineAddress: config.binaryEngineAddress,
      once,
      deployPipeline: "vps-gha",
    }),
  );

  if (mode === "watcher") {
    const tick = async () => {
      const report = await checkGlobalSolvency({
        client: publicClient,
        binaryEngineAddress: config.binaryEngineAddress,
        usdtAddress: config.usdtAddress,
        marketKeys: [],
        activeFloatUnits: config.activeFloatUnits,
        minKeeperGasWei: config.minKeeperGasWei,
      });
      console.log(
        JSON.stringify({
          type: "SOLVENCY_CHECK",
          blockNumber: report.blockNumber.toString(),
          solvencyOk: report.solvencyOk,
          exactScalingOk: report.exactScalingOk,
          vaultBalanceUnits: report.vaultBalanceUnits.toString(),
          leakyBucketUtilizationPct: report.leakyBucketUtilizationPct,
          alertCount: report.alerts.length,
        }),
      );
      await dispatchAlerts(report.alerts, config.alertWebhookUrl);
      if (!report.solvencyOk && once) process.exit(1);
    };

    await tick();
    if (!once) {
      setInterval(() => void tick(), config.pollIntervalMs);
    }
    return;
  }

  if (mode === "keeper") {
    if (!config.keeperPrivateKey) {
      throw new Error("KEEPER_PRIVATE_KEY is required in --mode=keeper.");
    }
    const walletClient = createWorkerWalletClient(config, config.keeperPrivateKey);
    const tick = async () => {
      const res = await runPriceEngineLaunchTick({
        publicClient,
        walletClient,
        binaryEngineAddress: config.binaryEngineAddress,
        btcUsdFeedAddress: config.btcUsdFeedAddress,
        feedMaxStalenessSec: config.feedMaxStalenessSec,
      });
      console.log(JSON.stringify({ type: "KEEPER_TICK", ...res }));
    };

    await tick();
    if (!once) {
      setInterval(() => void tick(), config.pollIntervalMs);
    }
    return;
  }

  if (mode === "guardian") {
    if (!config.guardianPrivateKey) {
      throw new Error("GUARDIAN_PRIVATE_KEY is required in --mode=guardian.");
    }
    if (!config.privateRpcUrl) {
      throw new Error(
        "PRIVATE_RPC_URL (MEV-protected private RPC) is required in --mode=guardian.",
      );
    }
    const guardianAddress = privateKeyToAccount(config.guardianPrivateKey).address;
    console.log(
      JSON.stringify({
        type: "GUARDIAN_READY",
        guardianAddress,
        privateRpcConfigured: true,
        fallbackConfigured: Boolean(config.privateRpcFallbackUrl),
      }),
    );
    return;
  }

  if (mode === "curator") {
    const queue = new DraftVetoQueue();
    console.log(
      JSON.stringify({
        type: "CURATOR_RESOLVER_READY",
        llmTiersConfigured: config.llmTiers.map((t) => t.name),
        queuedDrafts: queue.list().length,
      }),
    );
  }
}

await run();
