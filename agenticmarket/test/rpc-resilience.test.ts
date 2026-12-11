import { afterEach, describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fetchMarketDetail, submitFaucetClaim } from "../lib/api";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (entry.endsWith(".ts") || entry.endsWith(".tsx")) {
      results.push(full);
    }
  }
  return results;
}

describe("Storefront API Resilience & Zero Direct Browser RPC", () => {
  it("retries transient GET 429/503 responses and recovers cleanly", async () => {
    let attempts = 0;
    globalThis.fetch = (async () => {
      attempts += 1;
      if (attempts < 3) {
        return new Response(
          JSON.stringify({ error: { code: "RPC_UNAVAILABLE", message: "429 upstream" } }),
          { status: attempts === 1 ? 429 : 503, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ marketId: "0xabc", title: "Will BTC be above $50,000.00 at 12:00 UTC?" }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const res = await fetchMarketDetail("0xabc");
    expect(res.ok).toBe(true);
    expect(attempts).toBe(3);
  });

  it("does NOT auto-retry non-idempotent POST requests such as faucet claims on 503", async () => {
    let attempts = 0;
    globalThis.fetch = (async () => {
      attempts += 1;
      return new Response(
        JSON.stringify({ error: { code: "FAUCET_UNAVAILABLE", message: "busy" } }),
        { status: 503, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const res = await submitFaucetClaim({
      address: "11111111111111111111111111111111",
    });
    expect(res.ok).toBe(false);
    expect(attempts).toBe(1);
  });

  it("market detail page uses MarketRetryFallback instead of a 'Market Unavailable' dead-end", () => {
    const pageSrc = readFileSync(resolve(import.meta.dir, "../app/market/[id]/page.tsx"), "utf8");
    expect(pageSrc).toContain("MarketRetryFallback");
    expect(pageSrc).not.toContain("Market Unavailable");
  });

  it("components contain zero direct browser-to-RPC URLs or web3 Connection calls", () => {
    const files = walkTsFiles(resolve(import.meta.dir, "../components"));
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      expect(src).not.toContain("api.devnet.solana.com");
      expect(src).not.toContain("helius-rpc.com");
      expect(src).not.toContain("new Connection(");
    }
  });
});
