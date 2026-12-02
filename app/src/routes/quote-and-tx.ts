import { Elysia, t } from "elysia";
import type { Address } from "viem";
import {
  AddressSchema,
  AmountOrMaxSchema,
  apiError,
  HexBytes32Schema,
  UintStringSchema,
} from "../schemas/api.ts";
import { ReadLayerError, type ReadLayerService } from "../services/read-layer.ts";

function handleRouteError(err: unknown, set: { status?: number | string }) {
  if (err instanceof ReadLayerError) {
    set.status = err.httpStatus;
    return err.rawBody ?? apiError(err.code, err.message, err.details);
  }
  set.status = 500;
  return apiError("INTERNAL_ERROR", err instanceof Error ? err.message : "Unexpected error");
}

function parseBoolQuery(v: string | boolean | undefined): boolean {
  if (typeof v === "boolean") return v;
  return v === "true" || v === "1";
}

export function createQuoteAndTxRoutes(service: ReadLayerService) {
  return new Elysia({ name: "routes-quote-and-tx" })
    .get(
      "/api/v1/markets/:id/quote",
      async ({ params, query, set }) => {
        set.headers["cache-control"] = "no-store";
        try {
          const quote = await service.quoteTrade({
            marketId: params.id,
            action: query.action,
            side: query.side,
            amount: query.amount,
            fullExit: parseBoolQuery(query.fullExit),
            address: query.address as Address | undefined,
          });
          const { _marketKey: _, blockTimestamp: __, ...publicQuote } = quote;
          return publicQuote;
        } catch (err) {
          return handleRouteError(err, set);
        }
      },
      {
        params: t.Object({ id: HexBytes32Schema }),
        query: t.Object({
          action: t.Union([t.Literal("buy"), t.Literal("sell")]),
          side: t.Numeric({ minimum: 0, maximum: 4 }),
          amount: t.Optional(UintStringSchema),
          fullExit: t.Optional(t.Union([t.Boolean(), t.String()])),
          address: t.Optional(AddressSchema),
        }),
        detail: {
          tags: ["Quote & Tx Builder"],
          summary: "Fresh-RPC FPMM quote & preflight checks",
          description:
            "Reads live on-chain reserves, position, Agent ID status, and USDT allowance directly from fresh RPC (never cached indexer DB). Supports fullExit=true on sells.",
        },
      },
    )
    .get(
      "/api/v1/markets/:id/build-tx",
      async ({ params, query, set }) => {
        set.headers["cache-control"] = "no-store";
        try {
          return await service.buildTradeTx({
            marketId: params.id,
            action: query.action,
            side: query.side,
            amount: query.amount,
            fullExit: parseBoolQuery(query.fullExit),
            address: query.address as Address | undefined,
            slippageBps: query.slippageBps,
            deadlineSeconds: query.deadlineSeconds,
          });
        } catch (err) {
          return handleRouteError(err, set);
        }
      },
      {
        params: t.Object({ id: HexBytes32Schema }),
        query: t.Object({
          action: t.Union([t.Literal("buy"), t.Literal("sell")]),
          side: t.Numeric({ minimum: 0, maximum: 4 }),
          amount: t.Optional(UintStringSchema),
          fullExit: t.Optional(t.Union([t.Boolean(), t.String()])),
          address: t.Optional(AddressSchema),
          slippageBps: t.Optional(t.Numeric({ minimum: 0, maximum: 5000 })),
          deadlineSeconds: t.Optional(t.Numeric({ minimum: 30, maximum: 1800 })),
        }),
        detail: {
          tags: ["Quote & Tx Builder"],
          summary: "Build unsigned buy() or sell() calldata (Fresh RPC)",
          description:
            "Returns unsigned transaction calldata targeting BinaryEngine directly with embedded canonical MarketKey, slippage-protected minOut, and deadline. Never signs or broadcasts.",
        },
      },
    )
    .get(
      "/api/v1/markets/:id/build-redeem-tx",
      async ({ params, query, set }) => {
        set.headers["cache-control"] = "no-store";
        try {
          return await service.buildRedeemTx({
            marketId: params.id,
            address: query.address as Address,
          });
        } catch (err) {
          return handleRouteError(err, set);
        }
      },
      {
        params: t.Object({ id: HexBytes32Schema }),
        query: t.Object({
          address: AddressSchema,
        }),
        detail: {
          tags: ["Quote & Tx Builder"],
          summary: "Build unsigned redeem() or redeemVoid() calldata (Fresh RPC)",
          description:
            "Checks live settlement status (Final or Void) and encodes unsigned redemption calldata for unstoppable permissionless exit.",
        },
      },
    )
    .get(
      "/api/v1/build-redeem-batch-tx",
      async ({ query, set }) => {
        set.headers["cache-control"] = "no-store";
        try {
          const marketIds = query.marketIds
            ? query.marketIds
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
            : undefined;
          return await service.buildRedeemBatchTx({
            address: query.address as Address,
            engine: query.engine,
            marketIds,
          });
        } catch (err) {
          return handleRouteError(err, set);
        }
      },
      {
        query: t.Object({
          address: AddressSchema,
          engine: t.Optional(t.Union([t.Literal("binary"), t.Literal("multi")])),
          marketIds: t.Optional(t.String()),
        }),
        detail: {
          tags: ["Quote & Tx Builder"],
          summary: "Build unsigned redeemBatch(MarketKey[]) calldata (Fresh RPC)",
          description:
            "Verifies live on-chain positions across up to 25 settled markets, filters strictly to claimable payouts, and returns unsigned redeemBatch calldata.",
        },
      },
    )
    .get(
      "/api/v1/build-approve-tx",
      ({ query, set }) => {
        set.headers["cache-control"] = "no-store";
        try {
          return service.buildApproveTx({
            engine: query.engine,
            amount: query.amount,
          });
        } catch (err) {
          return handleRouteError(err, set);
        }
      },
      {
        query: t.Object({
          engine: t.Optional(t.Union([t.Literal("binary"), t.Literal("multi")])),
          amount: AmountOrMaxSchema,
        }),
        detail: {
          tags: ["Quote & Tx Builder"],
          summary: "Build unsigned one-time USDT.approve(engine, amountWei) calldata",
          description:
            "Converts 6-decimal units (or 'max') into 18-decimal BSC USDT wei and returns unsigned ERC-20 approve calldata targeting BinaryEngine directly (zero Router).",
        },
      },
    );
}
