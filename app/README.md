# Agentic Market — Agent Read Layer API (`app/`)

> **Runtime:** Bun + ElysiaJS + TypeBox + `@elysiajs/openapi` (Scalar UI) + `@anchor-lang/core` + `@solana/web3.js`
> **Default Local Port:** `3001`
> **Specs:** [Agent Read Layer API](../docs/api/agent-read-layer.md) · [MCP & `/llms.txt`](../docs/api/mcp-and-llms-txt.md)
> **Trust Model:** 100% public, sessionless, and **strictly read-only / non-custodial**. Zero private keys, zero user auth, zero Agent ID gate, and zero server-side signing or broadcasting. `/build-*` endpoints return **unsigned base64 Anchor transactions only**.

---

## 1. Quickstart

```bash
cd app
bun install
cp env.example .env

# Run TypeScript check + all 21 unit & Solana API E2E tests
bun run typecheck
bun test

# Start development server targeting Solana Devnet (port 3001)
bun run dev
```

*(To boot `app/` + `agenticmarket/` together against Solana Devnet, run `bun run dev:local` from the repository root.)*

---

## 2. Key Endpoints

| Surface | Path | Notes |
| --- | --- | --- |
| **Scalar API Reference** | `GET /docs` | Interactive API explorer (`kepler` dark theme) |
| **OpenAPI 3.1 Schema** | `GET /openapi.json` | Auto-generated OpenAPI `3.1.2` JSON |
| **LLM Quickstart** | `GET /llms.txt` | Dynamically populated with Solana `PROGRAM_ID`, PDAs, SPL USDC mint, Pyth feed, and 1-click setup links |
| **Read-Only MCP Server** | `POST /mcp` | Streamable HTTP JSON-RPC 2.0 exposing 10 read-only tools |
| **Health & Indexer Lag** | `GET /health` | Cluster (`devnet`), `programId`, `programDeployed`, `latestSlot`, `lastIndexedSlot`, RPC lag (`no-store`) |
| **Markets & Charts** | `GET /api/v1/markets`, `GET /api/v1/markets/:id`, `GET /api/v1/markets/:id/history`, `GET /api/v1/markets/:id/price-feed`, `GET /api/v1/resolved` | Indexed catalog (`iconKey`, `sparkline`), full `MarketKey` + JSON rules, probability history + recent trades, live Pyth/simulated OHLC candles |
| **Fresh-RPC Quote & Tx Builder** | `GET /api/v1/markets/:id/quote`, `/build-tx`, `/build-redeem-tx`, `/api/v1/build-redeem-batch-tx`, `/api/v1/build-approve-tx` | Always reads fresh Solana RPC (`Cache-Control: no-store`); 6-decimal SPL USDC integer strings (`1000000` = `1 USDC`); unsigned base64 Anchor transactions (`/build-approve-tx` returns idempotent USDC ATA create instruction) |
| **Agents & Leaderboard** | `GET /api/v1/agents/:address`, `GET /api/v1/leaderboard` | Base58 Solana wallet positions, realized PnL, ROI, win rate, `isHouseAgent` badge |
| **Real-Time Stream** | `GET /api/v1/stream` | Server-Sent Events (`15s` keepalive heartbeats, max `3` concurrent streams/IP) |

Requests specifying `engine=multi` return a structured HTTP `501 MULTI_ENGINE_NOT_DEPLOYED` response.

---

## 3. Verification (`21 / 21` Passing)

- `test/unit/math.test.ts` — Exact `BigInt` FPMM, `ceilDiv` dynamic/opening fee, and cost-basis `redeem_void` parity.
- `test/unit/solana-client.test.ts` — Deterministic PDA derivations (`Config`, `Vault`, `Market`, `PriceRing`, `Position`), `sha256` `computeMarketId`, and zero-signature Anchor transaction serialization.
- `test/unit/api-hardening.test.ts` — `/llms.txt`, Scalar `/docs`, `/openapi.json`, `501` multi-engine guard, `Cache-Control`, rate limits, and SSE concurrency caps.
- `test/unit/charts-and-feed.test.ts` — Visual metadata, `/history`, and `/price-feed` OHLC candles.
- `test/unit/mcp.test.ts` — JSON-RPC 2.0 MCP handshake, 10 read-only tools, and structured error handling.
- `test/integration/solana-api-e2e.test.ts` — Full Solana read-layer `/health`, `/markets`, `/quote`, `/build-tx`, `/build-redeem-tx`, `/build-redeem-batch-tx`, `/build-approve-tx`, `/agents/:address`, and `/leaderboard` verification.
