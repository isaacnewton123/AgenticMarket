import { describe, expect, test } from "bun:test";
import type { AccountInfo } from "@solana/web3.js";
import {
  ORBITFLARE_DEVNET_RPC_URL,
  PUBLIC_DEVNET_RPC_URL,
  redactUrlSecrets,
  sanitizeUrlForLog,
} from "../../app/src/lib/rpc-resilience.ts";
import { loadWorkerConfig } from "../src/config/env.ts";
import {
  createGuardianPrivatePool,
  createSolanaRpcPool,
  createWorkerRpcPool,
  fetchAccountsBatchWithFallback,
  type SolanaRpcPool,
} from "../src/lib/rpc-pool.ts";
import { createRpcFaucetChainAdapter } from "../src/services/faucet.ts";

describe("Workers RPC Pool, Fallbacks, Batching & Secret Redaction", () => {
  test("createWorkerRpcPool appends Devnet public fallback and configures mode-aware polling defaults", () => {
    const keeperCfg = loadWorkerConfig("keeper", {
      CHAIN_ID: "devnet",
      RPC_URL: "https://devnet.helius-rpc.com/?api-key=secret-helius",
      FALLBACK_RPC_URLS: "",
    });
    expect(keeperCfg.pollIntervalMs).toBe(60_000);
    expect(keeperCfg.fallbackRpcUrls).toContain(PUBLIC_DEVNET_RPC_URL);

    const pool = createWorkerRpcPool(keeperCfg);
    expect(pool.endpoints).toEqual([
      "https://devnet.helius-rpc.com/?api-key=secret-helius",
      PUBLIC_DEVNET_RPC_URL,
    ]);

    expect(loadWorkerConfig("curator", { CHAIN_ID: "devnet" }).pollIntervalMs).toBe(300_000);
    expect(loadWorkerConfig("watcher", { CHAIN_ID: "devnet" }).pollIntervalMs).toBe(90_000);
    expect(loadWorkerConfig("guardian", { CHAIN_ID: "devnet" }).pollIntervalMs).toBe(30_000);
  });

  test("createGuardianPrivatePool requires PRIVATE_RPC_URL and preserves failover priority order", () => {
    const withoutPrivate = loadWorkerConfig("guardian", {
      CHAIN_ID: "devnet",
      RPC_URL: "https://devnet.helius-rpc.com/?api-key=secret",
    });
    expect(() => createGuardianPrivatePool(withoutPrivate)).toThrow("PRIVATE_RPC_URL");

    const withPrivate = loadWorkerConfig("guardian", {
      CHAIN_ID: "devnet",
      PRIVATE_RPC_URL: "https://swqos.example.com/?api-key=priv1",
      PRIVATE_RPC_FALLBACK_URL: "https://swqos-2.example.com/?api-key=priv2",
      RPC_URL: "https://devnet.helius-rpc.com/?api-key=secret",
      FALLBACK_RPC_URLS: "",
    });
    const guardianPool = createGuardianPrivatePool(withPrivate);
    expect(guardianPool.endpoints).toEqual([
      "https://swqos.example.com/?api-key=priv1",
      "https://swqos-2.example.com/?api-key=priv2",
      "https://devnet.helius-rpc.com/?api-key=secret",
      PUBLIC_DEVNET_RPC_URL,
    ]);
  });

  test("fetchAccountsBatchWithFallback uses batched getMultipleAccountsInfo and falls back on mismatched length", async () => {
    let batchCalls = 0;
    let singleCalls = 0;
    const sampleAccount = {
      data: Buffer.from([1, 2, 3]),
      executable: false,
      lamports: 1_000_000,
      owner: createSolanaRpcPool([PUBLIC_DEVNET_RPC_URL]).connections[0]
        ? (await import("@solana/web3.js")).PublicKey.default
        : (await import("@solana/web3.js")).PublicKey.default,
    } as AccountInfo<Buffer>;

    const basePool = createSolanaRpcPool([PUBLIC_DEVNET_RPC_URL]);
    const batchedPool: SolanaRpcPool = {
      ...basePool,
      getMultipleAccountsInfo: async (addresses) => {
        batchCalls += 1;
        return addresses.map(() => sampleAccount);
      },
      getAccountInfo: async () => {
        singleCalls += 1;
        return sampleAccount;
      },
    };

    const res1 = await fetchAccountsBatchWithFallback(batchedPool, ["A", "B", "C"]);
    expect(res1.length).toBe(3);
    expect(batchCalls).toBe(1);
    expect(singleCalls).toBe(0);

    const degradedPool: SolanaRpcPool = {
      ...basePool,
      getMultipleAccountsInfo: async () => {
        batchCalls += 1;
        return [];
      },
      getAccountInfo: async () => {
        singleCalls += 1;
        return sampleAccount;
      },
    };
    const res2 = await fetchAccountsBatchWithFallback(degradedPool, ["A", "B"]);
    expect(res2.length).toBe(2);
    expect(batchCalls).toBe(2);
    expect(singleCalls).toBe(2);
  });

  test("createRpcFaucetChainAdapter caches immutable genesisHash and short-TTL operator protected addresses", async () => {
    let genesisCalls = 0;
    let accountCalls = 0;
    const basePool = createSolanaRpcPool([PUBLIC_DEVNET_RPC_URL]);

    const fakePool: SolanaRpcPool = {
      ...basePool,
      call: async <T>(fn: (c: (typeof basePool.connections)[number]) => Promise<T>): Promise<T> => {
        const fakeConn = {
          getGenesisHash: async () => {
            genesisCalls += 1;
            return "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
          },
        } as unknown as (typeof basePool.connections)[number];
        return fn(fakeConn);
      },
      getAccountInfo: async () => {
        accountCalls += 1;
        return null;
      },
    };

    const cfg = loadWorkerConfig("faucet", { CHAIN_ID: "devnet" });
    const adapter = createRpcFaucetChainAdapter(fakePool, cfg);

    expect(await adapter.getGenesisHash()).toBe("EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG");
    expect(await adapter.getGenesisHash()).toBe("EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG");
    expect(genesisCalls).toBe(1);

    await adapter.getOperatorProtectedAddresses();
    await adapter.getOperatorProtectedAddresses();
    expect(accountCalls).toBe(1);
  });

  test("worker boot & error helpers never leak RPC API keys", () => {
    const raw = "https://devnet.helius-rpc.com/?api-key=secret-key-xyz";
    expect(sanitizeUrlForLog(raw)).toBe("https://devnet.helius-rpc.com/[redacted]");
    expect(redactUrlSecrets(`tick failed against ${raw}`)).not.toContain("secret-key-xyz");
  });

  test("loadWorkerConfig + createWorkerRpcPool support ORBITFLARE_LICENSE_KEY with clean HTTP URL & Devnet fallback", () => {
    const fakeKey = "ORBIT-TEST00-000000-000000";
    const cfg = loadWorkerConfig("keeper", {
      CHAIN_ID: "devnet",
      ORBITFLARE_LICENSE_KEY: fakeKey,
    });
    expect(cfg.rpcUrl).toContain(ORBITFLARE_DEVNET_RPC_URL);
    expect(cfg.fallbackRpcUrls).toContain(PUBLIC_DEVNET_RPC_URL);

    const pool = createWorkerRpcPool(cfg);
    // HTTP Connection URL keeps license key out of query string (sent via x-api-key header)
    expect(pool.connections[0]?.rpcEndpoint).toBe(`${ORBITFLARE_DEVNET_RPC_URL}/`);
    expect(pool.connections[0]?.rpcEndpoint).not.toContain(fakeKey);
    expect(pool.connections[1]?.rpcEndpoint).toBe(PUBLIC_DEVNET_RPC_URL);
  });
});
