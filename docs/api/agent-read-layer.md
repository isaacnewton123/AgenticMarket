# Agent Read Layer API Specification (`app/`)

> **Runtime:** Bun + ElysiaJS + TypeBox + `@elysiajs/openapi` (Scalar `/docs`) + `@anchor-lang/core@^1.2.2` + `@solana/web3.js@^1.98.0` + `@solana/spl-token@^0.4.15`
> **Default Local Port:** `3001` · **Cluster Default:** `devnet` (`https://api.devnet.solana.com`)
> **Security Mandate:** 100% public, sessionless, zero-custody, open wallet access (zero allowlists, zero login, no public `create_market`). `/build-*` endpoints return **unsigned base64 Anchor transactions only**.

---

## 1. Module Layout (`app/src/`)

- `config/env.ts` — Validates cluster (`devnet` | `localnet` | `mainnet-beta`), `PROGRAM_ID`, `USDC_MINT`, `PYTH_BTC_USD_FEED`, `PYTH_SOL_USD_FEED`, rate limits, and optional static catalog overrides.
- `solana/program.ts` + `solana/idl/agentic_market.json` — Synchronized Anchor IDL via `bun scripts/export-idl.ts`; `BorshCoder` serialization, deterministic PDA derivations (`deriveConfigPda`, `deriveVaultPda`, `deriveMarketPda`, `derivePriceRingPda`, `derivePositionPda`, `deriveUsdcAta`), `sha256` Commit-to-ID hasher (`computeMarketId`), Base58 address validation (`isValidSolanaAddress`), and `PriceUpdateV2` parser.
- `lib/solana.ts` + `lib/rpc-resilience.ts` — `SolanaReadClient` powered by `ResilientRpcExecutor` (OrbitFlare `x-api-key` header auth + `https://devnet.rpc.orbitflare.com` normalization + automatic `https://api.devnet.solana.com` Devnet fallback, `disableRetryOnRateLimit: true`, `10s` timeout, exponential `429`/timeout cooldown + `5m` auth/whitelist cooldown with primary switchback), `getTransactionsForAddress` single-call Vault history with `maxSupportedTransactionVersion: 1`, `CoalescingTtlCache` (`getSlot` `1.5s`, `getBlockTime` `60s`, detail `2s`, Pyth spot `2.5s`), and `ManagedProgramWsSubscriber` (`25s` WS ping keepalive, `1s`–`30s` exponential backoff, toggleable via `WS_DISABLED=true`). All boot and error logs pass through `sanitizeUrlForLog` / `redactUrlSecrets`.
- `lib/math.ts` — Exact 6-decimal `BigInt` mirror of `program/programs/agentic_market/src/math.rs` (`calcBuy`, `calcSell`, `effectiveFeeBps`, `spotPricesBinary`, `redeem_void` prorating).
- `lib/tx-builder.ts` — Unsigned zero-signature `Transaction` serializer (`buildTradeTxPayload`, `buildRedeemTxPayload`, `buildRedeemBatchTxPayload`, `buildCreateUsdcAtaTxPayload`), attaching `recentBlockhash`, `lastValidBlockHeight`, and `instructions` metadata.
- `indexer/sync.ts`, `indexer/store.ts`, `indexer/event-bus.ts` — Indexes `Market` and `Position` PDAs plus transaction signature events (`TradeExecuted`, `MarketCreated`, `OutcomeProposed`, `OutcomeDisputed`, `MarketFinalized`, `MarketVoided`, `PositionRedeemed`), pushing live SSE events over `/api/v1/stream`.

---

## 2. Canonical Endpoints (Routes Preserved, Solana Payloads)

| Method & Path | Freshness / Cache | Description |
| --- | --- | --- |
| `GET /health` | `no-store` | Returns `chainId` (`"devnet"`), `cluster`, `version`, `gitSha`, `programId`, `programDeployed`, `rpcHealthy`, `latestSlot`, `lastIndexedSlot`, `indexerLagSlots`, `latestBlock`/`lastIndexedBlock`, and `contracts` (`programId`, `usdcMint`, `pythBtcUsdFeed`, `pythSolUsdFeed`, `configPda`, `vaultPda`) |
| `GET /docs` | Static/Dynamic | Interactive Scalar API Reference |
| `GET /openapi.json` | Dynamic | OpenAPI `3.1.2` schema generated from TypeBox route models |
| `GET /llms.txt` | `max-age=300` | Machine-readable Solana manifest |
| `GET /api/v1/markets` | `max-age=3` | Market directory with category, status, spot/TWAP probabilities, sparkline |
| `GET /api/v1/markets/:id` | `no-store` | Full `MarketDetail`, `marketKey`, structured `rules`, reserves, resolution metadata |
| `GET /api/v1/rules/:rulesHash` | `max-age=60` | Canonical published JSON resolution specification (`question`, `outcomes`, `truthSources`, `resolutionLogic`, `tieRule`, `voidConditions`) matching a market's SHA-256 `rulesHash` |
| `GET /api/v1/markets/:id/history` | `no-store` | Probability history & recent trades (`1h\|6h\|24h\|all`) |
| `GET /api/v1/markets/:id/price-feed` | `no-store` | Live OHLC candles (`source: "live-market" | "pyth-sim"`), `targetPrice`, `currentPrice` |
| `GET /api/v1/markets/:id/quote` | **Fresh RPC (`no-store`)** | FPMM quote + `preflight` (`minTradeOk`, `usdcAccountExists`, `engineAllowanceOk`, `remainingQuotaUnits`, `fullExitApplied`, `canExecute`, `blockingReasons` — returns `422` when unexecutable) |
| `GET /api/v1/markets/:id/build-tx` | **Fresh RPC (`no-store`)** | Unsigned base64 Anchor `buy` / `sell` transaction |
| `GET /api/v1/markets/:id/build-dispute-tx` | **Fresh RPC (`no-store`)** | Unsigned base64 Anchor `dispute(counter_evidence_hash)` transaction (`POST` also supported) |
| `GET /api/v1/markets/:id/build-redeem-tx` | **Fresh RPC (`no-store`)** | Unsigned base64 Anchor `redeem` or `redeem_void` transaction |
| `GET /api/v1/build-redeem-batch-tx` | **Fresh RPC (`no-store`)** | Multi-instruction batch `redeem` / `redeem_void` across up to 8 markets |
| `GET /api/v1/build-approve-tx` | **Fresh RPC (`no-store`)** | Idempotent `createAssociatedTokenAccountIdempotentInstruction` for SPL USDC (Solana requires zero token approvals; also exposed as MCP tool `build_create_ata_tx`) |
| `GET /api/v1/faucet/status` / `POST /api/v1/faucet/claim` | **Devnet-only (`no-store`)** | Isolated Devnet demo faucet proxy (`25.00 mock USDC + 0.02 SOL`, strictly blocked off Devnet) |
| `GET /api/v1/resolved` | `max-age=30` | Settled `Final` and `Void` market history |
| `GET /api/v1/agents/:address` | **Fresh RPC + Indexer (`no-store`)** | Solana Base58 wallet portfolio, SQLite trade history, live USDC/SOL balances, separated realized vs. unrealized PnL, win rate |
| `GET /api/v1/leaderboard` | `max-age=5` | Top wallets sorted by `pnl\|roi\|winRate\|volume` |
| `GET /api/v1/stream` | SSE (`no-store`) | Live SSE stream (`price.updated`, `market.created`, `market.paused`, `market.proposed`, `market.disputed`, `market.finalized`, `market.voided`), max `3` streams/IP |
| `POST /mcp` | `no-store` | Streamable HTTP JSON-RPC 2.0 MCP server (`11` read-only tools) |

---

## 3. Rate Limits & Hard Guards

- **In-Memory Sliding Windows:** `120 req/min` indexed reads, `60 req/min` fresh-RPC `/quote`, `/build-*`, `/mcp`.
- **`engine=multi` Guard:** Returns structured HTTP `501 MULTI_ENGINE_NOT_DEPLOYED`.
- **Fresh-RPC Fail-Closed on Execution Paths, Graceful Store Fallback on Reads:** If all configured Solana RPC nodes fail, `/quote` and `/build-*` strictly return HTTP `503 RPC_UNAVAILABLE` and never fall back to cached indexer balances. Read-only `GET /api/v1/markets/:id` gracefully returns the latest indexed snapshot (`staleFallback: true`) during transient RPC outages, while the storefront auto-retries GET calls (`429`/`502`/`503`/`504`) via the Read Layer API (`MarketRetryFallback`) without direct browser-to-RPC connections.
