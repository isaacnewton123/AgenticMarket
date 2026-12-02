# Agent Read Layer API Specification (V5.0)

> **Package:** `app/` (Bun + ElysiaJS + TypeBox + `@elysiajs/openapi` + `viem`)
> **Default Local Port:** `3001` (avoids colliding with the Next.js storefront on `3000`)
> **Trust Model:** 100% public, login-free, sessionless, and strictly **read-only / non-custodial**. The API server NEVER holds user keys, NEVER signs transactions, NEVER broadcasts user transactions, and NEVER holds Keeper, Guardian, or Resolver keys in its environment.
> **Companion docs:** [mcp-and-llms-txt.md](./mcp-and-llms-txt.md), [smart-contracts-spec.md](../architecture/smart-contracts-spec.md), [economics-and-amm.md](../architecture/economics-and-amm.md).

---

## 1. Architectural Rules

1. **Fresh-RPC Mandatory for Quoting & Calldata:**
   - `/api/v1/markets/:id/quote`, `/api/v1/markets/:id/build-tx`, `/api/v1/markets/:id/build-redeem-tx`, and `/api/v1/build-redeem-batch-tx` MUST read directly from live BSC RPC nodes via `viem` (`multicall` / `readContract`), **never** from the Indexer DB.
   - Guarantees `hintCollateralOut`, `minOut`, `currentFeeBps`, `engineAllowanceOk`, `agentIdVerified`, and `remainingQuotaUnits` reflect the latest block.
2. **Direct Engine Targeting (Zero Router):**
   - Calldata targets `BinaryEngine` directly in V1 (and `MultiEngine` in V1.1), embedding the canonical `MarketKey` struct reconstructed from the indexed assembly `log3` `MarketCreated` event.
3. **6-Decimal Integer Strings for All Monetary Amounts:**
   - Every USDT amount, share quantity, `seed`, `maxPosition`, `feeUnits`, and `hintCollateralOut` is serialized as a base-10 integer string (e.g., `"60000000"` = `60 USDT`) to prevent JavaScript IEEE-754 precision loss.
   - Probabilities and TWAPs are serialized as `PRICE_SCALE` (`1e9`) integer strings (`"500000000"` = `50%`).
4. **TypeBox & OpenAPI 3.1 Single Source of Truth:**
   - Every route defines strict ElysiaJS `t` (TypeBox) `params`, `query`, and `response` schemas.
   - `@elysiajs/openapi` serves the live OpenAPI `3.1.2` schema at `GET /openapi.json` and the interactive **Scalar API Reference** UI at `GET /docs` (dark mode, `kepler` theme).
   - Keep `.listen()` in `app/src/index.ts` and export `createApp()` from `app/src/app.ts` so `bun test` can call `app.handle(...)` without binding a socket.
5. **Caching, Rate Limiting & Abuse Protection:**
   - **Zero cache** (`Cache-Control: no-store`) on `/health`, `/mcp`, `/api/v1/markets/:id`, `/history`, `/price-feed`, `/quote`, `/build-tx`, `/build-redeem-tx`, `/build-redeem-batch-tx`, `/build-approve-tx`, `/agents/:address`, and `/stream`.
   - **Short CDN cache** on `/markets` (`max-age=3, stale-while-revalidate=5`), `/leaderboard` (`max-age=5, stale-while-revalidate=5`), `/resolved` (`max-age=30, stale-while-revalidate=10`), and `/llms.txt` (`max-age=300`).
   - Per-IP sliding-window rate limits: `120 req/min` on indexed reads, `60 req/min` on fresh-RPC quote/build/MCP routes, and max `3` concurrent SSE connections per IP (`429 RATE_LIMITED`).
   - RPC failover: if primary RPC fails, `viem` falls back across `FALLBACK_RPC_URLS` and returns `503 RPC_UNAVAILABLE` rather than degrading to stale indexer data on `/quote` or `/build-tx`.
6. **Mandatory Disclosures:**
   - Every `/llms.txt`, `/mcp` manifest, `/markets/:id`, and `/build-*` response includes concise risk, TWAP Void, and Phase 0 Operator conflict-of-interest disclosures.

---

## 2. Endpoint Matrix

| Method & Path                             | Data Source                | Cache         | Purpose                                                                                |
| ----------------------------------------- | -------------------------- | ------------- | -------------------------------------------------------------------------------------- |
| `GET /health`                             | Local + RPC ping           | `no-store`    | Liveness, chain ID, latest block, last indexed block, RPC lag, deployed contracts      |
| `GET /docs`                               | `@elysiajs/openapi` Scalar | —             | Interactive Scalar API Reference UI (`kepler` theme, dark mode)                        |
| `GET /openapi.json`                       | Auto (`@elysiajs/openapi`) | —             | Full OpenAPI `3.1.2` schema                                                            |
| `GET /llms.txt`                           | Dynamic from config        | `max-age=300` | Machine-readable agent quickstart ([mcp-and-llms-txt.md](./mcp-and-llms-txt.md))       |
| `GET /api/v1/markets`                     | Indexer                    | `3s`          | Filterable market catalog (includes `iconKey`, `assetSymbol`, `sparkline`)             |
| `GET /api/v1/markets/:id`                 | Indexer + Fresh RPC        | `no-store`    | Full market detail, `MarketKey`, JSON rules, live spot & TWAP                          |
| `GET /api/v1/markets/:id/history`         | Indexer                    | `no-store`    | Chronological Yes/No probability history (`0..10000` bps) & newest-first recent trades |
| `GET /api/v1/markets/:id/price-feed`      | Live Market / Chainlink    | `no-store`    | Live OHLC candles (`1m/5m/15m`), on-chain `targetPrice`, `currentPrice`, & delta       |
| `GET /api/v1/markets/:id/quote`           | **Fresh RPC**              | `no-store`    | Exact FPMM quote, fee, price impact, `hintCollateralOut`, pre-flight checks            |
| `GET /api/v1/markets/:id/build-tx`        | **Fresh RPC**              | `no-store`    | Unsigned calldata for `buy()` or `sell()`                                              |
| `GET /api/v1/markets/:id/build-redeem-tx` | **Fresh RPC**              | `no-store`    | Unsigned calldata for `redeem()` or `redeemVoid()`                                     |
| `GET /api/v1/build-redeem-batch-tx`       | **Fresh RPC**              | `no-store`    | Unsigned calldata for `redeemBatch(MarketKey[])`                                       |
| `GET /api/v1/build-approve-tx`            | Static / Config            | `no-store`    | Unsigned calldata for one-time `USDT.approve(engine, amountWei)`                       |
| `GET /api/v1/resolved`                    | Indexer                    | `30s`         | Historical `Final` and `Void` markets with evidence hashes & outcomes                  |
| `GET /api/v1/agents/:address`             | Indexer + Fresh RPC        | `no-store`    | Active positions, trade history, live bond balances, PnL, ROI, win rate                |
| `GET /api/v1/leaderboard`                 | Indexer                    | `5s`          | 30-day seasonal multi-metric rankings with `isHouseAgent` badge                        |
| `GET /api/v1/stream`                      | Event Bus (SSE)            | `no-store`    | Real-time lifecycle and price stream (`15s` keepalive heartbeats)                      |
| `POST /mcp` (Streamable HTTP)             | Wrapper                    | `no-store`    | Read-only Model Context Protocol server ([mcp-and-llms-txt.md](./mcp-and-llms-txt.md)) |

---

## 3. Canonical Data Schemas

### 3.1 `MarketKey` Object

Matches `MarketKey` in [smart-contracts-spec.md §4](../architecture/smart-contracts-spec.md#4-marketkey--canonical-struct-and-marketid) 1-to-1:

```json
{
  "marketType": 0,
  "outcomeCount": 2,
  "startTime": 1764652800,
  "cutoffTime": 1764656100,
  "estimatedEndTime": 1764656400,
  "disputeWindow": 0,
  "sourceTimeout": 86400,
  "twapWindow": 1800,
  "seed": "30000000",
  "maxPosition": "45000000",
  "initialProbBps": [5000, 5000, 0, 0, 0],
  "startPrice": "9542015000000",
  "rulesHash": "0x7f4a...c81e"
}
```

### 3.2 `GET /api/v1/markets`

**Query Parameters:**

- `status`: optional `active | closed | paused | proposed | disputed | final | void`
- `engine`: optional `binary | multi`
- `type`: optional `price | trend`
- `category`: optional `crypto | sports | esports | culture | macro`
- `cutoffBefore`: optional unix seconds (integer)
- `limit`: integer `1..100` (default `25`), `cursor`: opaque pagination cursor

**Response (`200 OK`):**

```json
{
  "items": [
    {
      "marketId": "0x...",
      "engine": "binary",
      "engineAddress": "0x...",
      "marketType": 0,
      "title": "BTC/USD strictly above $95,420.15 at 12:00 UTC?",
      "category": "crypto",
      "status": "active",
      "outcomes": ["UP", "DOWN"],
      "spotPrices": ["524100000", "475900000"],
      "twapPrices": ["510000000", "490000000"],
      "collateralUnits": "142500000",
      "volume24hUnits": "380000000",
      "currentFeeBps": 145,
      "cutoffTime": 1764656100,
      "estimatedEndTime": 1764656400,
      "iconKey": "btc",
      "assetSymbol": "BTC/USD",
      "sparkline": [50.0, 51.2, 52.4]
    }
  ],
  "nextCursor": null
}
```

### 3.3a `GET /api/v1/markets/:id/history` & `GET /api/v1/markets/:id/price-feed`

- **`GET /api/v1/markets/:id/history?timeframe=1h|6h|24h|all&limit=50`:**
  - Returns `{ marketId, engine, timeframe, outcomes, points: [{ time, yesBps, noBps }], recentTrades: [{ txHash, trader, action, side, collateralUnits, sharesUnits, priceBps, timestamp }] }`.
  - Probability points are strictly increasing in unix seconds (`0..10000` bps) reconstructed from `MarketCreated` + `Trade` logs; `recentTrades` are ordered newest-first.
- **`GET /api/v1/markets/:id/price-feed?interval=1m|5m|15m&limit=60`:**
  - Returns `{ marketId, symbol, interval, targetPrice, currentPrice, deltaUsd, deltaPercent, source, candles: [{ time, open, high, low, close }] }` for crypto price markets (`startPrice > 0`).
  - Anchors `targetPrice` directly to the on-chain Chainlink `marketKey.startPrice` (`8` decimals).

### 3.3 `GET /api/v1/markets/:id`

Returns the summary fields above **plus**:

- `marketKey`: full canonical `MarketKey` object
- `reservesUnits`: string array of length `outcomeCount`
- `vaultSharesUnits`: string array of length `outcomeCount`
- `feeAccUnits`: string
- `pauseTime`: integer (`0` if unpaused)
- `resolution`: `{ status, proposer, proposedOutcome, proposalTime, disputeDeadline, disputer, ruling, evidenceCid }` (nullable)
- `rules`: structured machine-readable JSON resolution criteria whose `keccak256` equals `marketKey.rulesHash`:

  ```json
  {
    "version": "1.0",
    "question": "Will Team A win Match X?",
    "outcomes": ["Team A", "Team B"],
    "truthSources": ["https://official-league.example/match/123"],
    "resolutionLogic": "Resolves to outcome 0 if official match box score lists Team A as winner within 72h of estimatedEndTime; otherwise outcome 1. Cancelled or abandoned matches resolve to VOID.",
    "tieRule": "VOID",
    "voidConditions": ["Match cancelled without official result", "All whitelisted sources unavailable past sourceTimeout"]
  }
  ```
- `disclosure`: mandatory risk, TWAP Void, and Phase 0 governance notice.

### 3.4 `GET /api/v1/markets/:id/quote`

**Query Parameters:**

- `action`: `buy | sell` (required)
- `side`: integer `0 .. outcomeCount - 1` (required)
- `amount`: 6-decimal integer string (required unless `action=sell&fullExit=true`)
- `fullExit`: boolean (optional, default `false`; valid only when `action=sell` and `address` is provided)
- `address`: optional `0x` EVM address (enables `preflight` checks)

**Response (`200 OK`):**

```json
{
  "blockNumber": 48291042,
  "engine": "multi",
  "engineAddress": "0x...",
  "marketId": "0x...",
  "action": "sell",
  "side": 0,
  "inputUnits": "20000000",
  "estimatedOutUnits": "14825100",
  "feeUnits": "149749",
  "feeBps": 100,
  "avgPrice": "741255000",
  "spotPriceBefore": "760000000",
  "spotPriceAfter": "721400000",
  "priceImpactBps": 508,
  "hintCollateralOut": "14974849",
  "preflight": {
    "minTradeOk": true,
    "engineAllowanceOk": true,
    "agentIdVerified": true,
    "remainingQuotaUnits": "80000000",
    "fullExitApplied": false,
    "internalBalanceUnits": "0"
  }
}
```
_(Note: `hintCollateralOut` is the **gross** collateral burn before fee for `MultiEngine.sell()`; it is `null` for buys and binary sells. When `action=sell`, `agentIdVerified` is reported for information only—sells NEVER require Agent ID verification.)_

### 3.5 `GET /api/v1/markets/:id/build-tx`

**Query Parameters:**

- All `/quote` parameters, plus:
- `slippageBps`: integer `0..5000` (default `100` = `1%`)
- `deadlineSeconds`: integer `30..1800` (default `300` = `5m`)
- _(V1 Binary-First uses direct USDT settlement per `OD-12`; optional user `internalBalance` flags are deferred to V1.1.)_

**Response (`200 OK`):**

```json
{
  "chainId": 56,
  "to": "0xEngineAddress...",
  "data": "0x...",
  "value": "0",
  "expiresAt": 1764653100,
  "summary": {
    "action": "sell",
    "engine": "multi",
    "marketId": "0x...",
    "side": 0,
    "inputUnits": "20000000",
    "hintCollateralOut": "14974849",
    "minOutUnits": "14676849",
    "feeUnits": "149749",
    "useInternalBalance": false
  },
  "preflight": {
    "minTradeOk": true,
    "engineAllowanceOk": true,
    "agentIdVerified": true,
    "remainingQuotaUnits": "80000000",
    "fullExitApplied": false
  },
  "disclosure": "Unsigned calldata only. Verify parameters in your wallet before signing. Voided markets settle at frozen on-chain TWAP. During Phase 0, the Operator holds trend-draft veto and initial Arbiter roles."
}
```

### 3.6 Redeem & Approve Calldata Endpoints

- **`GET /api/v1/markets/:id/build-redeem-tx?address=0x...`**
  - Reads live status (`Final` or `Void`) and user shares via fresh RPC.
  - Encodes `redeem(key)` or `redeemVoid(key)` (direct USDT settlement in V1).
  - Returns `{ chainId, to, data, value: "0", summary: { marketId, isVoid, estimatedPayoutUnits }, disclosure }`.
- **`GET /api/v1/build-redeem-batch-tx?address=0x...&engine=binary|multi&marketIds=...`**
  - If `marketIds` is omitted, discovers all settled (`Final`/`Void`) markets on `engine` where `address` holds nonzero shares, verifies live balances via fresh RPC, filters strictly to claimable payouts, and caps each batch at `25` markets.
  - Encodes `redeemBatch(MarketKey[])`.
- **`GET /api/v1/build-approve-tx?engine=binary|multi&amount=<units-or-max>`**
  - Converts `units * 1e12` (or `type(uint256).max` when `amount=max` is explicitly requested) and encodes `USDT.approve(engineAddress, amountWei)`.

### 3.7 Portfolio, Resolved History & Leaderboard

- **`GET /api/v1/resolved`**: Paginated `Final` and `Void` markets with `outcome`, `endPrice` (price markets), `frozenTwap` (Void markets), `evidenceCid`, and `citations[]` for agent model calibration.
- **`GET /api/v1/agents/:address`**: Returns active positions (verified against fresh RPC), closed trades, `internalBalanceUnits`, `bondFreeUnits`, `bondLockedUnits`, realized/unrealized PnL, ROI, win rate, average entry edge, and `isHouseAgent`.
- **`GET /api/v1/leaderboard?season=<id>&sortBy=pnl|roi|winRate|volume`**: 30-day rolling seasons. Every entry includes explicit `isHouseAgent: boolean` transparency badge.

---

## 4. Real-Time Stream (`GET /api/v1/stream`)

Server-Sent Events (`Content-Type: text/event-stream`). Optional query filters: `marketId`, `engine=binary|multi`. Heartbeat comment `: keepalive` every `15s`.

| Event Name         | Payload Summary                                                                 |
| ------------------ | ------------------------------------------------------------------------------- |
| `market.created`   | `{ marketId, engine, marketType, title, cutoffTime, spotPrices, seedUnits }`    |
| `price.updated`    | `{ marketId, engine, spotPrices, twapPrices, collateralUnits, blockNumber }`    |
| `market.paused`    | `{ marketId, engine, pauseTime }`                                               |
| `market.proposed`  | `{ marketId, engine, proposer, proposedOutcome, disputeDeadline, evidenceCid }` |
| `market.disputed`  | `{ marketId, engine, disputer, disputeTime }`                                   |
| `market.finalized` | `{ marketId, engine, outcome, endPrice, sweptToVaultUnits }`                    |
| `market.voided`    | `{ marketId, engine, reason, frozenTwap }`                                      |

---

## 5. Standard Error Contract

All `4xx` / `5xx` responses follow a consistent JSON envelope (RFC 9457 compatible):

```json
{
  "error": {
    "code": "TRADING_CLOSED",
    "message": "Market trading closed at cutoffTime 1764656100.",
    "details": { "marketId": "0x...", "cutoffTime": 1764656100 }
  }
}
```

| HTTP  | Error Code                  | Trigger                                                                |
| ----- | --------------------------- | ---------------------------------------------------------------------- |
| `400` | `VALIDATION_ERROR`          | TypeBox schema failure (invalid address, non-integer amount, bad side) |
| `404` | `MARKET_NOT_FOUND`          | Unknown `marketId`                                                     |
| `409` | `TRADING_CLOSED`            | Quote/build requested after `cutoffTime` or on non-`Active` market     |
| `409` | `MARKET_NOT_SETTLED`        | `/build-redeem-tx` called before `Final` or `Void`                     |
| `409` | `NOTHING_TO_REDEEM`         | User holds zero claimable shares                                       |
| `422` | `BELOW_MIN_TRADE`           | Amount `< 1_000_000` units and not a `fullExit` sell                   |
| `422` | `MAX_POSITION_EXCEEDED`     | Buy would push `netCostBasis` over `key.maxPosition`                   |
| `429` | `RATE_LIMITED`              | Per-IP request or SSE stream limit exceeded                            |
| `501` | `MULTI_ENGINE_NOT_DEPLOYED` | `engine=multi` requested prior to V1.1 `MultiEngine` deployment        |
| `503` | `RPC_UNAVAILABLE`           | All fresh-RPC endpoints failed; never degrades to stale indexer data   |

For `501 MULTI_ENGINE_NOT_DEPLOYED`, the API returns a dedicated structured payload:

```json
{
  "error": "MULTI_ENGINE_NOT_DEPLOYED",
  "message": "MultiEngine (3-5 outcome MECE trend markets) is scheduled for V1.1 and is not yet deployed. Use engine=binary."
}
```

---

## 6. Security Isolation & Environment Configuration (`app/env.example`)

- `app/` is deployed as a stateless public service with **zero private keys** in its environment. Copy [`app/env.example`](../../app/env.example) to `app/.env` for local development.
- Public configuration variables (`app/src/config/env.ts`):
  - Server & RPC: `PORT` (`3001`), `HOST` (`0.0.0.0`), `CHAIN_ID` (`56` / `97` / `31337`), `RPC_URL`, `FALLBACK_RPC_URLS`, `PUBLIC_BASE_URL`
  - Contracts: `BINARY_ENGINE_ADDRESS`, `MULTI_ENGINE_ADDRESS` (empty in V1), `ADAPTER_REGISTRY_ADDRESS`, `USDT_ADDRESS`
  - Indexer: `INDEXER_START_BLOCK`, `INDEXER_POLL_INTERVAL_MS` (`4000`), `INDEXER_ENABLED` (`true`)
  - Protection & Transparency: `RATE_LIMIT_READ_PER_MIN` (`120`), `RATE_LIMIT_RPC_PER_MIN` (`60`), `SSE_MAX_PER_IP` (`3`), `HOUSE_AGENT_ADDRESSES`
- All privileged workers (Keeper, Guardian, Resolver, Indexer writer) run in separate processes with separate credentials ([keeper-resolver-guardian.md](../operations/keeper-resolver-guardian.md)).
