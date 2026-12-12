import { Elysia, t } from "elysia";
import type { MarketCategory, MarketStatusLabel } from "../indexer/store.ts";
import { MCP_SERVER_INSTRUCTIONS, RISK_AND_GOVERNANCE_DISCLOSURE } from "../lib/disclosures.ts";
import { ReadLayerError, type ReadLayerService } from "../services/read-layer.ts";
import { isValidMarketIdHex, isValidSolanaAddress } from "../solana/program.ts";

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
        category: {
          type: "string",
          enum: [
            "crypto",
            "stocks",
            "commodities",
            "forex",
            "sports",
            "esports",
            "culture",
            "macro",
          ],
        },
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
    name: "build_create_ata_tx",
    description:
      "Read-only: Build UNSIGNED idempotent SPL USDC ATA creation transaction if needed (Solana requires zero token approvals). Never signs or broadcasts.",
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
    name: "build_dispute_tx",
    description:
      "Read-only (Fresh RPC): Build UNSIGNED Anchor dispute() transaction challenging a Proposed market outcome with equal bond and counter-evidence.",
    inputSchema: {
      type: "object",
      required: ["marketId", "address", "evidenceHash"],
      properties: {
        marketId: { type: "string", pattern: MARKET_ID_PATTERN },
        address: { type: "string", pattern: SOLANA_PUBKEY_PATTERN },
        evidenceHash: { type: "string", minLength: 1, maxLength: 160 },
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

function requireStringArg(args: Record<string, unknown>, key: string): string {
  const val = args[key];
  if (typeof val !== "string" || !val.trim()) {
    throw new ReadLayerError(
      400,
      "VALIDATION_ERROR",
      `Missing or invalid '${key}' string argument.`,
    );
  }
  return val.trim();
}

function optionalIntArg(
  args: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number | undefined {
  const val = args[key];
  if (val === undefined) return undefined;
  if (typeof val !== "number" || !Number.isInteger(val) || val < min || val > max) {
    throw new ReadLayerError(
      400,
      "VALIDATION_ERROR",
      `Argument '${key}' must be an integer between ${min} and ${max}.`,
    );
  }
  return val;
}

function optionalEnumArg<T extends string>(
  args: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): T | undefined {
  const val = args[key];
  if (val === undefined) return undefined;
  if (typeof val !== "string" || !allowed.includes(val as T)) {
    throw new ReadLayerError(
      400,
      "VALIDATION_ERROR",
      `Argument '${key}' must be one of: ${allowed.join(", ")}.`,
    );
  }
  return val as T;
}

async function dispatchMcpTool(
  service: ReadLayerService,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  switch (name) {
    case "list_markets":
      return service.listMarkets({
        status: optionalEnumArg(args, "status", [
          "active",
          "closed",
          "paused",
          "proposed",
          "disputed",
          "final",
          "void",
        ]) as MarketStatusLabel | undefined,
        engine: optionalEnumArg(args, "engine", ["binary", "multi"]),
        type: optionalEnumArg(args, "type", ["price", "trend"]),
        category: optionalEnumArg(args, "category", [
          "crypto",
          "stocks",
          "commodities",
          "forex",
          "sports",
          "esports",
          "culture",
          "macro",
        ]) as MarketCategory | undefined,
        cutoffBefore:
          typeof args.cutoffBefore === "number" && Number.isFinite(args.cutoffBefore)
            ? Math.trunc(args.cutoffBefore)
            : args.cutoffBefore === undefined
              ? undefined
              : (() => {
                  throw new ReadLayerError(
                    400,
                    "VALIDATION_ERROR",
                    "cutoffBefore must be a number.",
                  );
                })(),
        limit: optionalIntArg(args, "limit", 1, 100),
        cursor: typeof args.cursor === "string" ? args.cursor : undefined,
      });

    case "get_market": {
      const marketId = requireStringArg(args, "marketId");
      if (!isValidMarketIdHex(marketId)) {
        throw new ReadLayerError(400, "VALIDATION_ERROR", "Invalid 32-byte hex marketId.");
      }
      return service.getMarketDetail(marketId);
    }

    case "get_quote":
    case "quote_trade": {
      const marketId = requireStringArg(args, "marketId");
      const action = optionalEnumArg(args, "action", ["buy", "sell"]);
      const side = optionalIntArg(args, "side", 0, 4);
      if (!action || side === undefined) {
        throw new ReadLayerError(400, "VALIDATION_ERROR", "Missing required 'action' or 'side'.");
      }
      if (
        args.address !== undefined &&
        (typeof args.address !== "string" || !isValidSolanaAddress(args.address))
      ) {
        throw new ReadLayerError(400, "INVALID_SOLANA_ADDRESS", "Invalid Solana Base58 address.");
      }
      const q = await service.quoteTrade({
        marketId,
        action,
        side,
        amount: typeof args.amount === "string" ? args.amount : undefined,
        fullExit: typeof args.fullExit === "boolean" ? args.fullExit : false,
        address: typeof args.address === "string" ? args.address : undefined,
      });
      const { _marketKey: _, blockTimestamp: __, ...publicQuote } = q;
      return publicQuote;
    }

    case "build_trade_tx": {
      const marketId = requireStringArg(args, "marketId");
      const action = optionalEnumArg(args, "action", ["buy", "sell"]);
      const side = optionalIntArg(args, "side", 0, 4);
      if (!action || side === undefined) {
        throw new ReadLayerError(400, "VALIDATION_ERROR", "Missing required 'action' or 'side'.");
      }
      return service.buildTradeTx({
        marketId,
        action,
        side,
        amount: typeof args.amount === "string" ? args.amount : undefined,
        fullExit: typeof args.fullExit === "boolean" ? args.fullExit : false,
        address: typeof args.address === "string" ? args.address : undefined,
        slippageBps: optionalIntArg(args, "slippageBps", 0, 5000),
        deadlineSeconds: optionalIntArg(args, "deadlineSeconds", 30, 1800),
      });
    }

    case "build_create_ata_tx":
    case "build_approve_tx":
      return service.buildApproveTx({
        engine: optionalEnumArg(args, "engine", ["binary", "multi"]),
        amount: requireStringArg(args, "amount"),
        address: typeof args.address === "string" ? args.address : undefined,
      });

    case "build_redeem_tx":
      return service.buildRedeemTx({
        marketId: requireStringArg(args, "marketId"),
        address: requireStringArg(args, "address"),
      });

    case "build_redeem_batch_tx":
      return service.buildRedeemBatchTx({
        address: requireStringArg(args, "address"),
        engine: optionalEnumArg(args, "engine", ["binary", "multi"]),
        marketIds: Array.isArray(args.marketIds) ? args.marketIds.map(String) : undefined,
      });

    case "build_dispute_tx":
      return service.buildDisputeTx({
        marketId: requireStringArg(args, "marketId"),
        address: requireStringArg(args, "address"),
        evidenceHash: requireStringArg(args, "evidenceHash"),
      });

    case "get_agent_portfolio":
      return service.getAgentPortfolio(requireStringArg(args, "address"));

    case "get_leaderboard":
      return service.getLeaderboard({
        season: typeof args.season === "string" ? args.season : undefined,
        sortBy: optionalEnumArg(args, "sortBy", ["pnl", "roi", "winRate", "volume"]),
        limit: optionalIntArg(args, "limit", 1, 100),
      });

    case "get_resolved_markets":
      return service.getResolvedMarkets({
        engine: optionalEnumArg(args, "engine", ["binary", "multi"]),
        limit: optionalIntArg(args, "limit", 1, 100),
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
              version: "1.1.0",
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
