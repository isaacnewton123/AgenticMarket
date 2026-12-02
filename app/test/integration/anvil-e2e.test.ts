import { describe, expect, test } from "bun:test";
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
  stringToHex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { AdapterRegistryAbi } from "../../src/abi/AdapterRegistry.ts";
import { BinaryEngineAbi } from "../../src/abi/BinaryEngine.ts";
import { createApp } from "../../src/app.ts";

const ROOT = resolve(import.meta.dir, "../../..");
const CONTRACT_DIR = resolve(ROOT, "contract");
const OUT_DIR = resolve(CONTRACT_DIR, "out");

// Local ephemeral Anvil deterministic test keys (NEVER used on testnet/mainnet)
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

async function waitForRpc(
  publicClient: ReturnType<typeof createPublicClient>,
  timeoutMs = 15_000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await publicClient.getChainId();
      return;
    } catch {
      await Bun.sleep(150);
    }
  }
  throw new Error("Timed out waiting for local Anvil RPC");
}

describe("Live Anvil (Cancun) + BinaryEngine + ElysiaJS Read Layer E2E", () => {
  test("Index MarketCreated (log3) -> /quote -> /build-approve-tx -> /build-tx (buy & sell exactness) -> resolve -> /build-redeem-batch-tx -> on-chain execution", async () => {
    // Prevent Windows system proxy from intercepting local Anvil RPC
    delete process.env.HTTP_PROXY;
    delete process.env.HTTPS_PROXY;
    delete process.env.http_proxy;
    delete process.env.https_proxy;
    process.env.NO_PROXY = "localhost,127.0.0.1";

    const port = 28545 + Math.floor(Math.random() * 1000);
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

      const usdtArt = loadArtifact("MockUSDT18");
      const adapterArt = loadArtifact("MockAgentIdAdapter");
      const feedArt = loadArtifact("MockChainlinkFeed");

      const sendAndWait = async (hash: Hex) => publicClient.waitForTransactionReceipt({ hash });

      const deployMock = async (
        art: { abi: readonly unknown[]; bytecode: { object: Hex } },
        args: readonly unknown[] = [],
      ): Promise<Address> => {
        const hash = await deployerWallet.deployContract({
          abi: art.abi,
          bytecode: art.bytecode.object,
          args,
        });
        const receipt = await sendAndWait(hash);
        if (!receipt.contractAddress) throw new Error("Missing contractAddress");
        return receipt.contractAddress;
      };

      const usdtAddr = await deployMock(usdtArt);
      const adapterAddr = await deployMock(adapterArt);
      const feedAddr = await deployMock(feedArt, [8]);

      // Deploy real AdapterRegistry & BinaryEngine via DeployTestnet.s.sol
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
      expect(scriptProc.exitCode).toBe(0);

      const registryAddr = scriptOut.match(
        /AdapterRegistry:\s*(0x[0-9a-fA-F]{40})/,
      )?.[1] as Address;
      const engineAddr = scriptOut.match(/BinaryEngine:\s*(0x[0-9a-fA-F]{40})/)?.[1] as Address;
      expect(registryAddr).toBeDefined();
      expect(engineAddr).toBeDefined();

      // Activate adapter after 48h timelock & verify Alice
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

      // Mint USDT & fund Vault (do NOT approve Alice yet — Alice will use /build-approve-tx!)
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
          args: [engineAddr, 50_000n * 10n ** 18n],
        }),
      );
      await sendAndWait(
        await deployerWallet.writeContract({
          address: engineAddr,
          abi: BinaryEngineAbi,
          functionName: "fundVault",
          args: [5_000_000_000],
        }),
      );

      // Launch 1h BTC price market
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
        seed: 30_000_000,
        maxPosition: 45_000_000,
        initialProbBps: [5000, 5000, 0, 0, 0] as readonly [number, number, number, number, number],
        startPrice,
        rulesHash: keccak256(stringToHex("API_ANVIL_E2E_BTC_1H")),
      };

      await sendAndWait(
        await deployerWallet.writeContract({
          address: engineAddr,
          abi: BinaryEngineAbi,
          functionName: "launchPriceMarket",
          args: [marketKey],
        }),
      );

      // Instantiate ElysiaJS Read Layer pointing at live Anvil
      const runtime = createApp({
        config: {
          chainId: 31337,
          rpcUrl,
          binaryEngineAddress: engineAddr,
          adapterRegistryAddress: registryAddr,
          usdtAddress: usdtAddr,
          indexerStartBlock: 0n,
          indexerEnabled: false,
        },
        client: publicClient,
      });

      await runtime.indexer.syncOnce();

      // 1. Verify GET /health & GET /api/v1/markets
      const healthRes = await runtime.app.handle(new Request("http://localhost/health"));
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as { rpcHealthy: boolean; latestBlock: number };
      expect(health.rpcHealthy).toBe(true);
      expect(health.latestBlock).toBeGreaterThan(0);

      const listRes = await runtime.app.handle(
        new Request("http://localhost/api/v1/markets?engine=binary"),
      );
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as { items: Array<{ marketId: Hex }> };
      expect(listJson.items.length).toBe(1);
      const marketId = listJson.items[0]?.marketId;
      if (!marketId) throw new Error("Expected indexed marketId");

      // 2. Verify GET /api/v1/markets/:id
      const detailRes = await runtime.app.handle(
        new Request(`http://localhost/api/v1/markets/${marketId}`),
      );
      expect(detailRes.status).toBe(200);
      const detail = (await detailRes.json()) as {
        marketKey: { seed: string; startPrice: string };
        disclosure: string;
      };
      expect(detail.marketKey.seed).toBe("30000000");
      expect(detail.marketKey.startPrice).toBe(startPrice.toString());
      expect(detail.disclosure).toContain("Unsigned calldata only");

      // 3. Move past 120s opening fee window -> Quote buy BEFORE approval (allowanceOk === false)
      await testClient.setNextBlockTimestamp({ timestamp: BigInt(startTime + 200) });
      await testClient.mine({ blocks: 1 });

      const preApproveQuoteRes = await runtime.app.handle(
        new Request(
          `http://localhost/api/v1/markets/${marketId}/quote?action=buy&side=0&amount=10000000&address=${alice.address}`,
        ),
      );
      expect(preApproveQuoteRes.status).toBe(200);
      expect(preApproveQuoteRes.headers.get("cache-control")).toBe("no-store");
      const preApproveQuote = (await preApproveQuoteRes.json()) as {
        estimatedOutUnits: string;
        feeUnits: string;
        feeBps: number;
        preflight: {
          engineAllowanceOk: boolean;
          agentIdVerified: boolean;
          canExecute: boolean;
          blockingReasons: string[];
        };
      };
      expect(preApproveQuote.feeBps).toBe(100);
      expect(preApproveQuote.preflight.agentIdVerified).toBe(true);
      expect(preApproveQuote.preflight.engineAllowanceOk).toBe(false);
      expect(preApproveQuote.preflight.canExecute).toBe(false);
      expect(preApproveQuote.preflight.blockingReasons).toContain("INSUFFICIENT_ALLOWANCE");

      // 4. Build unsigned USDT approve tx via API and broadcast with Alice's wallet
      const approveTxRes = await runtime.app.handle(
        new Request("http://localhost/api/v1/build-approve-tx?engine=binary&amount=100000000"),
      );
      expect(approveTxRes.status).toBe(200);
      const approveTx = (await approveTxRes.json()) as { to: Address; data: Hex; value: string };
      await sendAndWait(
        await aliceWallet.sendTransaction({
          to: approveTx.to,
          data: approveTx.data,
          value: BigInt(approveTx.value),
        }),
      );

      // 5. Build unsigned BUY tx via API and broadcast with Alice's wallet
      const buyTxRes = await runtime.app.handle(
        new Request(
          `http://localhost/api/v1/markets/${marketId}/build-tx?action=buy&side=0&amount=10000000&slippageBps=100&address=${alice.address}`,
        ),
      );
      expect(buyTxRes.status).toBe(200);
      const buyTx = (await buyTxRes.json()) as {
        to: Address;
        data: Hex;
        value: string;
        summary: { estimatedOutUnits: string; feeUnits: string };
        preflight: { canExecute: boolean; engineAllowanceOk: boolean };
      };
      expect(buyTx.preflight.engineAllowanceOk).toBe(true);
      expect(buyTx.preflight.canExecute).toBe(true);

      const buyReceipt = await sendAndWait(
        await aliceWallet.sendTransaction({
          to: buyTx.to,
          data: buyTx.data,
          value: BigInt(buyTx.value),
        }),
      );
      const buyTradeLog = buyReceipt.logs
        .filter((l) => l.address.toLowerCase() === engineAddr.toLowerCase())
        .map((l) => decodeEventLog({ abi: BinaryEngineAbi, data: l.data, topics: l.topics }))
        .find((e) => e.eventName === "Trade");
      expect(buyTradeLog?.eventName).toBe("Trade");
      if (buyTradeLog?.eventName === "Trade") {
        // UNIT-FOR-UNIT PARITY CHECK: Off-chain /quote === On-chain BinaryEngine.buy()
        expect(BigInt(buyTradeLog.args.shares)).toBe(BigInt(buyTx.summary.estimatedOutUnits));
        expect(BigInt(buyTradeLog.args.fee)).toBe(BigInt(buyTx.summary.feeUnits));
      }

      // 6. Quote & build unsigned SELL tx for half of Alice's shares and broadcast
      const halfShares = BigInt(buyTx.summary.estimatedOutUnits) / 2n;
      const sellTxRes = await runtime.app.handle(
        new Request(
          `http://localhost/api/v1/markets/${marketId}/build-tx?action=sell&side=0&amount=${halfShares.toString()}&slippageBps=100&address=${alice.address}`,
        ),
      );
      expect(sellTxRes.status).toBe(200);
      const sellTx = (await sellTxRes.json()) as {
        to: Address;
        data: Hex;
        value: string;
        summary: { estimatedOutUnits: string; feeUnits: string };
      };
      const sellReceipt = await sendAndWait(
        await aliceWallet.sendTransaction({
          to: sellTx.to,
          data: sellTx.data,
          value: BigInt(sellTx.value),
        }),
      );
      const sellTradeLog = sellReceipt.logs
        .filter((l) => l.address.toLowerCase() === engineAddr.toLowerCase())
        .map((l) => decodeEventLog({ abi: BinaryEngineAbi, data: l.data, topics: l.topics }))
        .find((e) => e.eventName === "Trade");
      expect(sellTradeLog?.eventName).toBe("Trade");
      if (sellTradeLog?.eventName === "Trade") {
        // UNIT-FOR-UNIT PARITY CHECK: Off-chain /quote === On-chain BinaryEngine.sell()
        expect(BigInt(sellTradeLog.args.collateral)).toBe(BigInt(sellTx.summary.estimatedOutUnits));
        expect(BigInt(sellTradeLog.args.fee)).toBe(BigInt(sellTx.summary.feeUnits));
      }

      // 7. Verify fullExit=true quote reads remaining exact shares
      const fullExitQuoteRes = await runtime.app.handle(
        new Request(
          `http://localhost/api/v1/markets/${marketId}/quote?action=sell&side=0&fullExit=true&address=${alice.address}`,
        ),
      );
      expect(fullExitQuoteRes.status).toBe(200);
      const fullExitQuote = (await fullExitQuoteRes.json()) as {
        inputUnits: string;
        preflight: { fullExitApplied: boolean };
      };
      expect(fullExitQuote.preflight.fullExitApplied).toBe(true);
      expect(BigInt(fullExitQuote.inputUnits)).toBe(
        BigInt(buyTx.summary.estimatedOutUnits) - halfShares,
      );

      // 8. Resolve market via Chainlink bracketing rounds -> sync indexer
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
      const resolveReceipt = await sendAndWait(
        await deployerWallet.writeContract({
          address: engineAddr,
          abi: BinaryEngineAbi,
          functionName: "resolvePriceMarketAndSweep",
          args: [marketKey, (1n << 64n) | 2n, false],
        }),
      );
      expect(resolveReceipt.status).toBe("success");
      await runtime.indexer.syncOnce();

      // 9. Build unsigned redeemBatch calldata via API & execute on-chain
      const balBefore = (await publicClient.readContract({
        address: usdtAddr,
        abi: usdtArt.abi,
        functionName: "balanceOf",
        args: [alice.address],
      })) as bigint;

      const batchTxRes = await runtime.app.handle(
        new Request(
          `http://localhost/api/v1/build-redeem-batch-tx?address=${alice.address}&engine=binary`,
        ),
      );
      if (batchTxRes.status !== 200) {
        throw new Error(`batchTxRes ${batchTxRes.status}: ${await batchTxRes.text()}`);
      }
      expect(batchTxRes.status).toBe(200);
      const batchTx = (await batchTxRes.json()) as {
        to: Address;
        data: Hex;
        value: string;
        summary: { marketCount: number; estimatedTotalPayoutUnits: string };
      };
      expect(batchTx.summary.marketCount).toBe(1);

      await sendAndWait(
        await aliceWallet.sendTransaction({
          to: batchTx.to,
          data: batchTx.data,
          value: BigInt(batchTx.value),
        }),
      );
      await runtime.indexer.syncOnce();

      const balAfter = (await publicClient.readContract({
        address: usdtAddr,
        abi: usdtArt.abi,
        functionName: "balanceOf",
        args: [alice.address],
      })) as bigint;

      expect(balAfter - balBefore).toBe(
        BigInt(batchTx.summary.estimatedTotalPayoutUnits) * 10n ** 12n,
      );

      // 10. Verify /resolved, /agents/:alice, /leaderboard & MCP get_resolved_markets
      const resolvedRes = await runtime.app.handle(new Request("http://localhost/api/v1/resolved"));
      expect(resolvedRes.status).toBe(200);
      const resolvedJson = (await resolvedRes.json()) as { items: Array<{ status: string }> };
      expect(resolvedJson.items.length).toBe(1);
      expect(resolvedJson.items[0]?.status).toBe("final");

      const agentRes = await runtime.app.handle(
        new Request(`http://localhost/api/v1/agents/${alice.address}`),
      );
      expect(agentRes.status).toBe(200);
      const agentJson = (await agentRes.json()) as {
        tradesCount: number;
        realizedPnlUnits: string;
      };
      expect(agentJson.tradesCount).toBe(2);
      expect(BigInt(agentJson.realizedPnlUnits)).toBeGreaterThan(0n);

      const lbRes = await runtime.app.handle(new Request("http://localhost/api/v1/leaderboard"));
      expect(lbRes.status).toBe(200);
      const lbJson = (await lbRes.json()) as {
        items: Array<{ address: string; isHouseAgent: boolean }>;
      };
      expect(lbJson.items.length).toBe(1);
      expect(lbJson.items[0]?.address.toLowerCase()).toBe(alice.address.toLowerCase());
      expect(lbJson.items[0]?.isHouseAgent).toBe(false);
    } finally {
      anvilProc.kill();
    }
  }, 30_000);
});
