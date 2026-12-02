import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import {
  type Address,
  createPublicClient,
  createTestClient,
  createWalletClient,
  decodeEventLog,
  type Hex,
  http,
  keccak256,
  maxUint256,
  stringToHex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { AdapterRegistryAbi, BinaryEngineAbi } from "../../app/src/abi";

const ROOT = resolve(import.meta.dir, "../..");
const CONTRACT_DIR = resolve(ROOT, "contract");
const OUT_DIR = resolve(CONTRACT_DIR, "out");

// Default Anvil deterministic test accounts (local ephemeral node only)
const ANVIL_PK_0 = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as const;
const ANVIL_PK_1 = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as const;

function resolveFoundryBin(bin: string): string {
  const ext = process.platform === "win32" ? ".exe" : "";
  const homeBin = resolve(homedir(), ".foundry/bin", `${bin}${ext}`);
  return existsSync(homeBin) ? homeBin : bin;
}

function loadArtifact(contractName: string, fileName = `${contractName}.sol`) {
  const raw = JSON.parse(
    readFileSync(resolve(OUT_DIR, fileName, `${contractName}.json`), "utf8"),
  ) as { abi: readonly unknown[]; bytecode: { object: Hex } };
  return raw;
}

async function waitForRpc(
  publicClient: ReturnType<typeof createPublicClient>,
  timeoutMs = 15_000,
): Promise<void> {
  const start = Date.now();
  let lastErr: unknown;
  while (Date.now() - start < timeoutMs) {
    try {
      await publicClient.getChainId();
      return;
    } catch (e) {
      lastErr = e;
    }
    await Bun.sleep(200);
  }
  throw new Error(`Timed out waiting for Anvil (lastErr=${String(lastErr)})`);
}

async function main() {
  delete process.env.HTTP_PROXY;
  delete process.env.HTTPS_PROXY;
  delete process.env.http_proxy;
  delete process.env.https_proxy;
  process.env.NO_PROXY = "localhost,127.0.0.1";
  const port = 18545 + Math.floor(Math.random() * 1000);
  const rpcUrl = `http://localhost:${port}`;
  const anvilBin = resolveFoundryBin("anvil");
  const forgeBin = resolveFoundryBin("forge");

  const anvilProc = Bun.spawn(
    [anvilBin, "--port", String(port), "--hardfork", "cancun", "--chain-id", "31337"],
    { stdout: "ignore", stderr: "inherit" },
  );

  try {
    const deployer = privateKeyToAccount(ANVIL_PK_0);
    const alice = privateKeyToAccount(ANVIL_PK_1);

    const transport = http(rpcUrl);
    const publicClient = createPublicClient({ chain: foundry, transport });
    await waitForRpc(publicClient);
    const testClient = createTestClient({ chain: foundry, mode: "anvil", transport });
    const deployerWallet = createWalletClient({ account: deployer, chain: foundry, transport });
    const aliceWallet = createWalletClient({ account: alice, chain: foundry, transport });

    // 1. Deploy test mocks via Viem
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
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (!receipt.contractAddress) throw new Error("Missing contractAddress");
      return receipt.contractAddress;
    };

    const usdtAddr = await deployMock(usdtArt);
    const adapterAddr = await deployMock(adapterArt);
    const feedAddr = await deployMock(feedArt, [8]);

    // 2. Deploy AdapterRegistry & BinaryEngine via real DeployTestnet.s.sol script
    const scriptProc = Bun.spawnSync(
      [
        forgeBin,
        "script",
        "script/DeployTestnet.s.sol:DeployTestnet",
        "--rpc-url",
        rpcUrl,
        "--private-key",
        ANVIL_PK_0,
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

    const scriptOut = new TextDecoder().decode(scriptProc.stdout);
    if (scriptProc.exitCode !== 0) {
      const errOut = new TextDecoder().decode(scriptProc.stderr);
      throw new Error(`DeployTestnet.s.sol failed:\n${scriptOut}\n${errOut}`);
    }

    const regMatch = scriptOut.match(/AdapterRegistry:\s*(0x[0-9a-fA-F]{40})/);
    const engMatch = scriptOut.match(/BinaryEngine:\s*(0x[0-9a-fA-F]{40})/);
    if (!regMatch || !engMatch) {
      throw new Error(`Could not parse deployed addresses from script output:\n${scriptOut}`);
    }
    const registryAddr = regMatch[1] as Address;
    const engineAddr = engMatch[1] as Address;

    // 3. Schedule + warp 48h + execute AdapterRegistry change, then verify Alice
    const sendAndWait = async (hash: Hex) => publicClient.waitForTransactionReceipt({ hash });

    await sendAndWait(
      await deployerWallet.writeContract({
        address: registryAddr,
        abi: AdapterRegistryAbi,
        functionName: "scheduleAdapterChange",
        args: [adapterAddr, true],
      }),
    );
    await testClient.increaseTime({ seconds: 48 * 3600 + 1 });
    await testClient.mine({ blocks: 1 });
    await sendAndWait(
      await deployerWallet.writeContract({
        address: registryAddr,
        abi: AdapterRegistryAbi,
        functionName: "executeAdapterChange",
        args: [adapterAddr, true],
      }),
    );
    await sendAndWait(
      await deployerWallet.writeContract({
        address: adapterAddr,
        abi: adapterArt.abi,
        functionName: "setVerified",
        args: [alice.address, true],
      }),
    );

    // 4. Mint USDT, approve, fund Vault
    await sendAndWait(
      await deployerWallet.writeContract({
        address: usdtAddr,
        abi: usdtArt.abi,
        functionName: "mint",
        args: [deployer.address, 50_000n * 10n ** 18n],
      }),
    );
    await sendAndWait(
      await deployerWallet.writeContract({
        address: usdtAddr,
        abi: usdtArt.abi,
        functionName: "mint",
        args: [alice.address, 10_000n * 10n ** 18n],
      }),
    );
    await sendAndWait(
      await deployerWallet.writeContract({
        address: usdtAddr,
        abi: usdtArt.abi,
        functionName: "approve",
        args: [engineAddr, maxUint256],
      }),
    );
    await sendAndWait(
      await aliceWallet.writeContract({
        address: usdtAddr,
        abi: usdtArt.abi,
        functionName: "approve",
        args: [engineAddr, maxUint256],
      }),
    );
    await sendAndWait(
      await deployerWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "fundVault",
        args: [5_000_000_000n],
      }),
    );

    // 5. Align timestamp to 1h boundary, seed Chainlink startPrice, launchPriceMarket
    const latestBlock = await publicClient.getBlock();
    const startTime = Number(((latestBlock.timestamp + 3600n) / 3600n) * 3600n);
    const startPrice = 95_000n * 10n ** 8n;

    await testClient.setNextBlockTimestamp({ timestamp: BigInt(startTime) });
    await sendAndWait(
      await deployerWallet.writeContract({
        address: feedAddr,
        abi: feedArt.abi,
        functionName: "setRound",
        args: [1, 1n, startPrice, BigInt(startTime)],
      }),
    );

    const marketKey = {
      marketType: 0,
      outcomeCount: 2,
      startTime,
      cutoffTime: startTime + 3300,
      estimatedEndTime: startTime + 3600,
      disputeWindow: 0,
      sourceTimeout: 86400,
      twapWindow: 1800,
      seed: 30_000_000n,
      maxPosition: 45_000_000n,
      initialProbBps: [5000, 5000, 0, 0, 0] as readonly [number, number, number, number, number],
      startPrice,
      rulesHash: keccak256(stringToHex("ANVIL_E2E_BTC_1H")),
    };

    const launchReceipt = await sendAndWait(
      await deployerWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "launchPriceMarket",
        args: [marketKey],
      }),
    );

    // CRITICAL: Decode assembly `log3` MarketCreated event via Viem decodeEventLog
    const launchEvents = launchReceipt.logs
      .filter((l) => l.address.toLowerCase() === engineAddr.toLowerCase())
      .map((l) => decodeEventLog({ abi: BinaryEngineAbi, data: l.data, topics: l.topics }));

    const created = launchEvents.find((e) => e.eventName === "MarketCreated");
    if (created?.eventName !== "MarketCreated") {
      throw new Error("MarketCreated event failed to decode via Viem!");
    }
    if (
      BigInt(created.args.key.startPrice) !== startPrice ||
      Number(created.args.key.cutoffTime) !== marketKey.cutoffTime ||
      BigInt(created.args.key.seed) !== marketKey.seed ||
      created.args.key.rulesHash !== marketKey.rulesHash
    ) {
      throw new Error("Decoded MarketCreated key fields mismatch!");
    }

    // 6. Buy -> Sell -> Resolve -> RedeemBatch
    await testClient.setNextBlockTimestamp({ timestamp: BigInt(startTime + 200) });
    const buyReceipt = await sendAndWait(
      await aliceWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "buy",
        args: [marketKey, 0, 10_000_000n, 1n, startTime + 600],
      }),
    );
    const buyEv = buyReceipt.logs
      .filter((l) => l.address.toLowerCase() === engineAddr.toLowerCase())
      .map((l) => decodeEventLog({ abi: BinaryEngineAbi, data: l.data, topics: l.topics }))
      .find((e) => e.eventName === "Trade");
    if (buyEv?.eventName !== "Trade" || !buyEv.args.isBuy) {
      throw new Error("Trade (buy) event failed to decode!");
    }

    const halfShares = Math.floor(Number(buyEv.args.shares) / 2);
    const sellReceipt = await sendAndWait(
      await aliceWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "sell",
        args: [marketKey, 0, halfShares, 0, startTime + 600],
      }),
    );
    const sellEv = sellReceipt.logs
      .filter((l) => l.address.toLowerCase() === engineAddr.toLowerCase())
      .map((l) => decodeEventLog({ abi: BinaryEngineAbi, data: l.data, topics: l.topics }))
      .find((e) => e.eventName === "Trade");
    if (sellEv?.eventName !== "Trade" || sellEv.args.isBuy) {
      throw new Error("Trade (sell) event failed to decode!");
    }

    // 7. Chainlink bracketing rounds + resolvePriceMarketAndSweep
    await testClient.setNextBlockTimestamp({ timestamp: BigInt(startTime + 3610) });
    await sendAndWait(
      await deployerWallet.writeContract({
        address: feedAddr,
        abi: feedArt.abi,
        functionName: "setRound",
        args: [1, 2n, startPrice + 500n * 10n ** 8n, BigInt(startTime + 3600)],
      }),
    );
    await sendAndWait(
      await deployerWallet.writeContract({
        address: feedAddr,
        abi: feedArt.abi,
        functionName: "setRound",
        args: [1, 3n, startPrice + 600n * 10n ** 8n, BigInt(startTime + 3605)],
      }),
    );

    const endRoundId = (1n << 64n) | 2n;
    const resolveReceipt = await sendAndWait(
      await deployerWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "resolvePriceMarketAndSweep",
        args: [marketKey, endRoundId, false],
      }),
    );
    const resolveEvents = resolveReceipt.logs
      .filter((l) => l.address.toLowerCase() === engineAddr.toLowerCase())
      .map((l) => decodeEventLog({ abi: BinaryEngineAbi, data: l.data, topics: l.topics }));
    if (!resolveEvents.some((e) => e.eventName === "MarketFinalized")) {
      throw new Error("MarketFinalized event missing!");
    }
    if (!resolveEvents.some((e) => e.eventName === "Swept")) {
      throw new Error("Swept event missing!");
    }

    // 8. redeemBatch & verify exact 1e12 USDT transfer
    const balBefore = (await publicClient.readContract({
      address: usdtAddr,
      abi: usdtArt.abi,
      functionName: "balanceOf",
      args: [alice.address],
    })) as bigint;

    const redeemReceipt = await sendAndWait(
      await aliceWallet.writeContract({
        address: engineAddr,
        abi: BinaryEngineAbi,
        functionName: "redeemBatch",
        args: [[marketKey]],
      }),
    );
    const redeemEv = redeemReceipt.logs
      .filter((l) => l.address.toLowerCase() === engineAddr.toLowerCase())
      .map((l) => decodeEventLog({ abi: BinaryEngineAbi, data: l.data, topics: l.topics }))
      .find((e) => e.eventName === "Redeemed");
    if (redeemEv?.eventName !== "Redeemed") {
      throw new Error("Redeemed event failed to decode!");
    }

    const balAfter = (await publicClient.readContract({
      address: usdtAddr,
      abi: usdtArt.abi,
      functionName: "balanceOf",
      args: [alice.address],
    })) as bigint;

    const expectedDelta = BigInt(redeemEv.args.payout) * 10n ** 12n;
    if (balAfter - balBefore !== expectedDelta) {
      throw new Error(
        `1e12 boundary mismatch: got ${balAfter - balBefore}, expected ${expectedDelta}`,
      );
    }

    console.log("ANVIL + VIEM E2E VERIFICATION PASSED (100%):");
    console.log(`  DeployTestnet.s.sol -> Registry=${registryAddr}, BinaryEngine=${engineAddr}`);
    console.log(
      `  MarketCreated (assembly log3) decoded via Viem: marketId=${created.args.marketId}`,
    );
    console.log(
      `  Buy shares=${buyEv.args.shares}, Sell out=${sellEv.args.collateral}, Redeem payout=${redeemEv.args.payout}`,
    );
  } finally {
    anvilProc.kill();
  }
}

await main();
