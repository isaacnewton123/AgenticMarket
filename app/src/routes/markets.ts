import { Elysia, t } from "elysia";
import { apiError, HexBytes32Schema } from "../schemas/api.ts";
import { ReadLayerError, type ReadLayerService } from "../services/read-layer.ts";

function handleRouteError(err: unknown, set: { status?: number | string }) {
  if (err instanceof ReadLayerError) {
    set.status = err.httpStatus;
    return err.rawBody ?? apiError(err.code, err.message, err.details);
  }
  set.status = 500;
  return apiError("INTERNAL_ERROR", err instanceof Error ? err.message : "Unexpected error");
}

export function createMarketsRoutes(service: ReadLayerService) {
  return new Elysia({ name: "routes-markets" })
    .get(
      "/api/v1/markets",
      ({ query, set }) => {
        set.headers["cache-control"] = "no-store";
        try {
          return service.listMarkets({
            status: query.status,
            engine: query.engine,
            type: query.type,
            category: query.category,
            cutoffBefore: query.cutoffBefore,
            limit: query.limit,
            cursor: query.cursor,
          });
        } catch (err) {
          return handleRouteError(err, set);
        }
      },
      {
        query: t.Object({
          status: t.Optional(
            t.Union([
              t.Literal("active"),
              t.Literal("closed"),
              t.Literal("paused"),
              t.Literal("proposed"),
              t.Literal("disputed"),
              t.Literal("final"),
              t.Literal("void"),
            ]),
          ),
          engine: t.Optional(t.Union([t.Literal("binary"), t.Literal("multi")])),
          type: t.Optional(t.Union([t.Literal("price"), t.Literal("trend")])),
          category: t.Optional(
            t.Union([
              t.Literal("crypto"),
              t.Literal("stocks"),
              t.Literal("commodities"),
              t.Literal("forex"),
              t.Literal("sports"),
              t.Literal("esports"),
              t.Literal("culture"),
              t.Literal("macro"),
            ]),
          ),
          cutoffBefore: t.Optional(t.Numeric()),
          limit: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
          cursor: t.Optional(t.String()),
        }),
        detail: {
          tags: ["Markets"],
          summary: "List indexed prediction markets",
          description:
            "Filterable catalog of active, closed, or settled Solana Agentic Market pools. Requests with engine=multi return HTTP 501 until V1.1.",
        },
      },
    )
    .get(
      "/api/v1/markets/:id",
      async ({ params, set }) => {
        set.headers["cache-control"] = "no-store";
        try {
          return await service.getMarketDetail(params.id);
        } catch (err) {
          return handleRouteError(err, set);
        }
      },
      {
        params: t.Object({ id: HexBytes32Schema }),
        detail: {
          tags: ["Markets"],
          summary: "Get full market detail, MarketKey, JSON rules & live spot/TWAP",
          description:
            "Combines indexed canonical MarketKey & structured resolution rules with live fresh-RPC reserves, spot prices, TWAP, and fee rate.",
        },
      },
    )
    .get(
      "/api/v1/rules/:rulesHash",
      ({ params, set }) => {
        set.headers["cache-control"] = "public, max-age=60, stale-while-revalidate=30";
        try {
          return service.getRulesByHash(params.rulesHash);
        } catch (err) {
          return handleRouteError(err, set);
        }
      },
      {
        params: t.Object({ rulesHash: HexBytes32Schema }),
        detail: {
          tags: ["Markets"],
          summary: "Get canonical JSON rules document by sha256 rulesHash",
          description:
            "Returns the published question, outcomes, allowlisted truthSources, resolutionLogic, tieRule, and voidConditions matching a market's on-chain rulesHash.",
        },
      },
    )
    .get(
      "/api/v1/markets/:id/history",
      ({ params, query, set }) => {
        set.headers["cache-control"] = "no-store";
        try {
          return service.getMarketHistory({
            marketId: params.id,
            timeframe: query.timeframe,
            limit: query.limit,
          });
        } catch (err) {
          return handleRouteError(err, set);
        }
      },
      {
        params: t.Object({ id: HexBytes32Schema }),
        query: t.Object({
          timeframe: t.Optional(
            t.Union([t.Literal("1h"), t.Literal("6h"), t.Literal("24h"), t.Literal("all")]),
          ),
          limit: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
        }),
        detail: {
          tags: ["Markets"],
          summary: "Get market Yes/No probability history & recent trades",
          description:
            "Returns chronological Yes/No probability points (0..10000 bps) and newest-first recent trades.",
        },
      },
    )
    .get(
      "/api/v1/markets/:id/price-feed",
      async ({ params, query, set }) => {
        set.headers["cache-control"] = "no-store";
        try {
          return await service.getMarketPriceFeed({
            marketId: params.id,
            interval: query.interval,
            limit: query.limit,
          });
        } catch (err) {
          return handleRouteError(err, set);
        }
      },
      {
        params: t.Object({ id: HexBytes32Schema }),
        query: t.Object({
          interval: t.Optional(t.Union([t.Literal("1m"), t.Literal("5m"), t.Literal("15m")])),
          limit: t.Optional(t.Numeric({ minimum: 10, maximum: 120 })),
        }),
        detail: {
          tags: ["Markets"],
          summary: "Get live OHLC candles & target-price delta for crypto price markets",
          description:
            "Returns strictly-increasing OHLC candles, on-chain Pyth targetPrice, live currentPrice, and deltaUsd/deltaPercent.",
        },
      },
    )
    .get(
      "/api/v1/resolved",
      ({ query, set }) => {
        set.headers["cache-control"] = "public, max-age=30, stale-while-revalidate=10";
        try {
          return service.getResolvedMarkets({
            engine: query.engine,
            limit: query.limit,
            cursor: query.cursor,
          });
        } catch (err) {
          return handleRouteError(err, set);
        }
      },
      {
        query: t.Object({
          engine: t.Optional(t.Union([t.Literal("binary"), t.Literal("multi")])),
          limit: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
          cursor: t.Optional(t.String()),
        }),
        detail: {
          tags: ["Markets"],
          summary: "List historical Final & Void markets for calibration",
          description:
            "Returns settled markets with winning outcomes, Pyth endPrice or frozen TWAP, and evidence hashes.",
        },
      },
    );
}
