# Agentic Market — Agent Read Layer API (`app/`)

> **Runtime:** Bun + ElysiaJS + TypeBox + `@elysiajs/openapi` (Scalar UI) + `viem`
> **Default Local Port:** `3001`
> **Specs:** [Agent Read Layer API](../docs/api/agent-read-layer.md) · [MCP & `/llms.txt`](../docs/api/mcp-and-llms-txt.md)
> **Trust Model:** 100% public, sessionless, and **strictly read-only / non-custodial**. Zero private keys, zero user auth, zero server-side signing or broadcasting. `/build-*` endpoints return **unsigned calldata only**.

---

## 1. Quickstart

```bash
cd app
bun install
cp env.example .env

# Run TypeScript check + all 18 unit, charts/feed, MCP & live Cancun Anvil E2E tests
bun run typecheck
bun test

# Start development server (port 3001)
bun run dev
```

*(To boot Anvil + contracts + `app/` + `agenticmarket/` together in one command, run `bun run dev:local` from the repository root.)*

---

## 2. Key Endpoints

| Surface | Path | Notes |
| --- | --- | --- |
| **Scalar API Reference** | `GET /docs` | Interactive API explorer (`kepler` dark theme) |
| **OpenAPI 3.1 Schema** | `GET /openapi.json` | Auto-generated OpenAPI `3.1.2` JSON |
| **LLM Quickstart** | `GET /llms.txt` | Dynamically populated with deployed contracts, endpoints, and 1-click setup links |
| **Read-Only MCP Server** | `POST /mcp` | Streamable HTTP JSON-RPC 2.0 exposing 10 read-only tools |
| **Health & Indexer Lag** | `GET /health` | Chain ID, latest block, last indexed block, RPC lag, contract addresses (`no-store`) |
| **Markets & Charts** | `GET /api/v1/markets`, `GET /api/v1/markets/:id`, `GET /api/v1/markets/:id/history`, `GET /api/v1/markets/:id/price-feed`, `GET /api/v1/resolved` | Indexed catalog (`iconKey`, `sparkline`), full `MarketKey` + JSON rules, probability history + recent trades, live OHLC candles + target delta |
| **Fresh-RPC Quote & Tx Builder** | `GET /api/v1/markets/:id/quote`, `/build-tx`, `/build-redeem-tx`, `/api/v1/build-redeem-batch-tx`, `/api/v1/build-approve-tx` | Always reads fresh RPC (`Cache-Control: no-store`); 6-decimal integer string amounts (`1000000` = `1 USDT`); exact `BigInt` parity with `BinaryEngine` |
| **Agents & Leaderboard** | `GET /api/v1/agents/:address`, `GET /api/v1/leaderboard` | Active positions, bond balances, realized PnL, ROI, win rate, `isHouseAgent` badge |
| **Real-Time Stream** | `GET /api/v1/stream` | Server-Sent Events (`15s` keepalive heartbeats, max `3` concurrent streams/IP) |

Requests specifying `engine=multi` return a structured HTTP `501 MULTI_ENGINE_NOT_DEPLOYED` response until `MultiEngine` V1.1 deployment.

---

## 3. Verification (`18 / 18` Passing)

- `test/unit/math.test.ts` — Exact `BigInt` FPMM, `ceilDiv` dynamic/opening fee, and `INV-4` TWAP Void parity.
- `test/unit/api-hardening.test.ts` — `/llms.txt`, Scalar `/docs`, `/openapi.json`, `501` multi-engine guard, `Cache-Control`, rate limits, and SSE concurrency caps.
- `test/unit/charts-and-feed.test.ts` — Visual metadata, `/history`, and `/price-feed` OHLC candles.
- `test/unit/mcp.test.ts` — JSON-RPC 2.0 MCP handshake, 10 read-only tools, and structured error handling.
- `test/integration/anvil-e2e.test.ts` — Live Cancun Anvil + `BinaryEngine` indexing (`log3` `MarketCreated`) -> `/quote` -> `/build-approve-tx` -> `/build-tx` -> resolve -> `/build-redeem-batch-tx` with unit-for-unit on-chain parity.
