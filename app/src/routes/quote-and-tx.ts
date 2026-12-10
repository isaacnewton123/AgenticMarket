import { Elysia, t } from "elysia";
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
  if (v === undefined) return false;
  if (typeof v === "boolean") return v;
  if (v === "true" || v === "1") return true;
  if (v === "false" || v === "0") return false;
  throw new ReadLayerError(400, "VALIDATION_ERROR", "fullExit must be true or false.");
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
            address: query.address,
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
            "Reads live on-chain reserves, Position PDA, and SPL USDC balance directly from fresh Solana RPC (never cached indexer DB). Supports fullExit=true on sells.",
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
            address: query.address,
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
          summary: "Build unsigned Anchor buy() or sell() transaction (Fresh RPC)",
          description:
            "Returns an UNSIGNED serialized Solana transaction and Anchor instruction spec targeting agentic_market with slippage-protected minOut. Never signs or broadcasts.",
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
            address: query.address,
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
          summary: "Build unsigned Anchor redeem() or redeem_void() transaction (Fresh RPC)",
          description:
            "Checks live settlement status (Final or Void) and encodes an unsigned Solana redemption transaction for unstoppable permissionless exit.",
        },
      },
    )
    .get(
      "/api/v1/markets/:id/build-dispute-tx",
      async ({ params, query, set }) => {
        set.headers["cache-control"] = "no-store";
        try {
          return await service.buildDisputeTx({
            marketId: params.id,
            address: query.address,
            evidenceHash: query.evidenceHash,
          });
        } catch (err) {
          return handleRouteError(err, set);
        }
      },
      {
        params: t.Object({ id: HexBytes32Schema }),
        query: t.Object({
          address: AddressSchema,
          evidenceHash: t.String({ minLength: 1, maxLength: 160 }),
        }),
        detail: {
          tags: ["Quote & Tx Builder"],
          summary: "Build unsigned Anchor dispute() transaction (Fresh RPC)",
          description:
            "Checks live Proposed state, disputeDeadline, and equal proposalBond requirements, then returns an unsigned Solana dispute transaction.",
        },
      },
    )
    .post(
      "/api/v1/markets/:id/build-dispute-tx",
      async ({ params, body, set }) => {
        set.headers["cache-control"] = "no-store";
        try {
          return await service.buildDisputeTx({
            marketId: params.id,
            address: body.address,
            evidenceHash: body.evidenceHash,
          });
        } catch (err) {
          return handleRouteError(err, set);
        }
      },
      {
        params: t.Object({ id: HexBytes32Schema }),
        body: t.Object({
          address: AddressSchema,
          evidenceHash: t.String({ minLength: 1, maxLength: 160 }),
        }),
        detail: {
          tags: ["Quote & Tx Builder"],
          summary: "Build unsigned Anchor dispute() transaction via POST (Fresh RPC)",
          description:
            "Checks live Proposed state, disputeDeadline, and equal proposalBond requirements, then returns an unsigned Solana dispute transaction.",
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
            address: query.address,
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
          summary: "Build unsigned multi-instruction Anchor redeem transaction (Fresh RPC)",
          description:
            "Verifies live on-chain Position PDAs across up to 8 settled markets and packs claimable redeem/redeem_void instructions into one unsigned Solana transaction.",
        },
      },
    )
    .get(
      "/api/v1/build-approve-tx",
      async ({ query, set }) => {
        set.headers["cache-control"] = "no-store";
        try {
          return await service.buildApproveTx({
            engine: query.engine,
            amount: query.amount,
            address: query.address,
          });
        } catch (err) {
          return handleRouteError(err, set);
        }
      },
      {
        query: t.Object({
          engine: t.Optional(t.Union([t.Literal("binary"), t.Literal("multi")])),
          amount: AmountOrMaxSchema,
          address: t.Optional(AddressSchema),
        }),
        detail: {
          tags: ["Quote & Tx Builder"],
          summary: "Initialize SPL USDC Associated Token Account (no approval needed on Solana)",
          description:
            "SPL USDC requires no ERC-20 approve() step. Returns an unsigned idempotent createAssociatedTokenAccountIdempotent transaction if the user needs an ATA initialized.",
        },
      },
    );
}
