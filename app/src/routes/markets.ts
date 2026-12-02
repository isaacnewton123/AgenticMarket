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
        set.headers["cache-control"] = "public, max-age=3, stale-while-revalidate=5";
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
            "Filterable catalog of active, closed, or settled Agentic Market pools. Requests with engine=multi return HTTP 501 until V1.1.",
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
            "Returns settled markets with winning outcomes, Chainlink endPrice or frozen TWAP, and evidence hashes.",
        },
      },
    );
}
