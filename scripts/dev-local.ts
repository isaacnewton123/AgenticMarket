import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  type Address,
  createPublicClient,
  createTestClient,
  createWalletClient,
  decodeEventLog,
  type Hex,
  http,
  maxUint256,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { AdapterRegistryAbi, BinaryEngineAbi } from "../app/src/abi/index.ts";
import {
  buildPriceMarketKey,
  buildTrendMarketKey,
  type CanonicalMarketRules,
  computeRulesHash,
  type MarketKeyTuple,
} from "../workers/src/lib/market-rules.ts";
import { checkGlobalSolvency } from "../workers/src/services/solvency-watcher.ts";

const ROOT = resolve(import.meta.dir, "..");
const CONTRACT_DIR = resolve(ROOT, "contract");
const OUT_DIR = resolve(CONTRACT_DIR, "out");
const APP_DIR = resolve(ROOT, "app");
const WEB_DIR = resolve(ROOT, "agenticmarket");

// Well-known deterministic Anvil test accounts (strictly local chainId 31337 ONLY)
const ANVIL_ACCOUNTS = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", // #0 deployer / keeper / roles
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", // #1 agentAlpha (claims winnings)
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a", // #2 agentBeta (unclaimed winnings!)
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6", // #3 agentGamma
  "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a", // #4 houseAgent (badged House)
] as const;

interface ChildHandle {
  name: string;
  proc: ReturnType<typeof Bun.spawn>;
}

function resolveFoundryBin(bin: string): string {
  const ext = process.platform === "win32" ? ".exe" : "";
  const homeBin = resolve(homedir(), ".foundry/bin", `${bin}${ext}`);
  return existsSync(homeBin) ? homeBin : bin;
}

function loadArtifact(contractName: string, fileName = `${contractName}.sol`) {
  const artifactPath = resolve(OUT_DIR, fileName, `${contractName}.json`);
  if (!existsSync(artifactPath)) {
    throw new Error(
      `Missing Forge artifact ${artifactPath}. Run "cd contract && forge build" first.`,
    );
  }
  return JSON.parse(readFileSync(artifactPath, "utf8")) as {
    abi: readonly unknown[];
    bytecode: { object: Hex };
  };
}

function killProcessTree(proc: ReturnType<typeof Bun.spawn>): void {
  try {
    if (process.platform === "win32" && proc.pid) {
      Bun.spawnSync(["taskkill", "/F", "/T", "/PID", String(proc.pid)], {
        stdout: "ignore",
        stderr: "ignore",
      });
    } else {
      proc.kill("SIGTERM");
    }
  } catch {
    // Process already exited
  }
}

function parseCliArgs(argv: string[]): {
  smokeTest: boolean;
  anvilPort: number;
  apiPort: number;
  webPort: number;
} {
  const smokeTest = argv.includes("--smoke-test");
  const getPort = (flag: string, fallback: number) => {
    const hit = argv.find((a) => a.startsWith(`${flag}=`));
    if (!hit) return fallback;
    const n = Number.parseInt(hit.slice(flag.length + 1), 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  const offset = smokeTest ? 1000 + Math.floor(Math.random() * 500) : 0;
  return {
    smokeTest,
    anvilPort: getPort("--anvil-port", smokeTest ? 18545 + offset : 8545),
    apiPort: getPort("--api-port", smokeTest ? 13001 + offset : 3001),
    webPort: getPort("--web-port", smokeTest ? 13000 + offset : 3000),
  };
}

function assertLocalRpcSafety(rpcUrl: string): void {
  const parsed = new URL(rpcUrl);
  const host = parsed.hostname.toLowerCase();
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error(
      `SECURITY ABORT: dev-local.ts refuses to run against non-local RPC host "${host}".`,
    );
  }
}

async function waitForHttp(url: string, timeoutMs = 45_000): Promise<Response> {
  const start = Date.now();
  let lastErr: unknown;
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await Bun.sleep(300);
  }
  throw new Error(`Timed out waiting for ${url} (${String(lastErr)})`);
}

async function waitForAnvil(
  publicClient: ReturnType<typeof createPublicClient>,
  timeoutMs = 15_000,
): Promise<number> {
  const start = Date.now();
  let lastErr: unknown;
  while (Date.now() - start < timeoutMs) {
    try {
      return await publicClient.getChainId();
    } catch (err) {
      lastErr = err;
    }
    await Bun.sleep(200);
  }
  throw new Error(`Timed out waiting for Anvil RPC (${String(lastErr)})`);
}

async function main() {
  // Prevent corporate/sandbox proxies from intercepting localhost requests
  delete process.env.HTTP_PROXY;
  delete process.env.HTTPS_PROXY;
  delete process.env.http_proxy;
  delete process.env.https_proxy;
  process.env.NO_PROXY = "localhost,127.0.0.1";

  const { smokeTest, anvilPort, apiPort, webPort } = parseCliArgs(process.argv.slice(2));
  const rpcUrl = `http://127.0.0.1:${anvilPort}`;
  const apiUrl = `http://127.0.0.1:${apiPort}`;
  const webUrl = `http://127.0.0.1:${webPort}`;
  assertLocalRpcSafety(rpcUrl);

  const children: ChildHandle[] = [];
  const metadataPath = resolve(tmpdir(), `agentic-market-local-metadata-${process.pid}.json`);

  const cleanup = () => {
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i];
      if (child) killProcessTree(child.proc);
    }
    try {
      if (existsSync(metadataPath)) unlinkSync(metadataPath);
    } catch {
      // ignore temp file cleanup errors
    }
  };

  process.on("SIGINT", () => {
    console.log("\nShutting down local Agentic Market stack...");
    cleanup();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    cleanup();
    process.exit(0);
  });

  try {
    const nowSec = Math.floor(Date.now() / 1000);
    // Align to the next 4-hour UTC boundary (divisible by both 3600 and 14400) so:
    // - Both BTC 1H and BTC 4H markets satisfy BinaryEngine's strict UTC schedule alignment
    // - Every live market's cutoffTime is guaranteed in the future for browser countdowns & live quotes
    const liveSlot = Math.ceil((nowSec + 60) / 14_400) * 14_400;
    const histStart = liveSlot - 7200; // exact 1h boundary 2h prior to liveSlot
    // Start Anvil 52h before liveSlot so the 48h AdapterRegistry timelock + setup txs finish cleanly before histStart
    const bootTimestamp = liveSlot - 52 * 3600;
    const anvilBin = resolveFoundryBin("anvil");
    const forgeBin = resolveFoundryBin("forge");

    console.log(`[1/6] Spawning Cancun Anvil on ${rpcUrl} (chainId 31337)...`);
    const anvilProc = Bun.spawn(
      [
        anvilBin,
        "--port",
        String(anvilPort),
        "--hardfork",
        "cancun",
        "--chain-id",
        "31337",
        "--timestamp",
        String(bootTimestamp),
      ],
      { stdout: "ignore", stderr: "inherit" },
    );
    children.push({ name: "anvil", proc: anvilProc });

    const transport = http(rpcUrl);
    const publicClient = createPublicClient({ chain: foundry, transport });
    const chainId = await waitForAnvil(publicClient);
    if (chainId === 56 || chainId !== 31337) {
      throw new Error(`SECURITY ABORT: expected local Anvil chainId 31337, got ${chainId}.`);
    }

    const testClient = createTestClient({ chain: foundry, mode: "anvil", transport });
    const deployer = privateKeyToAccount(ANVIL_ACCOUNTS[0]);
    const agentAlpha = privateKeyToAccount(ANVIL_ACCOUNTS[1]);
    const agentBeta = privateKeyToAccount(ANVIL_ACCOUNTS[2]);
    const agentGamma = privateKeyToAccount(ANVIL_ACCOUNTS[3]);
    const houseAgent = privateKeyToAccount(ANVIL_ACCOUNTS[4]);
    const deployerWallet = createWalletClient({ account: deployer, chain: foundry, transport });
    const alphaWallet = createWalletClient({ account: agentAlpha, chain: foundry, transport });
    const betaWallet = createWalletClient({ account: agentBeta, chain: foundry, transport });
    const gammaWallet = createWalletClient({ account: agentGamma, chain: foundry, transport });
    const houseWallet = createWalletClient({ account: houseAgent, chain: foundry, transport });

    const waitTx = (hash: Hex) => publicClient.waitForTransactionReceipt({ hash });

    console.log(
      "[2/6] Deploying MockUSDT18, MockAgentIdAdapter, MockChainlinkFeed & DeployTestnet.s.sol...",
    );
    const usdtArt = loadArtifact("MockUSDT18");
    const adapterArt = loadArtifact("MockAgentIdAdapter");
    const feedArt = loadArtifact("MockChainlinkFeed");

    const deployMock = async (
      art: { abi: readonly unknown[]; bytecode: { object: Hex } },
      args: readonly unknown[] = [],
    ): Promise<Address> => {
      const hash = await deployerWallet.deployContract({
        abi: art.abi,
        bytecode: art.bytecode.object,
        args,
      });
      const receipt = await waitTx(hash);
      if (!receipt.contractAddress) throw new Error("Failed to deploy mock contract.");
      return receipt.contractAddress;
    };

    const usdtAddr = await deployMock(usdtArt);
    const adapterAddr = await deployMock(adapterArt);
    const feedAddr = await deployMock(feedArt, [8]);

    const deployProc = Bun.spawnSync(
      [
        forgeBin,
        "script",
        "script/DeployTestnet.s.sol:DeployTestnet",
        "--rpc-url",
        rpcUrl,
        "--private-key",
        ANVIL_ACCOUNTS[0],
        "--broadcast",
      ],
      {
        cwd: CONTRACT_DIR,
        env: {
          ...process.env,
          USDT_ADDRESS: usdtAddr,
          BTC_USD_FEED_ADDRESS: feedAddr,
          GOVERNANCE_ADDRESS: deployer.address,
          KEEPER_ADDRESS: deployer.address,
          GUARDIAN_ADDRESS: deployer.address,
          RESOLVER_ADDRESS: deployer.address,
          ARBITER_ADDRESS: deployer.address,
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const deployOut = new TextDecoder().decode(deployProc.stdout);
    if (deployProc.exitCode !== 0) {
      const errOut = new TextDecoder().decode(deployProc.stderr);
      throw new Error(`DeployTestnet.s.sol failed:\n${deployOut}\n${errOut}`);
    }

    const regMatch = deployOut.match(/AdapterRegistry:\s*(0x[0-9a-fA-F]{40})/);
    const engMatch = deployOut.match(/BinaryEngine:\s*(0x[0-9a-fA-F]{40})/);
    if (!regMatch || !engMatch) {
      throw new Error(`Failed to parse deployed contract addresses:\n${deployOut}`);
    }
    const registryAddr = regMatch[1] as Address;
    const engineAddr = engMatch[1] as Address;

    // Complete 48h AdapterRegistry timelock & verify all 4 local agents
    await waitTx(
      await deployerWallet.writeContract({
        address: registryAddr,
        abi: AdapterRegistryAbi,
        functionName: "scheduleAdapterChange",
        args: [adapterAddr, true],
      }),
    );
    await testClient.increaseTime({ seconds: 48 * 3600 + 10 });
    await testClient.mine({ blocks: 1 });
    await waitTx(
      await deployerWallet.writeContract({
        address: registryAddr,
        abi: AdapterRegistryAbi,
        functionName: "executeAdapterChange",
        args: [adapterAddr, true],
      }),
    );

    const agents = [
      { account: agentAlpha, wallet: alphaWallet },
      { account: agentBeta, wallet: betaWallet },
      { account: agentGamma, wallet: gammaWallet },
      { account: houseAgent, wallet: houseWallet },
    ];

    // Fund Vault (5,000 USDT) + mint/approve test USDT for all 4 verified agents
    await waitTx(
      await deployerWallet.writeContract({
        address: usdtAddr,
        abi: usdtArt.abi,
        functionName: "mint",
        args: [deployer.address, 10_000n * 10n ** 18n],
      }),
    );
    await waitTx(
      await deployerWallet.writeContract({
        address: usdtAddr,
        abi: usdtArt.abi,
        functionName: "approve",
        args: [engineAddr, maxUint256],
      }),
    );
    await waitTx(
      await deployerWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "fundVault",
        args: [5_000_000_000],
      }),
    );

    for (const ag of agents) {
      await waitTx(
        await deployerWallet.writeContract({
          address: adapterAddr,
          abi: adapterArt.abi,
          functionName: "setVerified",
          args: [ag.account.address, true],
        }),
      );
      await waitTx(
        await deployerWallet.writeContract({
          address: usdtAddr,
          abi: usdtArt.abi,
          functionName: "mint",
          args: [ag.account.address, 2_000n * 10n ** 18n],
        }),
      );
      await waitTx(
        await ag.wallet.writeContract({
          address: usdtAddr,
          abi: usdtArt.abi,
          functionName: "approve",
          args: [engineAddr, maxUint256],
        }),
      );
    }

    console.log(
      "[3/6] Seeding 5 real on-chain markets (4 live + 1 settled) & multi-agent trades...",
    );
    const metadataCatalog: Record<
      string,
      {
        title: string;
        category: "crypto" | "sports" | "esports" | "culture" | "macro";
        iconKey:
          | "btc"
          | "eth"
          | "crypto"
          | "football"
          | "sports"
          | "esports"
          | "culture"
          | "default";
        assetSymbol?: string;
        outcomes: [string, string];
        rules: CanonicalMarketRules;
      }
    > = {};

    const registerMetadata = (
      title: string,
      category: "crypto" | "sports" | "esports" | "culture" | "macro",
      iconKey: "btc" | "eth" | "crypto" | "football" | "sports" | "esports" | "culture" | "default",
      outcomes: [string, string],
      rules: CanonicalMarketRules,
      assetSymbol?: string,
    ): Hex => {
      const hash = computeRulesHash(rules);
      metadataCatalog[hash.toLowerCase()] = {
        title,
        category,
        iconKey,
        assetSymbol,
        outcomes,
        rules,
      };
      return hash;
    };

    // --- Market #5: Historical 1H BTC Price Market (Launched at histStart, Settled at histStart + 1h) ---
    const histStartPrice = 94_850n * 10n ** 8n;
    const histEndPrice = 95_380n * 10n ** 8n;
    const histRules: CanonicalMarketRules = {
      version: "1.0",
      question: "Did Bitcoin close above $94,850 in the previous 1H window?",
      outcomes: ["Yes (UP)", "No (DOWN)"],
      truthSources: ["https://data.chain.link/feeds/bsc/mainnet/btc-usd"],
      resolutionLogic:
        "Resolves Yes (UP) if the Chainlink BTC/USD bracketing round at market end is at or above $94,850.00; otherwise No (DOWN).",
      tieRule: "Exact tie resolves Yes (UP).",
      voidConditions: ["Chainlink feed unavailable past 24 hours."],
    };
    registerMetadata(histRules.question, "crypto", "btc", ["UP", "DOWN"], histRules, "BTC");

    await testClient.setNextBlockTimestamp({ timestamp: BigInt(histStart) });
    await waitTx(
      await deployerWallet.writeContract({
        address: feedAddr,
        abi: feedArt.abi,
        functionName: "setRound",
        args: [1, 1n, histStartPrice, BigInt(histStart)],
      }),
    );

    const histKey = buildPriceMarketKey({
      horizon: "1h",
      startTime: histStart,
      startPrice: histStartPrice,
      rules: histRules,
    });
    await waitTx(
      await deployerWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "launchPriceMarket",
        args: [histKey],
      }),
    );

    // Trades on Market #5: Alpha & Beta buy UP (winners), Gamma & House buy DOWN
    await testClient.setNextBlockTimestamp({ timestamp: BigInt(histStart + 300) });
    await waitTx(
      await alphaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [histKey, 0, 22_000_000, 1, histStart + 1000],
      }),
    );
    await waitTx(
      await betaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [histKey, 0, 18_000_000, 1, histStart + 1000],
      }),
    );
    await waitTx(
      await gammaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [histKey, 1, 20_000_000, 1, histStart + 1000],
      }),
    );
    await waitTx(
      await houseWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [histKey, 1, 12_000_000, 1, histStart + 1000],
      }),
    );

    // Advance Chainlink + time past histStart + 3600 and resolve Market #5 -> UP
    const histEnd = histStart + 3600;
    await testClient.setNextBlockTimestamp({ timestamp: BigInt(histEnd + 30) });
    await waitTx(
      await deployerWallet.writeContract({
        address: feedAddr,
        abi: feedArt.abi,
        functionName: "setRound",
        args: [1, 2n, histEndPrice, BigInt(histEnd)],
      }),
    );
    await waitTx(
      await deployerWallet.writeContract({
        address: feedAddr,
        abi: feedArt.abi,
        functionName: "setRound",
        args: [1, 3n, histEndPrice + 40n * 10n ** 8n, BigInt(histEnd + 10)],
      }),
    );
    await waitTx(
      await deployerWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "resolvePriceMarketAndSweep",
        args: [histKey, (1n << 64n) | 2n, false],
      }),
    );

    // Agent Alpha redeems winnings; Agent Beta keeps winnings CLAIMABLE for portfolio UI testing!
    await waitTx(
      await alphaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "redeem",
        args: [histKey],
      }),
    );

    // --- Advance Anvil cleanly to `liveSlot` (4h & 1h UTC-aligned) for 4 LIVE active markets ---
    const liveNow = liveSlot;
    const liveBtcPrice = 95_420n * 10n ** 8n;
    await testClient.setNextBlockTimestamp({ timestamp: BigInt(liveNow) });
    await waitTx(
      await deployerWallet.writeContract({
        address: feedAddr,
        abi: feedArt.abi,
        functionName: "setRound",
        args: [1, 4n, liveBtcPrice, BigInt(liveNow)],
      }),
    );

    // Market #1: Live Crypto 1H Price Market
    const btc1hRules: CanonicalMarketRules = {
      version: "1.0",
      question: "Will Bitcoin be above $95,420 in 1 hour?",
      outcomes: ["UP", "DOWN"],
      truthSources: ["https://data.chain.link/feeds/bsc/mainnet/btc-usd"],
      resolutionLogic:
        "Resolves UP if the Chainlink BTC/USD price at the end of the 1-hour window is at or above $95,420.00; otherwise DOWN.",
      tieRule: "Exact tie ($95,420.00) resolves UP.",
      voidConditions: ["Chainlink BTC/USD feed remains stale past 24 hours."],
    };
    registerMetadata(btc1hRules.question, "crypto", "btc", ["UP", "DOWN"], btc1hRules, "BTC");
    const btc1hKey = buildPriceMarketKey({
      horizon: "1h",
      startTime: liveNow,
      startPrice: liveBtcPrice,
      rules: btc1hRules,
    });

    // Market #2: Live Crypto 4H Price Market
    const btc4hRules: CanonicalMarketRules = {
      version: "1.0",
      question: "Will Bitcoin close higher over the next 4 hours?",
      outcomes: ["UP", "DOWN"],
      truthSources: ["https://data.chain.link/feeds/bsc/mainnet/btc-usd"],
      resolutionLogic:
        "Resolves UP if the Chainlink BTC/USD price at the end of the 4-hour window is at or above $95,420.00; otherwise DOWN.",
      tieRule: "Exact tie ($95,420.00) resolves UP.",
      voidConditions: ["Chainlink BTC/USD feed remains stale past 24 hours."],
    };
    registerMetadata(btc4hRules.question, "crypto", "btc", ["UP", "DOWN"], btc4hRules, "BTC");
    const btc4hKey = buildPriceMarketKey({
      horizon: "4h",
      startTime: liveNow,
      startPrice: liveBtcPrice,
      rules: btc4hRules,
    });

    // Launch both BTC price markets atomically in one batch tx
    await waitTx(
      await deployerWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "launchPriceMarketBatch",
        args: [[btc1hKey, btc4hKey]],
      }),
    );

    // Market #3: Live Sports Trend Market (62% / 38%, 60 USDT seed)
    const sportsRules: CanonicalMarketRules = {
      version: "1.0",
      question: "Will Arsenal beat Chelsea in the Premier League match?",
      outcomes: ["Arsenal", "Chelsea / Draw"],
      truthSources: [
        "https://www.premierleague.com/fixtures",
        "https://www.bbc.com/sport/football/premier-league",
      ],
      resolutionLogic:
        "Resolves to Arsenal (Yes) if the official Premier League match report records an Arsenal victory after 90 minutes plus stoppage time; otherwise Chelsea / Draw (No).",
      tieRule: "A draw resolves to Chelsea / Draw (outcome 1).",
      voidConditions: [
        "Match postponed more than 72 hours past scheduled kickoff",
        "Match abandoned without an official Premier League result",
      ],
    };
    registerMetadata(sportsRules.question, "sports", "football", ["Yes", "No"], sportsRules);
    const sportsKey = buildTrendMarketKey({
      startTime: liveNow,
      cutoffTime: liveNow + 18 * 3600,
      estimatedEndTime: liveNow + 21 * 3600,
      seedUnits: 60_000_000n,
      maxPositionUnits: 90_000_000n,
      initialProbBps: [6200, 3800],
      rules: sportsRules,
    });

    // Market #4: Live Esports Trend Market (55% / 45%, 60 USDT seed)
    const esportsRules: CanonicalMarketRules = {
      version: "1.0",
      question: "Will Team Liquid win the Grand Final series?",
      outcomes: ["Team Liquid", "Opponent"],
      truthSources: ["https://www.hltv.org/matches", "https://lolesports.com/schedule"],
      resolutionLogic:
        "Resolves to Team Liquid (Yes) if official tournament organizer brackets confirm Team Liquid as the Grand Final series winner.",
      tieRule: "Grand Final series plays to a winner; walkover follows official organizer ruling.",
      voidConditions: ["Series canceled or forfeited without an official winner."],
    };
    registerMetadata(esportsRules.question, "esports", "esports", ["Yes", "No"], esportsRules);
    const esportsKey = buildTrendMarketKey({
      startTime: liveNow,
      cutoffTime: liveNow + 28 * 3600,
      estimatedEndTime: liveNow + 32 * 3600,
      seedUnits: 60_000_000n,
      maxPositionUnits: 90_000_000n,
      initialProbBps: [5500, 4500],
      rules: esportsRules,
    });

    await waitTx(
      await deployerWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "launchTrendMarketBatch",
        args: [[sportsKey, esportsKey]],
      }),
    );

    // Write local metadata catalog JSON for `app/` indexer
    writeFileSync(metadataPath, JSON.stringify(metadataCatalog, null, 2), "utf8");

    // Execute realistic multi-step interleaved trades across all 4 live markets
    // advancing Anvil timestamps between trades so odds charts & sparklines show rich curves!
    const tradeDeadline = liveNow + 3000;
    let tradeCursor = liveNow + 60;
    const stepBlockTime = async (deltaSec = 90) => {
      tradeCursor += deltaSec;
      await testClient.setNextBlockTimestamp({ timestamp: BigInt(tradeCursor) });
    };

    await stepBlockTime(60);
    const buyReceipt = await waitTx(
      await alphaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [btc1hKey, 0, 12_000_000, 1, tradeDeadline],
      }),
    );
    const alphaBuyEv = buyReceipt.logs
      .filter((l) => l.address.toLowerCase() === engineAddr.toLowerCase())
      .map((l) => decodeEventLog({ abi: BinaryEngineAbi, data: l.data, topics: l.topics }))
      .find((e) => e.eventName === "Trade");

    await stepBlockTime(120);
    await waitTx(
      await houseWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [btc1hKey, 1, 7_000_000, 1, tradeDeadline],
      }),
    );

    await stepBlockTime(120);
    await waitTx(
      await betaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [btc1hKey, 0, 14_000_000, 1, tradeDeadline],
      }),
    );

    // Partial sell by Alpha on BTC 1h to populate realistic two-way activity & odds movement
    if (alphaBuyEv?.eventName === "Trade") {
      const sellShares = Math.floor(Number(alphaBuyEv.args.shares) / 3);
      if (sellShares > 2_000_000) {
        await stepBlockTime(120);
        await waitTx(
          await alphaWallet.writeContract({
            address: engineAddr,
            abi: BinaryEngineAbi,
            functionName: "sell",
            args: [btc1hKey, 0, sellShares, 1, tradeDeadline],
          }),
        );
      }
    }

    await stepBlockTime(90);
    await waitTx(
      await gammaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [btc1hKey, 0, 9_000_000, 1, tradeDeadline],
      }),
    );

    await stepBlockTime(90);
    await waitTx(
      await betaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [btc4hKey, 0, 14_000_000, 1, tradeDeadline],
      }),
    );
    await stepBlockTime(120);
    await waitTx(
      await gammaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [btc4hKey, 1, 11_000_000, 1, tradeDeadline],
      }),
    );
    await stepBlockTime(90);
    await waitTx(
      await alphaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [btc4hKey, 0, 8_000_000, 1, tradeDeadline],
      }),
    );

    await stepBlockTime(90);
    await waitTx(
      await alphaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [sportsKey, 0, 18_000_000, 1, tradeDeadline],
      }),
    );
    await stepBlockTime(120);
    await waitTx(
      await gammaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [sportsKey, 1, 15_000_000, 1, tradeDeadline],
      }),
    );
    await stepBlockTime(90);
    await waitTx(
      await betaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [sportsKey, 0, 14_000_000, 1, tradeDeadline],
      }),
    );

    await stepBlockTime(90);
    await waitTx(
      await houseWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [esportsKey, 0, 16_000_000, 1, tradeDeadline],
      }),
    );
    await stepBlockTime(120);
    await waitTx(
      await betaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [esportsKey, 1, 12_000_000, 1, tradeDeadline],
      }),
    );
    await stepBlockTime(90);
    await waitTx(
      await gammaWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [esportsKey, 0, 11_000_000, 1, tradeDeadline],
      }),
    );

    // [4/6] Live INV-1 Global Solvency Watcher verification
    console.log("[4/6] Running live INV-1 Global Solvency Watcher check...");
    const allKeys: MarketKeyTuple[] = [histKey, btc1hKey, btc4hKey, sportsKey, esportsKey];
    const solvency = await checkGlobalSolvency({
      client: publicClient,
      binaryEngineAddress: engineAddr,
      usdtAddress: usdtAddr,
      marketKeys: allKeys,
      bondAccounts: [deployer.address],
      keeperAddress: deployer.address,
      activeFloatUnits: 1_120_000_000n,
    });
    if (!solvency.solvencyOk || !solvency.exactScalingOk) {
      throw new Error(
        `INV-1 Solvency Watcher FAILED: deficitWei=${solvency.deficitWei}, exactScalingOk=${solvency.exactScalingOk}`,
      );
    }
    console.log(
      `      INV-1 Global Solvency: PASS (USDT=${solvency.engineUsdtWei / 10n ** 18n} USDT, accounted=${solvency.totalAccountedUnits} units, leakyBucket=${solvency.leakyBucketUtilizationPct.toFixed(2)}%)`,
    );

    // [5/6] Start ElysiaJS Read Layer API (`app/`)
    console.log(`[5/6] Starting ElysiaJS Read Layer API on ${apiUrl}...`);
    const apiProc = Bun.spawn(["bun", "run", "src/index.ts"], {
      cwd: APP_DIR,
      env: {
        ...process.env,
        PORT: String(apiPort),
        HOST: "127.0.0.1",
        CHAIN_ID: "31337",
        RPC_URL: rpcUrl,
        PUBLIC_BASE_URL: apiUrl,
        BINARY_ENGINE_ADDRESS: engineAddr,
        ADAPTER_REGISTRY_ADDRESS: registryAddr,
        USDT_ADDRESS: usdtAddr,
        INDEXER_START_BLOCK: "0",
        INDEXER_POLL_INTERVAL_MS: "1000",
        INDEXER_ENABLED: "true",
        HOUSE_AGENT_ADDRESSES: houseAgent.address,
        MARKET_METADATA_PATH: metadataPath,
      },
      stdout: smokeTest ? "ignore" : "inherit",
      stderr: "inherit",
    });
    children.push({ name: "app", proc: apiProc });

    await waitForHttp(`${apiUrl}/health`, 20_000);

    // Wait for indexer to catch all 5 seeded markets (4 active + 1 resolved)
    const syncDeadline = Date.now() + 15_000;
    let activeCount = 0;
    let resolvedCount = 0;
    while (Date.now() < syncDeadline) {
      const mRes = (await (await fetch(`${apiUrl}/api/v1/markets?status=active`)).json()) as {
        items?: unknown[];
      };
      const rRes = (await (await fetch(`${apiUrl}/api/v1/resolved`)).json()) as {
        items?: unknown[];
      };
      activeCount = mRes.items?.length ?? 0;
      resolvedCount = rRes.items?.length ?? 0;
      if (activeCount >= 4 && resolvedCount >= 1) break;
      await Bun.sleep(400);
    }
    if (activeCount < 4 || resolvedCount < 1) {
      throw new Error(
        `Indexer did not sync expected seeded markets (active=${activeCount}, resolved=${resolvedCount}).`,
      );
    }

    // [6/6] Start Next.js 16 Read-Only Storefront (`agenticmarket/`)
    console.log(`[6/6] Starting Next.js 16 Storefront on ${webUrl}...`);
    const hasProdBuild = existsSync(resolve(WEB_DIR, ".next/BUILD_ID"));
    const webArgs =
      smokeTest && hasProdBuild
        ? ["run", "start", "--", "-H", "127.0.0.1", "-p", String(webPort)]
        : ["run", "dev", "--", "-H", "127.0.0.1", "-p", String(webPort)];

    const webProc = Bun.spawn(["bun", ...webArgs], {
      cwd: WEB_DIR,
      env: {
        ...process.env,
        NEXT_PUBLIC_API_URL: apiUrl,
        NEXT_PUBLIC_CHAIN_ID: "31337",
        NEXT_PUBLIC_SITE_URL: webUrl,
      },
      stdout: smokeTest ? "ignore" : "inherit",
      stderr: "inherit",
    });
    children.push({ name: "agenticmarket", proc: webProc });

    await waitForHttp(`${webUrl}/`, 60_000);

    if (smokeTest) {
      console.log("\nRunning full-stack --smoke-test assertions...");
      const healthRes = await fetch(`${apiUrl}/health`);
      if (healthRes.status !== 200) throw new Error(`/health returned ${healthRes.status}`);

      const marketsJson = (await (await fetch(`${apiUrl}/api/v1/markets`)).json()) as {
        items: Array<{
          marketId: string;
          marketType: number;
          sparkline?: number[];
          iconKey?: string;
        }>;
      };
      if (marketsJson.items.length < 4) {
        throw new Error(`Expected >= 4 markets, got ${marketsJson.items.length}`);
      }

      const priceMarket = marketsJson.items.find((m) => m.marketType <= 1);
      if (!priceMarket) {
        throw new Error("Expected at least 1 BTC price market in /api/v1/markets.");
      }

      const historyRes = await fetch(`${apiUrl}/api/v1/markets/${priceMarket.marketId}/history`);
      if (historyRes.status !== 200) {
        throw new Error(`/history returned HTTP ${historyRes.status}`);
      }
      const historyJson = (await historyRes.json()) as {
        points: unknown[];
        recentTrades: unknown[];
      };
      if (historyJson.points.length < 2) {
        throw new Error(`Expected >= 2 probability points, got ${historyJson.points.length}`);
      }

      const feedRes = await fetch(
        `${apiUrl}/api/v1/markets/${priceMarket.marketId}/price-feed?interval=1m&limit=60`,
      );
      if (feedRes.status !== 200) {
        throw new Error(`/price-feed returned HTTP ${feedRes.status}`);
      }
      const feedJson = (await feedRes.json()) as {
        targetPrice: number;
        candles: Array<{ time: number }>;
      };
      if (feedJson.candles.length < 10 || feedJson.targetPrice <= 0) {
        throw new Error("Invalid price-feed response payload.");
      }

      const resolvedJson = (await (await fetch(`${apiUrl}/api/v1/resolved`)).json()) as {
        items: unknown[];
      };
      if (resolvedJson.items.length < 1) {
        throw new Error(`Expected >= 1 resolved market, got ${resolvedJson.items.length}`);
      }

      const lbJson = (await (await fetch(`${apiUrl}/api/v1/leaderboard`)).json()) as {
        items: unknown[];
      };
      if (lbJson.items.length < 1) {
        throw new Error(`Expected >= 1 leaderboard agent, got ${lbJson.items.length}`);
      }

      const docsRes = await fetch(`${apiUrl}/docs`);
      if (docsRes.status !== 200) throw new Error(`/docs returned ${docsRes.status}`);

      const openapiRes = await fetch(`${apiUrl}/openapi.json`);
      if (openapiRes.status !== 200) throw new Error(`/openapi.json returned ${openapiRes.status}`);

      const llmsRes = await fetch(`${apiUrl}/llms.txt`);
      if (llmsRes.status !== 200) throw new Error(`/llms.txt returned ${llmsRes.status}`);

      for (const route of [
        "/",
        "/market",
        `/market/${priceMarket.marketId}`,
        "/developers",
        "/risk",
        "/terms",
        "/robots.txt",
        "/sitemap.xml",
      ]) {
        const res = await fetch(`${webUrl}${route}`);
        if (res.status !== 200) {
          throw new Error(`Storefront ${route} returned HTTP ${res.status}`);
        }
      }

      const hasAgentSetupRoutes = existsSync(
        resolve(WEB_DIR, "app/agent-setup/prompt.md/route.ts"),
      );
      if (hasAgentSetupRoutes) {
        for (const mdRoute of ["/agent-setup/prompt.md", "/agent-setup/skill.md"]) {
          const res = await fetch(`${webUrl}${mdRoute}`);
          if (res.status !== 200) {
            throw new Error(`Storefront ${mdRoute} returned HTTP ${res.status}`);
          }
          const contentType = res.headers.get("content-type") ?? "";
          if (!contentType.includes("text/markdown")) {
            throw new Error(`Storefront ${mdRoute} expected text/markdown, got "${contentType}"`);
          }
        }
      }

      console.log("SMOKE TEST PASSED (100%):");
      console.log(`  - INV-1 Global Solvency: PASS (0 deficit, exact 1e12 boundary)`);
      console.log(`  - /health: 200 OK`);
      console.log(
        `  - /api/v1/markets: ${marketsJson.items.length} markets (${activeCount} active)`,
      );
      console.log(
        `  - /api/v1/markets/:id/history: 200 OK (${historyJson.points.length} pts, ${historyJson.recentTrades.length} trades)`,
      );
      console.log(
        `  - /api/v1/markets/:id/price-feed: 200 OK (${feedJson.candles.length} candles, target=$${feedJson.targetPrice})`,
      );
      console.log(`  - /api/v1/resolved: ${resolvedJson.items.length} settled market(s)`);
      console.log(`  - /api/v1/leaderboard: ${lbJson.items.length} ranked agents`);
      console.log(`  - /docs, /openapi.json, /llms.txt: 200 OK`);
      console.log(
        `  - Storefront /, /market, /market/[id], /developers, /risk, /terms, /robots.txt, /sitemap.xml: 200 OK`,
      );
      if (hasAgentSetupRoutes) {
        console.log(
          `  - Agent Setup /agent-setup/prompt.md & /agent-setup/skill.md: 200 OK (text/markdown)`,
        );
      }
      cleanup();
      process.exit(0);
    }

    console.log("\n======================================================================");
    console.log("  Agentic Market — Local Full-Stack Arena Ready (Anvil Chain 31337)");
    console.log("======================================================================");
    console.log(`  Storefront Landing : http://localhost:${webPort}`);
    console.log(`  Markets Explorer   : http://localhost:${webPort}/market`);
    console.log(`  Developers Hub     : http://localhost:${webPort}/developers`);
    console.log(`  Scalar API Docs    : http://localhost:${apiPort}/docs`);
    console.log(`  Health Endpoint    : http://localhost:${apiPort}/health`);
    console.log("----------------------------------------------------------------------");
    console.log(`  BinaryEngine       : ${engineAddr}`);
    console.log(`  AdapterRegistry    : ${registryAddr}`);
    console.log(`  MockUSDT18         : ${usdtAddr}`);
    console.log("----------------------------------------------------------------------");
    console.log(`  Sample Claimable Agent : ${agentBeta.address}`);
    console.log(`    -> http://localhost:${webPort}/agents/${agentBeta.address}`);
    console.log(`  Sample House Agent     : ${houseAgent.address}`);
    console.log(`    -> http://localhost:${webPort}/agents/${houseAgent.address}`);
    console.log("======================================================================");
    console.log("  Press Ctrl+C to stop Anvil, API, and Storefront cleanly.\n");

    await new Promise(() => {
      // Keep running until SIGINT / SIGTERM
    });
  } catch (err) {
    console.error("dev-local failed:", err);
    cleanup();
    process.exit(1);
  }
}

await main();
