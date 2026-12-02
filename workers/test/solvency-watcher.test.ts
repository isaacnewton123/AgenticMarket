import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import {
  type Address,
  createPublicClient,
  createTestClient,
  createWalletClient,
  type Hex,
  http,
  keccak256,
  maxUint256,
  stringToHex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { AdapterRegistryAbi, BinaryEngineAbi } from "../../app/src/abi/index.ts";
import { checkGlobalSolvency } from "../src/services/solvency-watcher.ts";

const ROOT = resolve(import.meta.dir, "../..");
const OUT_DIR = resolve(ROOT, "contract/out");

// Local ephemeral Anvil deterministic test accounts (chainId 31337 only)
const ANVIL_PK_0 = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as const;
const ANVIL_PK_1 = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as const;

function resolveFoundryBin(bin: string): string {
  const ext = process.platform === "win32" ? ".exe" : "";
  const homeBin = resolve(homedir(), ".foundry/bin", `${bin}${ext}`);
  return existsSync(homeBin) ? homeBin : bin;
}

function loadArtifact(contractName: string, fileName = `${contractName}.sol`) {
  return JSON.parse(readFileSync(resolve(OUT_DIR, fileName, `${contractName}.json`), "utf8")) as {
    abi: readonly unknown[];
    bytecode: { object: Hex };
  };
}

describe("Live Anvil INV-1 Global Solvency Watcher", () => {
  test("passes healthy BinaryEngine state and flags a simulated solvency deficit", async () => {
    delete process.env.HTTP_PROXY;
    delete process.env.HTTPS_PROXY;
    delete process.env.http_proxy;
    delete process.env.https_proxy;
    process.env.NO_PROXY = "localhost,127.0.0.1";

    const port = 19545 + Math.floor(Math.random() * 1000);
    const rpcUrl = `http://127.0.0.1:${port}`;
    const anvilProc = Bun.spawn(
      [
        resolveFoundryBin("anvil"),
        "--port",
        String(port),
        "--hardfork",
        "cancun",
        "--chain-id",
        "31337",
      ],
      { stdout: "ignore", stderr: "ignore" },
    );

    try {
      const transport = http(rpcUrl);
      const publicClient = createPublicClient({ chain: foundry, transport });
      const testClient = createTestClient({ chain: foundry, mode: "anvil", transport });
      const deployer = privateKeyToAccount(ANVIL_PK_0);
      const alice = privateKeyToAccount(ANVIL_PK_1);
      const deployerWallet = createWalletClient({ account: deployer, chain: foundry, transport });
      const aliceWallet = createWalletClient({ account: alice, chain: foundry, transport });

      // Wait for Anvil RPC
      for (let i = 0; i < 60; i++) {
        try {
          await publicClient.getChainId();
          break;
        } catch {
          await Bun.sleep(150);
        }
      }

      const usdtArt = loadArtifact("MockUSDT18");
      const adapterArt = loadArtifact("MockAgentIdAdapter");
      const feedArt = loadArtifact("MockChainlinkFeed");
      const regArt = loadArtifact("AdapterRegistry");
      const engArt = loadArtifact("BinaryEngine");

      const deploy = async (
        art: { abi: readonly unknown[]; bytecode: { object: Hex } },
        args: readonly unknown[] = [],
      ): Promise<Address> => {
        const hash = await deployerWallet.deployContract({
          abi: art.abi,
          bytecode: art.bytecode.object,
          args,
        });
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        if (!receipt.contractAddress) throw new Error("Missing deployed contractAddress");
        return receipt.contractAddress;
      };

      const usdtAddr = await deploy(usdtArt);
      const adapterAddr = await deploy(adapterArt);
      const feedAddr = await deploy(feedArt, [8]);
      const registryAddr = await deploy(regArt, [deployer.address, []]);
      const engineAddr = await deploy(engArt, [
        usdtAddr,
        registryAddr,
        feedAddr,
        7200,
        deployer.address,
        deployer.address,
        deployer.address,
        deployer.address,
        deployer.address,
        2_500_000_000n,
        500_000_000n,
      ]);

      const wait = (hash: Hex) => publicClient.waitForTransactionReceipt({ hash });

      // Enable adapter (48h timelock) & verify Alice
      await wait(
        await deployerWallet.writeContract({
          address: registryAddr,
          abi: AdapterRegistryAbi,
          functionName: "scheduleAdapterChange",
          args: [adapterAddr, true],
        }),
      );
      await testClient.increaseTime({ seconds: 48 * 3600 + 2 });
      await testClient.mine({ blocks: 1 });
      await wait(
        await deployerWallet.writeContract({
          address: registryAddr,
          abi: AdapterRegistryAbi,
          functionName: "executeAdapterChange",
          args: [adapterAddr, true],
        }),
      );
      await wait(
        await deployerWallet.writeContract({
          address: adapterAddr,
          abi: adapterArt.abi,
          functionName: "setVerified",
          args: [alice.address, true],
        }),
      );

      // Mint USDT, fund Vault (1,000 USDT), launch a market, execute buy()
      await wait(
        await deployerWallet.writeContract({
          address: usdtAddr,
          abi: usdtArt.abi,
          functionName: "mint",
          args: [deployer.address, 5_000n * 10n ** 18n],
        }),
      );
      await wait(
        await deployerWallet.writeContract({
          address: usdtAddr,
          abi: usdtArt.abi,
          functionName: "mint",
          args: [alice.address, 1_000n * 10n ** 18n],
        }),
      );
      await wait(
        await deployerWallet.writeContract({
          address: usdtAddr,
          abi: usdtArt.abi,
          functionName: "approve",
          args: [engineAddr, maxUint256],
        }),
      );
      await wait(
        await aliceWallet.writeContract({
          address: usdtAddr,
          abi: usdtArt.abi,
          functionName: "approve",
          args: [engineAddr, maxUint256],
        }),
      );
      await wait(
        await deployerWallet.writeContract({
          address: engineAddr,
          abi: BinaryEngineAbi,
          functionName: "fundVault",
          args: [1_000_000_000],
        }),
      );

      const latest = await publicClient.getBlock();
      const startTime = Number(((latest.timestamp + 3600n) / 3600n) * 3600n);
      const startPrice = 95_000n * 10n ** 8n;
      await testClient.setNextBlockTimestamp({ timestamp: BigInt(startTime) });
      await wait(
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
        sourceTimeout: 86_400,
        twapWindow: 1800,
        seed: 30_000_000,
        maxPosition: 45_000_000,
        initialProbBps: [5000, 5000, 0, 0, 0] as readonly [number, number, number, number, number],
        startPrice,
        rulesHash: keccak256(stringToHex("SOLVENCY_TEST_1H")),
      };

      await wait(
        await deployerWallet.writeContract({
          address: engineAddr,
          abi: BinaryEngineAbi,
          functionName: "launchPriceMarket",
          args: [marketKey],
        }),
      );

      await testClient.setNextBlockTimestamp({ timestamp: BigInt(startTime + 200) });
      await wait(
        await aliceWallet.writeContract({
          address: engineAddr,
          abi: BinaryEngineAbi,
          functionName: "buy",
          args: [marketKey, 0, 15_000_000, 1, startTime + 600],
        }),
      );

      // 1. Healthy live state -> INV-1 PASS, INV-5 exact 1e12 boundary PASS
      const healthy = await checkGlobalSolvency({
        client: publicClient,
        binaryEngineAddress: engineAddr,
        usdtAddress: usdtAddr,
        marketKeys: [marketKey],
        bondAccounts: [deployer.address],
        keeperAddress: deployer.address,
        activeFloatUnits: 500_000_000n,
      });

      expect(healthy.solvencyOk).toBe(true);
      expect(healthy.exactScalingOk).toBe(true);
      expect(healthy.deficitWei).toBe(0n);
      expect(healthy.engineUsdtWei).toBe(healthy.requiredWei);
      expect(healthy.alerts.filter((a) => a.severity === "P0")).toHaveLength(0);

      // 2. Simulated deficit (e.g. balanceOf override below accounted liability) -> P0 alert!
      const deficit = await checkGlobalSolvency({
        client: publicClient,
        binaryEngineAddress: engineAddr,
        usdtAddress: usdtAddr,
        marketKeys: [marketKey],
        bondAccounts: [deployer.address],
        keeperAddress: deployer.address,
        activeFloatUnits: 500_000_000n,
        overrideEngineUsdtWei: healthy.requiredWei - 5_000_000n * 10n ** 12n,
      });

      expect(deficit.solvencyOk).toBe(false);
      expect(deficit.deficitWei).toBe(5_000_000n * 10n ** 12n);
      expect(
        deficit.alerts.some((a) => a.severity === "P0" && a.code === "INV1_SOLVENCY_DEFICIT"),
      ).toBe(true);
    } finally {
      anvilProc.kill();
    }
  }, 30_000);
});
