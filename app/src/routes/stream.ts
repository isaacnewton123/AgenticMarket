import { Elysia, t } from "elysia";
import type { EventBus, StreamEvent } from "../indexer/event-bus.ts";
import { type ConcurrentConnectionLimiter, extractClientIp } from "../lib/rate-limit.ts";
import { apiError, HexBytes32Schema } from "../schemas/api.ts";

export function createStreamRoutes(deps: {
  bus: EventBus;
  sseLimiter: ConcurrentConnectionLimiter;
}) {
  const encoder = new TextEncoder();

  return new Elysia({ name: "routes-stream" }).get(
    "/api/v1/stream",
    ({ query, request, set }) => {
      set.headers["cache-control"] = "no-store";
      const ip = extractClientIp(request);
      if (!deps.sseLimiter.acquire(ip)) {
        set.status = 429;
        return apiError(
          "RATE_LIMITED",
          "Maximum concurrent SSE stream connections per IP exceeded.",
        );
      }

      const filterMarketId = query.marketId?.toLowerCase();
      const filterEngine = query.engine;

      let cleanup: (() => void) | null = null;

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          let closed = false;
          const finish = () => {
            if (closed) return;
            closed = true;
            clearInterval(heartbeat);
            unsubscribe();
            deps.sseLimiter.release(ip);
            try {
              controller.close();
            } catch {
              // already closed
            }
          };
          cleanup = finish;

          controller.enqueue(encoder.encode(": connected\n\n"));

          const unsubscribe = deps.bus.subscribe((event: StreamEvent) => {
            if (closed) return;
            if (filterMarketId && event.marketId.toLowerCase() !== filterMarketId) return;
            if (filterEngine && event.engine !== filterEngine) return;
            const payload = `event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`;
            try {
              controller.enqueue(encoder.encode(payload));
            } catch {
              finish();
            }
          });

          const heartbeat = setInterval(() => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(": keepalive\n\n"));
            } catch {
              finish();
            }
          }, 15_000);

          request.signal.addEventListener("abort", finish, { once: true });
        },
        cancel() {
          cleanup?.();
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-store",
          connection: "keep-alive",
        },
      });
    },
    {
      query: t.Object({
        marketId: t.Optional(HexBytes32Schema),
        engine: t.Optional(t.Union([t.Literal("binary"), t.Literal("multi")])),
      }),
      detail: {
        tags: ["Stream"],
        summary: "Real-time market & price Server-Sent Events stream",
        description:
          "Streams market.created, price.updated, market.paused, market.proposed, market.disputed, market.finalized, and market.voided events with 15s keepalive heartbeats.",
      },
    },
  );
}
