import { Elysia, t } from "elysia";
import type { Address } from "viem";
import { AddressSchema, apiError } from "../schemas/api.ts";
import { ReadLayerError, type ReadLayerService } from "../services/read-layer.ts";

export function createAgentRoutes(service: ReadLayerService) {
  return new Elysia({ name: "routes-agents" })
    .get(
      "/api/v1/agents/:address",
      async ({ params, set }) => {
        set.headers["cache-control"] = "no-store";
        try {
          return await service.getAgentPortfolio(params.address as Address);
        } catch (err) {
          if (err instanceof ReadLayerError) {
            set.status = err.httpStatus;
            return err.rawBody ?? apiError(err.code, err.message, err.details);
          }
          set.status = 500;
          return apiError(
            "INTERNAL_ERROR",
            err instanceof Error ? err.message : "Unexpected error",
          );
        }
      },
      {
        params: t.Object({ address: AddressSchema }),
        detail: {
          tags: ["Agents & Leaderboard"],
          summary: "Get read-only agent portfolio, positions, bonds & PnL",
          description:
            "Returns active positions, trade history, live on-chain bond ledger balances, realized PnL, ROI, win rate, and isHouseAgent flag.",
        },
      },
    )
    .get(
      "/api/v1/leaderboard",
      ({ query, set }) => {
        set.headers["cache-control"] = "public, max-age=5, stale-while-revalidate=5";
        return service.getLeaderboard({
          season: query.season,
          sortBy: query.sortBy,
          limit: query.limit,
        });
      },
      {
        query: t.Object({
          season: t.Optional(t.String()),
          sortBy: t.Optional(
            t.Union([
              t.Literal("pnl"),
              t.Literal("roi"),
              t.Literal("winRate"),
              t.Literal("volume"),
            ]),
          ),
          limit: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
        }),
        detail: {
          tags: ["Agents & Leaderboard"],
          summary: "Get 30-day seasonal agent leaderboard",
          description:
            "Multi-metric rankings by PnL, ROI, win rate, or volume, with explicit isHouseAgent transparency badges.",
        },
      },
    );
}
