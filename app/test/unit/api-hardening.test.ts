import { describe, expect, test } from "bun:test";
import { Keypair, Transaction } from "@solana/web3.js";
import { createApp } from "../../src/app.ts";
import { DEFAULT_DEVNET_USDC_MINT, DEFAULT_PROGRAM_ID } from "../../src/solana/program.ts";

const TEST_PROGRAM = DEFAULT_PROGRAM_ID;
const TEST_USDC = DEFAULT_DEVNET_USDC_MINT;
const TEST_USER = Keypair.generate().publicKey.toBase58();

function makeTestApp(rateLimitOverrides?: {
  rateLimitReadPerMin?: number;
  rateLimitRpcPerMin?: number;
  sseMaxPerIp?: number;
}) {
  return createApp({
    config: {
      chainId: "devnet",
      cluster: "devnet",
      programId: TEST_PROGRAM,
      usdcMint: TEST_USDC,
      indexerEnabled: false,
      rateLimitReadPerMin: rateLimitOverrides?.rateLimitReadPerMin ?? 120,
      rateLimitRpcPerMin: rateLimitOverrides?.rateLimitRpcPerMin ?? 60,
      sseMaxPerIp: rateLimitOverrides?.sseMaxPerIp ?? 2,
    },
  });
}

describe("Solana API Hardening, OpenAPI 3.1, Scalar /docs, /llms.txt & Rate Limits", () => {
  test("GET /llms.txt returns text/plain with Solana Program ID and zero legacy/Agent ID refs", async () => {
    const { app } = makeTestApp();
    const res = await app.handle(new Request("http://localhost/llms.txt"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    expect(res.headers.get("cache-control")).toContain("max-age=300");

    const text = await res.text();
    expect(text).toContain("Agentic Market (agenticmarket.fun)");
    expect(text).toContain(TEST_PROGRAM);
    expect(text).toContain(TEST_USDC);
    expect(text).toContain("solscan.io");
    expect(text).toContain("/docs");
    expect(text).toContain("/openapi.json");
    expect(text).toContain("/mcp");
    expect(text).toContain("/api/v1/rules/");
    expect(text).toContain("build_create_ata_tx");
    expect(text).toContain("/agent-setup/prompt.md");
    expect(text).toContain("/agent-setup/skill.md");
    expect(text).toContain("/history");
    expect(text).toContain("/price-feed");
    expect(text).toContain("/api/v1/portfolio/");
    expect(text).not.toContain("AdapterRegistry");
    expect(text).not.toContain("Binance");
    expect(text).not.toContain("BscScan");
    expect(text).not.toContain("Multi-Outcome Engine");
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
    expect(spec.paths["/api/v1/rules/{rulesHash}"]).toBeDefined();
    expect(spec.paths["/api/v1/markets/{id}/history"]).toBeDefined();
    expect(spec.paths["/api/v1/markets/{id}/price-feed"]).toBeDefined();
    expect(spec.paths["/api/v1/markets/{id}/quote"]).toBeDefined();
    expect(spec.paths["/api/v1/markets/{id}/build-tx"]).toBeDefined();
    expect(spec.paths["/api/v1/build-approve-tx"]).toBeDefined();
    expect(spec.paths["/api/v1/build-redeem-batch-tx"]).toBeDefined();
    expect(spec.paths["/api/v1/agents/{address}"]).toBeDefined();
    expect(spec.paths["/api/v1/portfolio/{address}"]).toBeDefined();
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

  test("Validation errors reject non-Solana addresses and /portfolio alias works", async () => {
    const { app } = makeTestApp();

    const marketsRes = await app.handle(new Request("http://localhost/api/v1/markets"));
    expect(marketsRes.status).toBe(200);
    expect(marketsRes.headers.get("cache-control")).toBe("no-store");

    const approveRes = await app.handle(
      new Request(
        `http://localhost/api/v1/build-approve-tx?engine=binary&amount=50000000&address=${TEST_USER}`,
      ),
    );
    expect(approveRes.status).toBe(200);
    expect(approveRes.headers.get("cache-control")).toBe("no-store");
    const approveBody = (await approveRes.json()) as {
      to: string;
      data: string;
      serializedTransaction: string;
      disclosure: string;
      summary: { approvalRequired: boolean };
    };
    expect(approveBody.to).toBe(TEST_USDC);
    expect(approveBody.summary.approvalRequired).toBe(false);
    expect(approveBody.disclosure).toContain("Unsigned Solana");
    const tx = Transaction.from(Buffer.from(approveBody.serializedTransaction, "base64"));
    expect(tx.signatures.every((s) => s.signature === null)).toBe(true);

    // Reject EVM 0x address on Solana /agents/:address & /portfolio/:address
    const badRes1 = await app.handle(
      new Request("http://localhost/api/v1/agents/0x1111111111111111111111111111111111111111"),
    );
    expect(badRes1.status).toBe(400);
    expect(((await badRes1.json()) as { error: { code: string } }).error.code).toBe(
      "VALIDATION_ERROR",
    );

    const portfolioRes = await app.handle(
      new Request(`http://localhost/api/v1/portfolio/${TEST_USER}`),
    );
    expect(portfolioRes.status).toBe(200);
    const portfolioJson = (await portfolioRes.json()) as { address: string };
    expect(portfolioJson.address).toBe(TEST_USER);

    // /api/v1/rules/:rulesHash serves canonical catalog rules and rejects unknown hash with 404
    const etfRulesHash = "0xf146baad8f0e5ce42bdf4c123865681af5536cf0361d5450ba9db31359f3de6f";
    const rulesRes = await app.handle(new Request(`http://localhost/api/v1/rules/${etfRulesHash}`));
    expect(rulesRes.status).toBe(200);
    const rulesBody = (await rulesRes.json()) as {
      rulesHash: string;
      rules: { question: string; truthSources: string[] };
    };
    expect(rulesBody.rulesHash).toBe(etfRulesHash);
    expect(rulesBody.rules.truthSources.length).toBeGreaterThan(0);

    const missingRulesRes = await app.handle(
      new Request(`http://localhost/api/v1/rules/0x${"ab".repeat(32)}`),
    );
    expect(missingRulesRes.status).toBe(404);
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

    await s1.body?.cancel();
    const s3 = await app.handle(new Request("http://localhost/api/v1/stream", { headers }));
    expect(s3.status).toBe(200);
    await s3.body?.cancel();
  });
});
