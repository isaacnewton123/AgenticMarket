import { describe, expect, test } from "bun:test";
import { createApp } from "../../src/app.ts";
import { loadConfig } from "../../src/config/env.ts";
import { EventBus } from "../../src/indexer/event-bus.ts";
import { buildDefaultTitleAndRules, MarketStore } from "../../src/indexer/store.ts";
import { SolanaProgramIndexer } from "../../src/indexer/sync.ts";
import { PRICE_SCALE } from "../../src/lib/math.ts";
import {
  buildOrbitFlareHttpConnectionConfig,
  buildOrbitFlareWsUrl,
  CoalescingTtlCache,
  classifyRpcError,
  DEFAULT_AUTH_COOLDOWN_MS,
  ManagedProgramWsSubscriber,
  normalizeOrbitFlareEndpoint,
  ORBITFLARE_DEVNET_RPC_URL,
  PUBLIC_DEVNET_RPC_URL,
  ResilientRpcExecutor,
  redactUrlSecrets,
  resolveGuardianRpcEndpoints,
  resolveRpcEndpoints,
  sanitizeUrlForLog,
  type WsLike,
} from "../../src/lib/rpc-resilience.ts";
import type { SolanaReadClient } from "../../src/lib/solana.ts";
import { ReadLayerError, ReadLayerService } from "../../src/services/read-layer.ts";
import {
  DEFAULT_DEVNET_USDC_MINT,
  DEFAULT_PROGRAM_ID,
  deriveMarketPda,
} from "../../src/solana/program.ts";

describe("RPC Resilience Core (Failover, Cooldown, WS Backoff, Log Sanitization)", () => {
  test("sanitizeUrlForLog & redactUrlSecrets strip provider API keys and path tokens", () => {
    const heliusHttp = "https://devnet.helius-rpc.com/?api-key=super-secret-helius-key";
    const alchemyPath = "https://solana-devnet.g.alchemy.com/v2/secretTokenValue12345";
    const quicknode = "https://my-node.solana-devnet.quiknode.pro/deadbeefcafebabe998877/";
    const userinfo = "https://user:pass123@rpc.example.com:8899/?token=abc";

    expect(sanitizeUrlForLog(heliusHttp)).toBe("https://devnet.helius-rpc.com/[redacted]");
    expect(sanitizeUrlForLog(alchemyPath)).toBe("https://solana-devnet.g.alchemy.com/[redacted]");
    expect(sanitizeUrlForLog(quicknode)).toBe(
      "https://my-node.solana-devnet.quiknode.pro/[redacted]",
    );
    expect(sanitizeUrlForLog(userinfo)).toBe("https://rpc.example.com:8899/[redacted]");

    const errText = `429 Too Many Requests calling ${heliusHttp} and wss://devnet.helius-rpc.com/?api-key=secretws and ${quicknode}`;
    const redacted = redactUrlSecrets(errText);
    expect(redacted).not.toContain("super-secret-helius-key");
    expect(redacted).not.toContain("secretws");
    expect(redacted).not.toContain("deadbeefcafebabe998877");
    expect(redacted).toContain("https://devnet.helius-rpc.com/[redacted]");
    expect(redacted).toContain("wss://devnet.helius-rpc.com/[redacted]");
  });

  test("resolveRpcEndpoints & resolveGuardianRpcEndpoints always include Devnet fallback cleanly", () => {
    const devnetUrls = resolveRpcEndpoints({
      chainId: "devnet",
      rpcUrl: "https://devnet.helius-rpc.com/?api-key=secret",
      fallbackRpcUrls: [],
    });
    expect(devnetUrls).toEqual([
      "https://devnet.helius-rpc.com/?api-key=secret",
      PUBLIC_DEVNET_RPC_URL,
    ]);

    const guardianUrls = resolveGuardianRpcEndpoints({
      chainId: "devnet",
      privateRpcUrl: "https://priv.example.com/?api-key=p1",
      privateRpcFallbackUrl: "https://priv2.example.com/?api-key=p2",
      rpcUrl: "https://devnet.helius-rpc.com/?api-key=secret",
      fallbackRpcUrls: [],
    });
    expect(guardianUrls).toEqual([
      "https://priv.example.com/?api-key=p1",
      "https://priv2.example.com/?api-key=p2",
      "https://devnet.helius-rpc.com/?api-key=secret",
      PUBLIC_DEVNET_RPC_URL,
    ]);
  });

  test("ResilientRpcExecutor fails over on 429, honors cooldown, and recovers back to primary", async () => {
    let now = 1_000_000;
    const logs: Array<Record<string, unknown>> = [];
    let primaryHealthy = false;
    const callsByIndex: number[] = [];

    const executor = new ResilientRpcExecutor<number>(
      [
        { url: "https://devnet.helius-rpc.com/?api-key=secret123", connection: 0 },
        { url: PUBLIC_DEVNET_RPC_URL, connection: 1 },
      ],
      {
        nowMs: () => now,
        baseCooldownMs: 10_000,
        maxCooldownMs: 60_000,
        log: (entry) => logs.push(entry),
        label: "test_pool",
      },
    );

    const runCall = () =>
      executor.execute(async (_conn, idx) => {
        callsByIndex.push(idx);
        if (idx === 0 && !primaryHealthy) {
          throw new Error(
            "429 Too Many Requests from https://devnet.helius-rpc.com/?api-key=secret123",
          );
        }
        return `ok-${idx}`;
      });

    expect(await runCall()).toBe("ok-1");
    expect(callsByIndex).toEqual([0, 1]);
    expect(executor.isEndpointInCooldown(0)).toBe(true);

    expect(JSON.stringify(logs)).not.toContain("secret123");
    expect(logs.some((l) => l.type === "RPC_FAILOVER")).toBe(true);

    now += 5_000;
    expect(await runCall()).toBe("ok-1");
    expect(callsByIndex).toEqual([0, 1, 1]);

    now += 6_000;
    primaryHealthy = true;
    expect(await runCall()).toBe("ok-0");
    expect(callsByIndex).toEqual([0, 1, 1, 0]);
    expect(executor.isEndpointInCooldown(0)).toBe(false);
    expect(logs.some((l) => l.type === "RPC_PRIMARY_RECOVERED")).toBe(true);
  });

  test("ResilientRpcExecutor does NOT trip cooldown on deterministic program_error", async () => {
    const executor = new ResilientRpcExecutor<number>([
      { url: "https://primary.example.com/?api-key=abc", connection: 0 },
      { url: PUBLIC_DEVNET_RPC_URL, connection: 1 },
    ]);

    const calls: number[] = [];
    await expect(
      executor.execute(async (_conn, idx) => {
        calls.push(idx);
        throw new Error("custom program error: 0x1770");
      }),
    ).rejects.toThrow("custom program error: 0x1770");

    expect(calls).toEqual([0]);
    expect(executor.isEndpointInCooldown(0)).toBe(false);
  });

  test("CoalescingTtlCache deduplicates concurrent bursts and refreshes after TTL", async () => {
    let now = 1_000;
    let loads = 0;
    const cache = new CoalescingTtlCache(() => now);

    const [a, b, c] = await Promise.all([
      cache.getOrLoad("slot", 1_500, async () => {
        loads += 1;
        return 100 + loads;
      }),
      cache.getOrLoad("slot", 1_500, async () => {
        loads += 1;
        return 100 + loads;
      }),
      cache.getOrLoad("slot", 1_500, async () => {
        loads += 1;
        return 100 + loads;
      }),
    ]);

    expect(a).toBe(101);
    expect(b).toBe(101);
    expect(c).toBe(101);
    expect(loads).toBe(1);

    now += 1_000;
    expect(await cache.getOrLoad("slot", 1_500, async () => ++loads)).toBe(101);
    expect(loads).toBe(1);

    now += 600;
    expect(await cache.getOrLoad("slot", 1_500, async () => 200)).toBe(200);
  });

  test("ManagedProgramWsSubscriber backs off exponentially instead of tight-looping and logs zero secrets", async () => {
    const createdSockets: Array<{
      url: string;
      listeners: Record<string, Array<(ev: unknown) => void>>;
    }> = [];
    const logs: Array<Record<string, unknown>> = [];

    class FakeWs {
      readyState = 0;
      listeners: Record<string, Array<(ev: unknown) => void>> = {};
      constructor(public url: string) {
        createdSockets.push({ url, listeners: this.listeners });
      }
      send(_data: string): void {}
      close(_code?: number, _reason?: string): void {
        this.readyState = 3;
      }
      addEventListener(type: string, listener: (ev: unknown) => void): void {
        const list = this.listeners[type] ?? [];
        list.push(listener);
        this.listeners[type] = list;
      }
    }

    const subscriber = new ManagedProgramWsSubscriber({
      wsUrls: ["wss://devnet.helius-rpc.com/?api-key=wssecret", "wss://api.devnet.solana.com"],
      programId: DEFAULT_PROGRAM_ID,
      onAccountChange: () => {},
      WebSocketCtor: FakeWs as unknown as new (url: string) => WsLike,
      baseBackoffMs: 25,
      maxBackoffMs: 100,
      failoverDelayMs: 5,
      log: (entry) => logs.push(entry),
    });

    subscriber.start();
    expect(createdSockets.length).toBe(1);
    expect(createdSockets[0]?.url).toContain("helius-rpc.com");

    for (const fn of createdSockets[0]?.listeners.error ?? []) fn({});
    await new Promise((r) => setTimeout(r, 20));
    expect(createdSockets.length).toBe(2);
    expect(createdSockets[1]?.url).toBe("wss://api.devnet.solana.com");

    for (const fn of createdSockets[1]?.listeners.error ?? []) fn({});
    await new Promise((r) => setTimeout(r, 8));
    expect(createdSockets.length).toBe(2);

    await new Promise((r) => setTimeout(r, 35));
    expect(createdSockets.length).toBe(3);

    subscriber.stop();
    expect(JSON.stringify(logs)).not.toContain("wssecret");
  });

  test("ReadLayerService.getMarketDetail degrades gracefully to indexed store on RPC 429 while /quote remains strict fail-closed", async () => {
    const marketId = "0x1111111111111111111111111111111111111111111111111111111111111111" as const;
    const marketPda = deriveMarketPda(DEFAULT_PROGRAM_ID, marketId).toBase58();
    const marketKey = {
      marketType: 0,
      outcomeCount: 2,
      startTime: 1700000000,
      cutoffTime: 1700002400,
      estimatedEndTime: 1700003600,
      disputeWindow: 600,
      sourceTimeout: 900,
      twapWindow: 300,
      seed: "100000000",
      maxPosition: "150000000",
      initialProbBps: [5000, 5000, 0, 0, 0] as [number, number, number, number, number],
      startPrice: "5000000000000",
      rulesHash: marketId,
    };
    const { rules, title } = buildDefaultTitleAndRules(marketKey);

    const store = new MarketStore();
    store.upsertMarket({
      marketId,
      marketPda,
      engine: "binary",
      engineAddress: DEFAULT_PROGRAM_ID,
      marketType: 0,
      title,
      category: "crypto",
      iconKey: "btc",
      assetSymbol: "BTC",
      statusCode: 0,
      outcomes: ["Up", "Down"],
      spotPrices: [PRICE_SCALE / 2n, PRICE_SCALE / 2n],
      twapPrices: [PRICE_SCALE / 2n, PRICE_SCALE / 2n],
      collateralUnits: 50_000_000n,
      volume24hUnits: 12_000_000n,
      voidPoolUnits: 0n,
      voidTotalBasisUnits: 0n,
      outcome: null,
      endPrice: null,
      frozenTwap0: null,
      voidReason: null,
      sweptToVaultUnits: null,
      marketKey,
      reservesUnits: [45_000_000n, 55_000_000n],
      vaultSharesUnits: [45_000_000n, 55_000_000n],
      feeAccUnits: 250_000n,
      pauseTime: 0,
      resolution: null,
      rules,
      createdBlock: 123n,
      createdAt: 1700000000,
      settledAt: null,
    });

    const appRuntime = createApp({
      config: {
        chainId: "devnet",
        cluster: "devnet",
        programId: DEFAULT_PROGRAM_ID,
        usdcMint: DEFAULT_DEVNET_USDC_MINT,
        indexerEnabled: false,
      },
      store,
    });

    const failingClient: SolanaReadClient = {
      ...appRuntime.client,
      getMultipleAccountsInfo: async () => {
        throw new Error(
          redactUrlSecrets(
            "429 Too Many Requests https://devnet.helius-rpc.com/?api-key=topsecret",
          ),
        );
      },
      getAccountInfo: async () => {
        throw new Error(
          redactUrlSecrets(
            "429 Too Many Requests https://devnet.helius-rpc.com/?api-key=topsecret",
          ),
        );
      },
    };

    const service = new ReadLayerService({
      client: failingClient,
      config: appRuntime.config,
      store,
    });

    const detail = await service.getMarketDetail(marketId);
    expect(detail.marketId).toBe(marketId);
    expect("staleFallback" in detail && detail.staleFallback).toBe(true);
    expect(detail.title).toBe(title);

    let quoteError: unknown = null;
    try {
      await service.quoteTrade({
        marketId,
        action: "buy",
        side: 0,
        amount: "5000000",
      });
    } catch (err) {
      quoteError = err;
    }
    expect(quoteError).toBeInstanceOf(ReadLayerError);
    expect((quoteError as ReadLayerError).httpStatus).toBe(503);
    expect((quoteError as ReadLayerError).code).toBe("RPC_UNAVAILABLE");
    expect(JSON.stringify((quoteError as ReadLayerError).details ?? {})).not.toContain("topsecret");
  });

  test("OrbitFlare Devnet normalization, x-api-key header auth, and auth/domain/whitelist failover", async () => {
    const fakeKey = "ORBIT-TEST00-000000-000000";

    // Mainnet region host entered while chainId=devnet is rewritten cleanly to devnet.rpc.orbitflare.com,
    // and Helius-style `?api-key=` is corrected to OrbitFlare's `?api_key=`.
    const normalized = normalizeOrbitFlareEndpoint({
      rawUrl: `https://fra.rpc.orbitflare.com?api-key=${fakeKey}`,
      chainId: "devnet",
    });
    expect(normalized).toBe(`https://devnet.rpc.orbitflare.com/?api_key=${fakeKey}`);

    // HTTP connection keeps secret ONLY in x-api-key header and strips it from URL; third-party RPC receives NO header.
    const orbitConn = buildOrbitFlareHttpConnectionConfig(normalized);
    expect(orbitConn.endpoint).toBe("https://devnet.rpc.orbitflare.com/");
    expect(orbitConn.httpHeaders).toEqual({ "x-api-key": fakeKey });
    expect(buildOrbitFlareHttpConnectionConfig(PUBLIC_DEVNET_RPC_URL, fakeKey)).toEqual({
      endpoint: PUBLIC_DEVNET_RPC_URL,
    });

    expect(buildOrbitFlareWsUrl("https://devnet.rpc.orbitflare.com", fakeKey)).toBe(
      `wss://devnet.rpc.orbitflare.com/?api_key=${fakeKey}`,
    );

    const cfgFromKey = loadConfig({
      CHAIN_ID: "devnet",
      ORBITFLARE_LICENSE_KEY: fakeKey,
    });
    expect(cfgFromKey.rpcUrl).toContain(ORBITFLARE_DEVNET_RPC_URL);
    expect(cfgFromKey.fallbackRpcUrls).toContain(PUBLIC_DEVNET_RPC_URL);

    // Auth / IP whitelist / domain rejections MUST trigger immediate failover + 5m cooldown
    expect(classifyRpcError(new Error('{"code":-32404,"message":"IP not whitelisted"}'))).toBe(
      "auth_or_access",
    );
    expect(classifyRpcError(new Error("403 Forbidden: domain not allowed"))).toBe("auth_or_access");
    expect(classifyRpcError(new Error("429 archival rate limit exceeded"))).toBe("rate_limited");

    let now = 1_000_000;
    const exec = new ResilientRpcExecutor<number>(
      [
        { url: `https://devnet.rpc.orbitflare.com/?api_key=${fakeKey}`, connection: 0 },
        { url: PUBLIC_DEVNET_RPC_URL, connection: 1 },
      ],
      { nowMs: () => now, label: "orbit_auth_test" },
    );

    const hits: number[] = [];
    const out = await exec.execute(async (_conn, idx) => {
      hits.push(idx);
      if (idx === 0) throw new Error('{"code":-32404,"message":"IP not whitelisted"}');
      return 200;
    });
    expect(out).toBe(200);
    expect(hits).toEqual([0, 1]);
    expect(exec.isEndpointInCooldown(0)).toBe(true);
    now += DEFAULT_AUTH_COOLDOWN_MS - 1_000;
    expect(exec.isEndpointInCooldown(0)).toBe(true);
  });

  test("ManagedProgramWsSubscriber sends keepalive ping frames and backs off hard on 1008 policy violation", async () => {
    let pingCount = 0;
    const sockets: Array<{
      url: string;
      listeners: Record<string, Array<(ev: unknown) => void>>;
    }> = [];
    const logs: Array<Record<string, unknown>> = [];

    class PingWs {
      readyState = 1;
      listeners: Record<string, Array<(ev: unknown) => void>> = {};
      constructor(public url: string) {
        sockets.push({ url, listeners: this.listeners });
      }
      send(_data: string): void {}
      ping(): void {
        pingCount += 1;
      }
      close(_code?: number, _reason?: string): void {
        this.readyState = 3;
      }
      addEventListener(type: string, listener: (ev: unknown) => void): void {
        const list = this.listeners[type] ?? [];
        list.push(listener);
        this.listeners[type] = list;
      }
    }

    const sub = new ManagedProgramWsSubscriber({
      wsUrls: ["wss://devnet.rpc.orbitflare.com/?api_key=ORBIT-TEST00-000000-000000"],
      programId: DEFAULT_PROGRAM_ID,
      onAccountChange: () => {},
      WebSocketCtor: PingWs as unknown as new (url: string) => WsLike,
      keepaliveIntervalMs: 15,
      baseBackoffMs: 10,
      maxBackoffMs: 40,
      log: (e) => logs.push(e),
    });

    sub.start();
    for (const fn of sockets[0]?.listeners.open ?? []) fn({});
    await new Promise((r) => setTimeout(r, 80));
    expect(pingCount).toBeGreaterThanOrEqual(2);

    // 1008 connection limit exceeded -> schedules extended wave backoff (maxBackoffMs * 5) instead of spam
    for (const fn of sockets[0]?.listeners.close ?? []) {
      fn({ code: 1008, reason: "Policy Violation - connection limit exceeded" });
    }
    const scheduled = logs.find((l) => l.type === "WS_BACKOFF_SCHEDULED");
    expect(scheduled).toBeDefined();
    expect(Number(scheduled?.delayMs ?? 0)).toBeGreaterThanOrEqual(200);
    sub.stop();
  });

  test("SolanaProgramIndexer.syncVaultEvents uses single-call getTransactionsForAddress when supported and falls back cleanly on null", async () => {
    const store = new MarketStore();
    const bus = new EventBus();
    const cfg = loadConfig({ CHAIN_ID: "localnet", INDEXER_DB_PATH: ":memory:" });
    let enrichedCalls = 0;
    let legacySigCalls = 0;

    const appRuntime = createApp({ config: cfg, store });
    const clientWithEnriched: SolanaReadClient = {
      ...appRuntime.client,
      getTransactionsForAddress: async () => {
        enrichedCalls += 1;
        return {
          items: [
            {
              signature: "sig-enriched-1",
              slot: 55,
              blockTime: 1700000000,
              meta: { err: null, logMessages: [] },
            },
          ],
          paginationToken: null,
        };
      },
      getSignaturesForAddress: async () => {
        legacySigCalls += 1;
        return [];
      },
    };

    const indexer1 = new SolanaProgramIndexer({
      client: clientWithEnriched,
      config: cfg,
      store,
      bus,
    });
    await indexer1.syncVaultEvents(false);
    expect(enrichedCalls).toBe(1);
    expect(legacySigCalls).toBe(0);

    // Now test fallback when non-OrbitFlare RPC returns null for getTransactionsForAddress
    const clientFallbackOnly: SolanaReadClient = {
      ...appRuntime.client,
      getTransactionsForAddress: async () => null,
      getSignaturesForAddress: async () => {
        legacySigCalls += 1;
        return [];
      },
    };
    const indexer2 = new SolanaProgramIndexer({
      client: clientFallbackOnly,
      config: cfg,
      store,
      bus,
    });
    await indexer2.syncVaultEvents(false);
    expect(legacySigCalls).toBe(1);
  });

  test("ResilientRpcExecutor falls over cleanly on 'Transaction history is not available from this node' without poisoning primary live RPC cooldown", async () => {
    expect(
      classifyRpcError(
        new Error(
          "failed to get signatures for address: Transaction history is not available from this node",
        ),
      ),
    ).toBe("history_unavailable");

    const exec = new ResilientRpcExecutor<number>([
      { url: `${ORBITFLARE_DEVNET_RPC_URL}/?api_key=ORBIT-TEST00-000000-000000`, connection: 0 },
      { url: PUBLIC_DEVNET_RPC_URL, connection: 1 },
    ]);

    const hits: number[] = [];
    const res = await exec.execute(async (_conn, idx) => {
      hits.push(idx);
      if (idx === 0) {
        throw new Error(
          "failed to get signatures for address: Transaction history is not available from this node",
        );
      }
      return ["sig-fallback"];
    });
    expect(res).toEqual(["sig-fallback"]);
    expect(hits).toEqual([0, 1]);
    expect(exec.isEndpointInCooldown(0)).toBe(false);
  });
});
