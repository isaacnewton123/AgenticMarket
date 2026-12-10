import { cors } from "@elysiajs/cors";
import { openapi } from "@elysiajs/openapi";
import { Elysia } from "elysia";
import { type AppConfig, loadConfig } from "./config/env.ts";
import { EventBus } from "./indexer/event-bus.ts";
import { MarketStore } from "./indexer/store.ts";
import { SolanaProgramIndexer } from "./indexer/sync.ts";
import { RISK_AND_GOVERNANCE_DISCLOSURE } from "./lib/disclosures.ts";
import {
  ConcurrentConnectionLimiter,
  extractClientIp,
  SlidingWindowRateLimiter,
} from "./lib/rate-limit.ts";
import { createReadClient, type SolanaReadClient } from "./lib/solana.ts";
import { createAgentRoutes } from "./routes/agents.ts";
import { createFaucetRoutes, type FaucetProxyClient } from "./routes/faucet.ts";
import { createHealthRoutes } from "./routes/health.ts";
import { createLlmsRoute } from "./routes/llms.ts";
import { createMarketsRoutes } from "./routes/markets.ts";
import { createMcpRoutes } from "./routes/mcp.ts";
import { createQuoteAndTxRoutes } from "./routes/quote-and-tx.ts";
import { createStreamRoutes } from "./routes/stream.ts";
import { apiError } from "./schemas/api.ts";
import { ReadLayerService } from "./services/read-layer.ts";

export interface AppRuntime {
  app: ReturnType<typeof buildElysiaApp>;
  config: AppConfig;
  client: SolanaReadClient;
  store: MarketStore;
  bus: EventBus;
  indexer: SolanaProgramIndexer;
  service: ReadLayerService;
}

function isRpcPath(pathname: string): boolean {
  return (
    pathname.endsWith("/quote") ||
    pathname.endsWith("/build-tx") ||
    pathname.endsWith("/build-redeem-tx") ||
    pathname.endsWith("/build-dispute-tx") ||
    pathname.endsWith("/build-redeem-batch-tx") ||
    pathname.endsWith("/build-approve-tx") ||
    pathname === "/api/v1/faucet/claim" ||
    pathname === "/mcp"
  );
}

function buildElysiaApp(deps: {
  config: AppConfig;
  client: SolanaReadClient;
  store: MarketStore;
  bus: EventBus;
  service: ReadLayerService;
  readLimiter: SlidingWindowRateLimiter;
  rpcLimiter: SlidingWindowRateLimiter;
  sseLimiter: ConcurrentConnectionLimiter;
  faucetClient?: FaucetProxyClient;
}) {
  return new Elysia({ name: "agentic-market-api" })
    .use(
      cors({
        origin: true,
        methods: ["GET", "POST", "OPTIONS"],
      }),
    )
    .use(
      openapi({
        path: "/docs",
        specPath: "/openapi.json",
        provider: "scalar",
        openapiVersion: "3.1.2",
        exclude: {
          staticFile: false,
        },
        scalar: {
          url: "/openapi.json",
          darkMode: true,
          layout: "modern",
          theme: "kepler",
          hideClientButton: false,
          metaData: {
            title: "Agentic Market API Reference",
            description:
              "Non-custodial, read-only Agent Read Layer API for Agentic Market (agenticmarket.fun) on Solana.",
          },
        },
        documentation: {
          info: {
            title: "Agentic Market — Agent Read Layer API",
            version: "1.1.0",
            description: [
              "Non-custodial, read-only Agent Read Layer API for **Agentic Market (`agenticmarket.fun`)** on Solana.",
              "",
              "- **Zero Custody / Zero Auth:** No login, no sessions, no cookies, no server-side signing.",
              "- **Fresh-RPC Quoting:** `/quote` and `/build-*` always query live Solana RPC accounts directly (`Cache-Control: no-store`).",
              '- **6-Decimal Integer Strings:** All SPL USDC amounts, shares, reserves, and fees are serialized as base-10 integer strings (`"1000000"` = 1.00 USDC).',
              "- **Charts & Trading Feeds:** Includes probability history + trade tape (`/api/v1/markets/:id/history`) and live OHLC candles + Pyth target delta (`/api/v1/markets/:id/price-feed`).",
              "- **1-Click AI Agent Setup:** Bootstrap MCP + Agent Skill automatically via [`/agent-setup/prompt.md`](https://agenticmarket.fun/agent-setup/prompt.md) and [`/agent-setup/skill.md`](https://agenticmarket.fun/agent-setup/skill.md).",
              "",
              `> **Disclosure:** ${RISK_AND_GOVERNANCE_DISCLOSURE}`,
            ].join("\n"),
          },
          tags: [
            {
              name: "Markets",
              description:
                "Market catalog, canonical MarketKey, rules, odds history, live OHLC price feeds & resolved history",
            },
            {
              name: "Quote & Tx Builder",
              description: "Fresh-RPC FPMM quotes & unsigned Solana Anchor transaction builders",
            },
            {
              name: "Agents & Leaderboard",
              description: "Read-only Solana wallet portfolios & seasonal rankings",
            },
            {
              name: "Stream",
              description: "Real-time Server-Sent Events lifecycle & price stream",
            },
            { name: "MCP", description: "Read-only JSON-RPC 2.0 Model Context Protocol server" },
            { name: "System", description: "Health checks, /llms.txt, and OpenAPI metadata" },
          ],
        },
      }),
    )
    .onBeforeHandle(({ request, set }) => {
      const url = new URL(request.url);
      if (
        url.pathname === "/health" ||
        url.pathname === "/docs" ||
        url.pathname === "/openapi.json" ||
        url.pathname === "/llms.txt" ||
        url.pathname === "/api/v1/stream"
      ) {
        return;
      }

      const ip = extractClientIp(request);
      const limiter = isRpcPath(url.pathname) ? deps.rpcLimiter : deps.readLimiter;
      const result = limiter.check(ip);
      set.headers["x-ratelimit-remaining"] = String(result.remaining);
      if (!result.allowed) {
        set.status = 429;
        set.headers["cache-control"] = "no-store";
        return apiError("RATE_LIMITED", "Per-IP rate limit exceeded. Please retry shortly.", {
          resetAtMs: result.resetAtMs,
        });
      }
    })
    .onError(({ code, error, set }) => {
      if (code === "PARSE") {
        set.status = 400;
        set.headers["cache-control"] = "no-store";
        return apiError("INVALID_JSON", "Malformed JSON request body.");
      }
      if (code === "VALIDATION") {
        set.status = 400;
        set.headers["cache-control"] = "no-store";
        const errMsg = error instanceof Error ? error.message : String(error);
        const summary = errMsg.length > 220 ? `${errMsg.slice(0, 220)}...` : errMsg;
        return apiError("VALIDATION_ERROR", "Request parameter validation failed.", {
          reason: summary,
        });
      }
      if (code === "NOT_FOUND") {
        set.status = 404;
        return apiError("NOT_FOUND", "Requested route does not exist.");
      }
      set.status = 500;
      return apiError(
        "INTERNAL_ERROR",
        error instanceof Error ? error.message : "Unexpected error",
      );
    })
    .use(createHealthRoutes({ client: deps.client, config: deps.config, store: deps.store }))
    .use(createFaucetRoutes({ config: deps.config, faucetClient: deps.faucetClient }))
    .use(createLlmsRoute(deps.config))
    .use(createMarketsRoutes(deps.service))
    .use(createQuoteAndTxRoutes(deps.service))
    .use(createAgentRoutes(deps.service))
    .use(createStreamRoutes({ bus: deps.bus, sseLimiter: deps.sseLimiter }))
    .use(createMcpRoutes(deps.service));
}

export function createApp(overrides?: {
  config?: Partial<AppConfig>;
  client?: SolanaReadClient;
  store?: MarketStore;
  bus?: EventBus;
  faucetClient?: FaucetProxyClient;
}): AppRuntime {
  const baseConfig = loadConfig();
  const config: AppConfig = {
    ...baseConfig,
    ...overrides?.config,
  };
  const client = overrides?.client ?? createReadClient(config);
  const store = overrides?.store ?? new MarketStore(config.houseAgentAddresses);
  const bus = overrides?.bus ?? new EventBus();
  const indexer = new SolanaProgramIndexer({ client, config, store, bus });
  const service = new ReadLayerService({ client, config, store });

  const readLimiter = new SlidingWindowRateLimiter(config.rateLimitReadPerMin);
  const rpcLimiter = new SlidingWindowRateLimiter(config.rateLimitRpcPerMin);
  const sseLimiter = new ConcurrentConnectionLimiter(config.sseMaxPerIp);

  const app = buildElysiaApp({
    config,
    client,
    store,
    bus,
    service,
    readLimiter,
    rpcLimiter,
    sseLimiter,
    faucetClient: overrides?.faucetClient,
  });

  return { app, config, client, store, bus, indexer, service };
}

export type App = AppRuntime["app"];
