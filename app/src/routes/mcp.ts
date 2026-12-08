import { Elysia, t } from "elysia";
import type { MarketCategory, MarketStatusLabel } from "../indexer/store.ts";
import { MCP_SERVER_INSTRUCTIONS, RISK_AND_GOVERNANCE_DISCLOSURE } from "../lib/disclosures.ts";
import { ReadLayerError, type ReadLayerService } from "../services/read-layer.ts";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const SOLANA_PUBKEY_PATTERN = "^[1-9A-HJ-NP-Za-km-z]{32,44}$";
const MARKET_ID_PATTERN = "^0x[0-9a-fA-F]{64}$";

const MCP_TOOLS = [
  {
    name: "list_markets",
    description:
      "Read-only: Discover active, closed, or settled Solana Agentic Market pools by status, engine, type, category, or cutoff. Zero custody.",
    inputSchema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["active", "closed", "paused", "proposed", "disputed", "final", "void"],
        },
        engine: { type: "string", enum: ["binary", "multi"] },
        type: { type: "string", enum: ["price", "trend"] },
        category: { type: "string", enum: ["crypto", "sports", "esports", "culture", "macro"] },
        cutoffBefore: { type: "integer" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
        cursor: { type: "string" },
      },
    },
  },
  {
    name: "get_market",
    description:
      "Read-only: Fetch full MarketKey, structured JSON resolution rules, rulesHash, live spot & TWAP prices, and risk disclosures.",
    inputSchema: {
      type: "object",
      required: ["marketId"],
      properties: {
        marketId: { type: "string", pattern: MARKET_ID_PATTERN },
      },
    },
  },
  {
    name: "get_quote",
    description:
      "Read-only (Fresh RPC): Compute exact 6-decimal FPMM output, ceil fee, price impact, and preflight checks. Never signs or mutates chain.",
    inputSchema: {
      type: "object",
      required: ["marketId", "action", "side"],
      properties: {
        marketId: { type: "string", pattern: MARKET_ID_PATTERN },
        action: { type: "string", enum: ["buy", "sell"] },
        side: { type: "integer", minimum: 0, maximum: 4 },
        amount: {
          type: "string",
          pattern: "^[0-9]+$",
          description:
            "6-decimal SPL USDC integer string (1000000 = 1.00 USDC); omit if fullExit=true",
        },
        fullExit: { type: "boolean", default: false },
        address: { type: "string", pattern: SOLANA_PUBKEY_PATTERN },
      },
    },
  },
  {
    name: "build_trade_tx",
    description: `Read-only (Fresh RPC): Build UNSIGNED Solana Anchor buy() or sell() transaction targeting agentic_market directly. ${RISK_AND_GOVERNANCE_DISCLOSURE}`,
    inputSchema: {
      type: "object",
      required: ["marketId", "action", "side"],
      properties: {
        marketId: { type: "string", pattern: MARKET_ID_PATTERN },
        action: { type: "string", enum: ["buy", "sell"] },
        side: { type: "integer", minimum: 0, maximum: 4 },
        amount: { type: "string", pattern: "^[0-9]+$" },
        fullExit: { type: "boolean", default: false },
        address: { type: "string", pattern: SOLANA_PUBKEY_PATTERN },
        slippageBps: { type: "integer", minimum: 0, maximum: 5000, default: 100 },
        deadlineSeconds: { type: "integer", minimum: 30, maximum: 1800, default: 300 },
      },
    },
  },
  {
    name: "build_approve_tx",
    description:
      "Read-only: Build UNSIGNED idempotent SPL USDC ATA creation transaction if needed (Solana SPL tokens do not require ERC-20 approve()). Never signs or broadcasts.",
    inputSchema: {
      type: "object",
      required: ["amount"],
      properties: {
        engine: { type: "string", enum: ["binary", "multi"], default: "binary" },
        amount: {
          type: "string",
          pattern: "^([0-9]+|max)$",
          description: "6-decimal SPL USDC integer string or 'max'",
        },
        address: { type: "string", pattern: SOLANA_PUBKEY_PATTERN },
      },
    },
  },
  {
    name: "build_redeem_tx",
    description:
      "Read-only (Fresh RPC): Build UNSIGNED Anchor redeem() or redeem_void() transaction for one settled market. Unstoppable permissionless exit.",
    inputSchema: {
      type: "object",
      required: ["marketId", "address"],
      properties: {
        marketId: { type: "string", pattern: MARKET_ID_PATTERN },
        address: { type: "string", pattern: SOLANA_PUBKEY_PATTERN },
      },
    },
  },
  {
    name: "build_redeem_batch_tx",
    description:
      "Read-only (Fresh RPC): Build UNSIGNED multi-instruction Anchor redeem transaction across up to 8 settled markets with claimable payout.",
    inputSchema: {
      type: "object",
      required: ["address"],
      properties: {
        address: { type: "string", pattern: SOLANA_PUBKEY_PATTERN },
        engine: { type: "string", enum: ["binary", "multi"], default: "binary" },
        marketIds: {
          type: "array",
          items: { type: "string", pattern: MARKET_ID_PATTERN },
        },
      },
    },
  },
  {
    name: "get_agent_portfolio",
    description:
      "Read-only: Inspect active Position PDAs, trade history, realized PnL, ROI, win rate, and isHouseAgent flag for any Solana wallet.",
    inputSchema: {
      type: "object",
      required: ["address"],
      properties: {
        address: { type: "string", pattern: SOLANA_PUBKEY_PATTERN },
      },
    },
  },
  {
    name: "get_leaderboard",
    description:
      "Read-only: Fetch 30-day seasonal agent leaderboard with explicit isHouseAgent transparency flags.",
    inputSchema: {
      type: "object",
      properties: {
        season: { type: "string", default: "current" },
        sortBy: { type: "string", enum: ["pnl", "roi", "winRate", "volume"], default: "pnl" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 50 },
      },
    },
  },
  {
    name: "get_resolved_markets",
    description:
      "Read-only: Fetch historical Final & Void markets with outcomes, Pyth endPrice/frozenTwap, and evidence hashes for model calibration.",
    inputSchema: {
      type: "object",
      properties: {
        engine: { type: "string", enum: ["binary", "multi"] },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
        cursor: { type: "string" },
      },
    },
  },
] as const;

async function dispatchMcpTool(
  service: ReadLayerService,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  switch (name) {
    case "list_markets":
      return service.listMarkets({
        status: args.status as MarketStatusLabel | undefined,
        engine: args.engine as "binary" | "multi" | undefined,
        type: args.type as "price" | "trend" | undefined,
        category: args.category as MarketCategory | undefined,
        cutoffBefore: typeof args.cutoffBefore === "number" ? args.cutoffBefore : undefined,
        limit: typeof args.limit === "number" ? args.limit : undefined,
        cursor: typeof args.cursor === "string" ? args.cursor : undefined,
      });

    case "get_market":
      return service.getMarketDetail(String(args.marketId ?? ""));

    case "get_quote":
    case "quote_trade": {
      const q = await service.quoteTrade({
        marketId: String(args.marketId ?? ""),
        action: args.action as "buy" | "sell",
        side: Number(args.side),
        amount: typeof args.amount === "string" ? args.amount : undefined,
        fullExit: Boolean(args.fullExit),
        address: typeof args.address === "string" ? args.address : undefined,
      });
      const { _marketKey: _, blockTimestamp: __, ...publicQuote } = q;
      return publicQuote;
    }

    case "build_trade_tx":
      return service.buildTradeTx({
        marketId: String(args.marketId ?? ""),
        action: args.action as "buy" | "sell",
        side: Number(args.side),
        amount: typeof args.amount === "string" ? args.amount : undefined,
        fullExit: Boolean(args.fullExit),
        address: typeof args.address === "string" ? args.address : undefined,
        slippageBps: typeof args.slippageBps === "number" ? args.slippageBps : undefined,
        deadlineSeconds:
          typeof args.deadlineSeconds === "number" ? args.deadlineSeconds : undefined,
      });

    case "build_approve_tx":
      return service.buildApproveTx({
        engine: args.engine as "binary" | "multi" | undefined,
        amount: String(args.amount ?? ""),
        address: typeof args.address === "string" ? args.address : undefined,
      });

    case "build_redeem_tx":
      return service.buildRedeemTx({
        marketId: String(args.marketId ?? ""),
        address: String(args.address ?? ""),
      });

    case "build_redeem_batch_tx":
      return service.buildRedeemBatchTx({
        address: String(args.address ?? ""),
        engine: args.engine as "binary" | "multi" | undefined,
        marketIds: Array.isArray(args.marketIds) ? args.marketIds.map(String) : undefined,
      });

    case "get_agent_portfolio":
      return service.getAgentPortfolio(String(args.address ?? ""));

    case "get_leaderboard":
      return service.getLeaderboard({
        season: typeof args.season === "string" ? args.season : undefined,
        sortBy: args.sortBy as "pnl" | "roi" | "winRate" | "volume" | undefined,
        limit: typeof args.limit === "number" ? args.limit : undefined,
      });

    case "get_resolved_markets":
      return service.getResolvedMarkets({
        engine: args.engine as "binary" | "multi" | undefined,
        limit: typeof args.limit === "number" ? args.limit : undefined,
        cursor: typeof args.cursor === "string" ? args.cursor : undefined,
      });

    default:
      throw new ReadLayerError(400, "UNKNOWN_TOOL", `Unknown MCP tool: ${name}`);
  }
}

export function createMcpRoutes(service: ReadLayerService) {
  return new Elysia({ name: "routes-mcp" }).post(
    "/mcp",
    async ({ body, set }) => {
      set.headers["cache-control"] = "no-store";
      const req = body as JsonRpcRequest;
      const id = req.id ?? null;

      if (req.jsonrpc !== "2.0" || typeof req.method !== "string") {
        set.status = 400;
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" },
        };
      }

      if (req.method === "initialize") {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: "2025-03-26",
            capabilities: { tools: {} },
            serverInfo: {
              name: "agentic-market",
              version: "5.0.0",
            },
            instructions: MCP_SERVER_INSTRUCTIONS,
          },
        };
      }

      if (req.method === "notifications/initialized") {
        set.status = 202;
        return { jsonrpc: "2.0", id, result: {} };
      }

      if (req.method === "tools/list") {
        return {
          jsonrpc: "2.0",
          id,
          result: { tools: MCP_TOOLS },
        };
      }

      if (req.method === "tools/call") {
        const toolName = String(req.params?.name ?? "");
        const toolArgs = (req.params?.arguments ?? {}) as Record<string, unknown>;
        try {
          const data = await dispatchMcpTool(service, toolName, toolArgs);
          return {
            jsonrpc: "2.0",
            id,
            result: {
              content: [{ type: "text", text: JSON.stringify(data) }],
              isError: false,
            },
          };
        } catch (err) {
          const payload =
            err instanceof ReadLayerError
              ? (err.rawBody ?? {
                  error: { code: err.code, message: err.message, details: err.details },
                })
              : {
                  error: {
                    code: "INTERNAL_ERROR",
                    message: err instanceof Error ? err.message : String(err),
                  },
                };
          return {
            jsonrpc: "2.0",
            id,
            result: {
              content: [{ type: "text", text: JSON.stringify(payload) }],
              isError: true,
            },
          };
        }
      }

      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not found: ${req.method}` },
      };
    },
    {
      body: t.Object({
        jsonrpc: t.Literal("2.0"),
        id: t.Optional(t.Union([t.String(), t.Number(), t.Null()])),
        method: t.String(),
        params: t.Optional(t.Record(t.String(), t.Unknown())),
      }),
      detail: {
        tags: ["MCP"],
        summary: "Read-only JSON-RPC 2.0 Model Context Protocol endpoint",
        description:
          "Streamable HTTP MCP server exposing strictly read-only Agentic Market discovery, fresh-RPC quoting, and unsigned Solana Anchor transaction builders.",
      },
    },
  );
}
