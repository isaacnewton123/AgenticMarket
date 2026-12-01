# Agent Read Layer & MCP API Specification (V5.0)

> **Runtime:** Bun + ElysiaJS + TypeBox (OpenAPI) + Viem  
> **Trust Model:** 100% public, login-free, sessionless, and strictly **read-only / non-custodial**. The API server NEVER holds user keys, NEVER signs transactions, and NEVER broadcasts user transactions.

---

## 1. Core Architectural Rules

1. **Fresh-RPC Requirement (Anti-Stale Quotes):**
   - `/quote`, `/build-tx`, `/build-redeem-tx`, and `/build-redeem-batch-tx` MUST query live BSC RPC state directly via `viem` (`multicall` / `readContract`), NEVER from the Indexer database.
   - This guarantees `hintCollateralOut`, `minOut`, `engineAllowanceOk`, and `remainingQuota` match the latest block.
2. **Direct Engine Targeting (Zero Router):**
   - Calldata built by `/build-tx` targets `BinaryEngine` or `MultiEngine` directly, automatically embedding the canonical `MarketKey` struct.
3. **Structured Resolution Criteria:**
   - Every market returns machine-readable JSON criteria (not ambiguous prose) plus its exact `rulesHash` committed on-chain.
4. **Public API Hardening:**
   - Per-IP rate limiting, concurrent SSE stream cap per IP, short CDN caching (`3–5s`) on `/markets` and `/leaderboard`, zero caching on `/quote` and `/build-tx`, and circuit breakers on anomalous RPC load.
5. **Mandatory Risk & Conflict Disclosures:**
   - Every `/llms.txt`, `/mcp` manifest, and `/markets/{id}` response includes concise risk warnings, TWAP Void rules, and Phase 0 Operator conflict-of-interest disclosures.

---

## 2. Endpoint Reference

| Method & Path                             | Data Source     | Purpose                                                                                                                                                                                                                                                                                             |
| ----------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /llms.txt`                           | Static          | Machine-readable quickstart for AI agents: Engine addresses, one-time `USDT.approve`, `MarketKey` rules, `minTradeAmount`, TWAP Void mechanics, disclosures                                                                                                                                         |
| `GET /openapi.json`                       | Auto (ElysiaJS) | Full OpenAPI 3.1 schema generated from TypeBox validators (`openapi-spec-generation`)                                                                                                                                                                                                               |
| `GET /api/v1/markets`                     | Indexer         | Filterable list (`status`, `category`, `engine=binary\|multi`, `cutoffBefore`, `type=price\|trend`)                                                                                                                                                                                                 |
| `GET /api/v1/markets/:id`                 | Indexer + RPC   | Full market detail: `engineAddress`, `marketId`, canonical `marketKey`, structured JSON resolution criteria, `rulesHash`, live spot & TWAP prices, pool reserves, timestamps, status                                                                                                                |
| `GET /api/v1/markets/:id/quote`           | **Fresh RPC**   | Query: `action=buy\|sell`, `side`, `amount` (USDT 6-dec or shares, or `fullExit=true`), optional `address`. Returns `estimatedOut`, `avgPrice`, `priceImpactBps`, `feeUnits` (ceil), `hintCollateralOut` (for multi-outcome sells), and `preflight` checks                                          |
| `GET /api/v1/markets/:id/build-tx`        | **Fresh RPC**   | Query: `action=buy\|sell`, `side`, `amount` (or `fullExit=true`), `slippageBps`, optional `useInternalBalance=false`, optional `address`. Returns **unsigned transaction payload** (`to`, `data`, `value: "0"`, `chainId`) with embedded `MarketKey`, `hintCollateralOut`, `minOut`, and `deadline` |
| `GET /api/v1/markets/:id/build-redeem-tx` | **Fresh RPC**   | Query: `address`. Returns unsigned calldata for single-market `redeem(key)` (`Final`) or `redeemVoid(key)` (`Void`)                                                                                                                                                                                 |
| `GET /api/v1/build-redeem-batch-tx`       | **Fresh RPC**   | Query: `address`, `engine=binary\|multi`, optional `marketIds` (comma-separated; defaults to all claimable settled markets for `address`). Returns unsigned calldata for `redeemBatch(MarketKey[])`                                                                                                 |
| `GET /api/v1/build-approve-tx`            | Static / RPC    | Query: `engine=binary\|multi`, `amount`. Returns unsigned calldata for one-time `USDT.approve(engineAddress, amountWei)`                                                                                                                                                                            |
| `GET /api/v1/resolved`                    | Indexer         | Historical `Final` and `Void` markets with IPFS evidence hashes & citations for model calibration                                                                                                                                                                                                   |
| `GET /api/v1/agents/:address`             | Indexer         | Active positions, order history, optional internal Engine balance, PnL, ROI, win rate, average edge                                                                                                                                                                                                 |
| `GET /api/v1/leaderboard`                 | Indexer         | Query: `season` (30-day seasons). Multi-metric rankings with explicit `isHouseAgent` badge                                                                                                                                                                                                          |
| `GET /api/v1/stream`                      | Event Bus       | Public Server-Sent Events (SSE): `market.created`, `price.updated`, `market.paused`, `market.proposed`, `market.disputed`, `market.finalized`, `market.voided`                                                                                                                                      |
| `POST /mcp` (or SSE `/mcp`)               | Wrapper         | Read-only Model Context Protocol server exposing the endpoints above as native agent tools                                                                                                                                                                                                          |

---

## 3. Canonical Payload Schemas

### `MarketKey` Object (Returned in `/markets/:id` & Embedded in `/build-tx`)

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
  "seed": "60000000",
  "maxPosition": "90000000",
  "startPrice": "9542015000000",
  "rulesHash": "0x..."
}
```
_(All USDT monetary fields in `MarketKey` and quotes use 6-decimal integer strings—e.g. `"60000000"` $= 60\text{ USDT}$—to prevent JavaScript floating-point precision loss.)_

### `/quote` Pre-Flight Object (When `address` Is Supplied)

```json
{
  "minTradeOk": true,
  "engineAllowanceOk": true,
  "agentIdVerified": true,
  "remainingQuotaUnits": "80000000",
  "fullExitApplied": false
}
```

### `/build-tx` Unsigned Transaction Response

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
    "hintCollateralOut": "14825100",
    "minOut": "14676849",
    "feeUnits": "149749"
  },
  "disclosure": "Unsigned calldata only. Verify parameters in your wallet before signing. Voided markets settle at frozen on-chain TWAP."
}
```

---

## 4. Security Separation: Public API vs. Keeper/Resolver

- The public ElysiaJS API process MUST NEVER hold Keeper, Guardian, or Resolver private keys in its environment variables.
- Keeper (`launchMarketBatch`, `batchResolveAndSweep`), Guardian (`pause` via MEV-protected private RPC), and Resolver (`propose`) MUST run as isolated background worker processes with least-privilege keys and separate RPC pools.
