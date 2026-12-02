import { describe, expect, test } from "bun:test";
import { createApp } from "../../src/app.ts";

const TEST_ENGINE = "0x1111111111111111111111111111111111111111" as const;
const TEST_REGISTRY = "0x2222222222222222222222222222222222222222" as const;
const TEST_USDT = "0x3333333333333333333333333333333333333333" as const;
const TEST_USER = "0x4444444444444444444444444444444444444444" as const;

function makeTestApp(rateLimitOverrides?: {
  rateLimitReadPerMin?: number;
  rateLimitRpcPerMin?: number;
  sseMaxPerIp?: number;
}) {
  return createApp({
    config: {
      chainId: 97,
      binaryEngineAddress: TEST_ENGINE,
      adapterRegistryAddress: TEST_REGISTRY,
      usdtAddress: TEST_USDT,
      indexerEnabled: false,
      rateLimitReadPerMin: rateLimitOverrides?.rateLimitReadPerMin ?? 120,
      rateLimitRpcPerMin: rateLimitOverrides?.rateLimitRpcPerMin ?? 60,
      sseMaxPerIp: rateLimitOverrides?.sseMaxPerIp ?? 2,
    },
  });
}

describe("API Hardening, OpenAPI 3.1, Scalar /docs, /llms.txt & Rate Limits", () => {
  test("GET /llms.txt returns text/plain with dynamic addresses and zero legacy branding", async () => {
    const { app } = makeTestApp();
    const res = await app.handle(new Request("http://localhost/llms.txt"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    expect(res.headers.get("cache-control")).toContain("max-age=300");

    const text = await res.text();
    expect(text).toContain("Agentic Market (agenticmarket.fun)");
    expect(text).toContain(TEST_ENGINE);
    expect(text).toContain(TEST_REGISTRY);
    expect(text).toContain(TEST_USDT);
    expect(text).toContain("/docs");
    expect(text).toContain("/openapi.json");
    expect(text).toContain("/mcp");
    expect(text).toContain("/agent-setup/prompt.md");
    expect(text).toContain("/agent-setup/skill.md");
    expect(text).toContain("/history");
    expect(text).toContain("/price-feed");
    const legacyNameA = ["Agent", "Predict"].join("");
    const legacyNameB = ["Agentic", " Predict"].join("");
    expect(text).not.toContain(legacyNameA);
    expect(text).not.toContain(legacyNameB);
    expect(text).not.toContain("Binance");
  });

  test("GET /docs serves Scalar API Reference HTML and GET /openapi.json serves OpenAPI 3.1 schema", async () => {
    const { app } = makeTestApp();

    const docsRes = await app.handle(new Request("http://localhost/docs"));
    expect(docsRes.status).toBe(200);
    const html = await docsRes.text();
    expect(html.toLowerCase()).toContain("scalar");
    expect(html).toContain("/openapi.json");

    const specRes = await app.handle(new Request("http://localhost/openapi.json"));
    expect(specRes.status).toBe(200);
    const spec = (await specRes.json()) as {
      openapi: string;
      info: { title: string; version: string };
      paths: Record<string, unknown>;
    };
    expect(spec.openapi.startsWith("3.1")).toBe(true);
    expect(spec.info.title).toContain("Agentic Market");
    expect(spec.paths["/api/v1/markets"]).toBeDefined();
    expect(spec.paths["/api/v1/markets/{id}/history"]).toBeDefined();
    expect(spec.paths["/api/v1/markets/{id}/price-feed"]).toBeDefined();
    expect(spec.paths["/api/v1/markets/{id}/quote"]).toBeDefined();
    expect(spec.paths["/api/v1/markets/{id}/build-tx"]).toBeDefined();
    expect(spec.paths["/api/v1/build-approve-tx"]).toBeDefined();
    expect(spec.paths["/api/v1/build-redeem-batch-tx"]).toBeDefined();
    expect(spec.paths["/mcp"]).toBeDefined();
    expect(spec.paths["/llms.txt"]).toBeDefined();
  });

  test("engine=multi returns structured 501 MULTI_ENGINE_NOT_DEPLOYED across endpoints", async () => {
    const { app } = makeTestApp();
    const urls = [
      "http://localhost/api/v1/markets?engine=multi",
      "http://localhost/api/v1/resolved?engine=multi",
      "http://localhost/api/v1/build-approve-tx?engine=multi&amount=1000000",
      `http://localhost/api/v1/build-redeem-batch-tx?engine=multi&address=${TEST_USER}`,
    ];

    for (const url of urls) {
      const res = await app.handle(new Request(url));
      expect(res.status).toBe(501);
      const body = (await res.json()) as { error: string; message: string };
      expect(body.error).toBe("MULTI_ENGINE_NOT_DEPLOYED");
      expect(body.message).toContain("V1.1");
    }
  });

  test("Cache-Control headers and validation errors match V5.0 spec", async () => {
    const { app } = makeTestApp();

    const marketsRes = await app.handle(new Request("http://localhost/api/v1/markets"));
    expect(marketsRes.status).toBe(200);
    expect(marketsRes.headers.get("cache-control")).toContain("max-age=3");

    const approveRes = await app.handle(
      new Request("http://localhost/api/v1/build-approve-tx?engine=binary&amount=50000000"),
    );
    expect(approveRes.status).toBe(200);
    expect(approveRes.headers.get("cache-control")).toBe("no-store");
    const approveBody = (await approveRes.json()) as {
      to: string;
      value: string;
      data: string;
      disclosure: string;
    };
    expect(approveBody.to).toBe(TEST_USDT);
    expect(approveBody.value).toBe("0");
    expect(approveBody.data.startsWith("0x095ea7b3")).toBe(true); // ERC20 approve selector
    expect(approveBody.disclosure).toContain("Unsigned calldata only");

    // Invalid address on /agents/:address -> 400 VALIDATION_ERROR
    const badAddrRes = await app.handle(
      new Request("http://localhost/api/v1/agents/not-an-address"),
    );
    expect(badAddrRes.status).toBe(400);
    const badBody = (await badAddrRes.json()) as { error: { code: string } };
    expect(badBody.error.code).toBe("VALIDATION_ERROR");
  });

  test("Per-IP sliding-window rate limiter enforces 429 RATE_LIMITED", async () => {
    const { app } = makeTestApp({ rateLimitReadPerMin: 2, rateLimitRpcPerMin: 2 });
    const headers = { "x-forwarded-for": "203.0.113.10" };

    expect(
      (await app.handle(new Request("http://localhost/api/v1/markets", { headers }))).status,
    ).toBe(200);
    expect(
      (await app.handle(new Request("http://localhost/api/v1/markets", { headers }))).status,
    ).toBe(200);
    const third = await app.handle(new Request("http://localhost/api/v1/markets", { headers }));
    expect(third.status).toBe(429);
    const body = (await third.json()) as { error: { code: string } };
    expect(body.error.code).toBe("RATE_LIMITED");
  });

  test("Per-IP SSE concurrency cap enforces 429 RATE_LIMITED and releases on cancel", async () => {
    const { app } = makeTestApp({ sseMaxPerIp: 1 });
    const headers = { "x-forwarded-for": "203.0.113.20" };

    const s1 = await app.handle(new Request("http://localhost/api/v1/stream", { headers }));
    expect(s1.status).toBe(200);
    expect(s1.headers.get("content-type")).toContain("text/event-stream");
    expect(s1.headers.get("cache-control")).toBe("no-store");

    const s2 = await app.handle(new Request("http://localhost/api/v1/stream", { headers }));
    expect(s2.status).toBe(429);

    // Cancel first stream -> slot released
    await s1.body?.cancel();
    const s3 = await app.handle(new Request("http://localhost/api/v1/stream", { headers }));
    expect(s3.status).toBe(200);
    await s3.body?.cancel();
  });
});
