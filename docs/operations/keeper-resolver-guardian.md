# Off-Chain Operations: Keeper, Resolver, Arbiter, Guardian, Curator & Watcher (`workers/`)

> **Runtime:** Bun + `@anchor-lang/core` + `@solana/web3.js` + `@solana/spl-token` + `bun:sqlite`  
> **Test Status:** `62 / 62` passing across `12` test files (`workers/`)  
> **Security & Honesty Mandate:** Each `--mode` runs as an isolated worker process exposing HTTP `/health` (`GIT_SHA` + tick heartbeat). `watcher` and `curator` hold **zero private keys**. Code for P4 (`--mode=guardian` + 6 watcher operational alerts), P5 (unified `deploy/docker-compose.yml` + `deploy/redeploy.sh`), and P6 (`update_roles` + `Config.guardian` + `scripts/rotate-roles.ts`) is complete and verified; live Devnet continues using `3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY` until the operator runs `anchor upgrade` + `scripts/rotate-roles.ts` + `deploy/redeploy.sh`.

---

## 1. Worker Modes (`workers/src/index.ts`)

| Mode | Status | Keypair / Role | Responsibilities |
| --- | --- | --- | --- |
| `--mode=watcher` | **Complete (`P4`)** | *Zero keys (read-only)* | Audits `INV-1` (`vaultTokenUnits >= config.vault_balance + config.bond_balance`), verifies exact 6-decimal scaling, tracks active float & leaky-bucket utilization, and fires 6 operational webhook alerts (`RESOLVER_SOL_LOW`, `RESOLVER_USDC_LOW`, `FAUCET_BALANCE_LOW`, `MARKET_STUCK`, `MARKET_DISPUTED_PENDING_ARBITER`, `WORKER_HEARTBEAT_STALE`) |
| `--mode=keeper` | **Live** | `Config.keeper` | Early-open UTC-aligned BTC & SOL 1h/4h `Price1h`/`Price4h` launches (`+20m` / `+60m`), posts Pyth BTC/SOL observations into each market's `PriceRing` (`~120s`), and calls `close_trading` |
| `--mode=resolver` | **Live** | `Config.resolver` | Resolves closed BTC & SOL markets via `PriceRing` bracketing and `TrendBinary` event markets via parallel allowlisted LLM evidence + SHA-256 `evidenceHash` (`>= 2`-domain quorum) or `VOID` past `sourceTimeout` |
| `--mode=arbiter` | **Live (P1)** | `Config.arbiter` | Polls `Disputed` markets: deterministically arbitrates `Price1h`/`Price4h` markets from recorded `PriceRing` checkpoints (`arbitrate` + `finalize_and_sweep`); emits `ARBITER_MANUAL_REQUIRED` alerts for `TrendBinary` markets (`scripts/arbitrate.ts`) |
| `--mode=curator` | **Complete (`P3`)** | *Zero keys (draft-only)* | Drafts Phase-1 (`crypto` + `macro` only) event candidates via LLM into persistent `bun:sqlite` WAL store (`CURATOR_DB_PATH`), pre-flight checks truth sources, deduplicates topics, rate-limits calls — **never auto-launches** |
| `--mode=faucet` | **Live (Devnet-only)** | Isolated `FAUCET_KEYPAIR` | Serves `25.00 mock USDC + 0.02 SOL` test drips on `devnet` only (`CHAIN_ID=devnet` + Devnet genesis hash enforced) with SQLite wallet + visitor + salted IP (`ip_hash`) limits and pre-signed idempotency |
| `--mode=guardian` | **Complete (`P4`/`P6`)** | `Config.guardian` or `Config.authority` | Reads solvency on `publicRpcPool` and triggers global `pause(None)` exclusively via `PRIVATE_RPC_URL` **only** on `INV1_SOLVENCY_DEFICIT` or `MARKET_LEDGER_DRIFT` (never pauses on external RPC/API outages) |

---

## 2. Deterministic Pyth, Early-Open Keeper & `PriceRing` (`workers/src/services/price-engine.ts`)

- **Slot-Level Deduplication:** Because `marketId` is a SHA-256 hash of market parameters (including live Pyth strike price in `rulesHash`), live spot moves produce different IDs for the same UTC slot. Before launching any `Price1h` or `Price4h` slot, `runKeeperTick` scans all on-chain `Market` accounts via `rpcPool.getProgramAccounts` (failing closed on RPC error) and skips any `(asset, kind, endTime)` slot (for `BTC` and `SOL`) that already exists (`Slot already has a market`).
- **Early-Open Zero-Gap Schedule & Anti-Sniper Cutoffs:**
  - `Price1h` markets open `20` minutes before the previous slot ends (`start_time - 20m`, e.g., `:40` for the upcoming `:00` hour) while closing trading `20` minutes before `end_time` (`:40`).
  - `Price4h` markets open `60` minutes before the previous 4h slot ends (`+3h`) while closing trading `60` minutes before `end_time`.
  - Program validation (`MAX_EARLY_OPEN_1H = 1200`, `MAX_EARLY_OPEN_4H = 3600`) and on-chain `evaluate_oracle_sniper_guard` prevent stale-odds last-minute sniping while ensuring continuous liquidity with zero dead window.
- **Title Format:** `Will <BTC|SOL> be above $... at HH:MM UTC?` (for example, `Will BTC be above $46,543.97 at 16:00 UTC?` or `Will SOL be above $59.09 at 16:00 UTC?`).
- **Explicit `close_trading` & `PriceRing` Eviction Guard:** `runKeeperTick` submits `close_trading` once `nowSec >= cutoffTime`, and halts `post_price_checkpoint` writes whenever `ring.lastTimestamp > endTime` so `endTime` bracketing checkpoints stay intact inside the 64-entry ring.
- **Automated Settlement & `VOID` Fallback (`workers/src/lib/pyth.ts`):** `evaluatePriceMarketResolution` proposes `OUTCOME_UP` (`0`) or `OUTCOME_DOWN` (`1`) when a valid `(prev, next)` pair brackets `endTime` within `2 * priceHeartbeatSecs`, or `OUTCOME_VOID` (`2`) if permanently unbracketable/timed out, followed by permissionless `finalize_and_sweep`.

---

## 3. P1 Arbitration (`--mode=arbiter` & `scripts/arbitrate.ts`)

- **Price Markets (`Price1h` / `Price4h`):** `runArbiterTick` (`workers/src/services/arbiter.ts`) inspects each `Disputed` price market's `PriceRing` checkpoints and deterministically evaluates `endPrice >= startPrice` (`UP`) vs. `endPrice < startPrice` (`DOWN`), or `VOID` if checkpoints cannot bracket `endTime`. If the proposal matched Pyth, `arbitrate` upholds the proposal and forfeits the disputer's bond per program rules; if wrong, it flips the outcome. Verified live on Devnet market `0x243b10b8d60d6fb352dd58d4510b0fdb73ea03abba5e674570c854ea19608f30` (`Final / DOWN`).
- **Event Markets (`TrendBinary`):** Automated arbitration refuses to rule `TrendBinary` disputes (`ARBITER_MANUAL_REQUIRED` JSON alert); the operator resolves disputes manually using `bun scripts/arbitrate.ts`.

---

## 4. P2 Event Resolution, Live Fetchability & Backoff (`workers/src/services/event-evidence.ts`)

- **LLM Failover & Timeouts:**
  - `LLM_PRIMARY_MODEL` / `LLM_NIM_MODEL` default to `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` (`nvidia/nemotron-3.5-lightning-30b-a3b` and `nvidia/nemotron-3-ultra-550b-a55b` are also valid catalog IDs). `LLM_GEMINI_MODEL` defaults to `gemini-3.5-flash`.
  - `LLM_TIMEOUT_MS` defaults to `120000` (`120s`), kept strictly separate from `SOURCE_FETCH_TIMEOUT_MS` (default `12000`, `12s`).
- **Parallel Multi-Source Assessment & Quorum (`>= 2` Domains, `>= 1` Non-Wiki):**
  - Deduplicated allowlisted `truthSources` are fetched and evaluated concurrently (`Promise.all`), each isolated inside `<untrusted_source_data>` tags with deterministic `sanitizeUntrustedText` stripping and `0.0` resolver temperature.
  - Unanimous agreement across `>= 2` distinct allowlisted domains (including `>= 1` non-wiki source) produces a compact SHA-256 `evidenceHash` and submits `propose_outcome`. Verified live on Devnet event market `0x4e2583ccacd2f55466f70054a7259ea5309c0218dc60a33acd95fcaf02094438` (`YES` across `coingecko.com` + `theblock.co`, tx `2bo5AxtG...`).
  - Expired markets lacking quorum only fall back to `OUTCOME_VOID` (`2`) once `now >= endTime + sourceTimeout`.
- **Source Selection Rules (Pre-Flight From Resolver Host):**
  - Configure **3 allowlisted, fetch-tested truth sources** per `TrendBinary` market (`2` needed for quorum + `1` spare).
  - **Viable (SSR HTML / open pages):** `www.coingecko.com`, `www.theblock.co/data/crypto-markets/prices`, `www.federalreserve.gov`, `www.bls.gov`, `coinmarketcap.com`, `en.wikipedia.org` (wiki must be paired with non-wiki official sources).
  - **Not viable for automated HTTP fetch:** Cloudflare-challenged sites (`farside.co.uk`, `sosovalue.com` -> detected as `SOURCE_BLOCKED_CLOUDFLARE`), auth/bot-blocked news (`reuters.com` 401, `apnews.com` 403), client-side JS-rendered pages without prices in initial HTML (`pyth.network` -> `INCONCLUSIVE`), and hosts timing out in Bun `fetch` (`api.kraken.com`, `api.coinbase.com`).
- **Durable Backoff & Per-Tick LLM Cap:**
  - Quorum failures persist to `EVENT_RESOLVER_STATE_PATH` (`data/event-resolver-state.json`) and skip re-assessment for `EVENT_RESOLVER_BACKOFF_SEC` (`900s` = `15m`), capped by `EVENT_RESOLVER_MAX_LLM_CALLS_PER_TICK` (default `6`).

---

## 5. P3 Approval-Gated Event Curator (`workers/src/services/curator-drafter.ts`, `workers/src/services/curator-store.ts`, `scripts/curator-queue.ts`)

- **Phase-1 Scope (`crypto` + `macro` Only):** `--mode=curator` fetches Phase-1 crypto + macro feeds (default: CoinGecko, TheBlock, Federal Reserve FOMC calendar, BLS CPI schedule), calls `invokeLlmJson` (`temperature <= 0.2`) to draft unambiguous binary Yes/No event candidates with 3 recommended truth sources, and runs `validateTrendDraft` (seed/prob bounds, MECE, domain allowlist, injection sanitization).
- **Zero-Key Isolation & Zero Auto-Launch:** `loadWorkerConfig("curator")` forcefully strips all private key env vars (`authorityKeypairRaw = null`, `resolverKeypairRaw = null`). `--mode=curator` never holds keys, never signs, and **never launches markets** under any configuration.
- **Persistent `bun:sqlite` WAL Queue, Pre-Flight Source Checks, Deduplication & Rate Limits:**
  - Drafts persist in `bun:sqlite` WAL (`CURATOR_DB_PATH` / `CURATOR_DRAFTS_PATH`, automatically migrating legacy `.json` draft files) with statuses `pending` -> `approved` -> `launched` (or `rejected` with reason).
  - Deduplicates candidates against both existing non-rejected drafts and active on-chain `TrendBinary` markets (`>= 0.65` normalized token similarity within `12h` window or identical `rulesHash`).
  - Rate-limited by `CURATOR_DRAFT_INTERVAL_SEC` (`3600s` default), `CURATOR_MAX_PENDING_DRAFTS` (`5` default), and `CURATOR_MAX_LLM_CALLS_PER_TICK` (`4` default). Logs `CURATOR_LLM_UNCONFIGURED` cleanly without crashing if no LLM keys are set.
  - Every proposed truth source is pre-flight checked with `fetchAllowlistedSourceContent`; any draft with `< 2` fetchable allowlisted non-wiki sources (e.g., Cloudflare `403` challenges) is flagged and **blocked from approval**.
- **Operator Review, Control & Launch CLI Suite (`scripts/`):**

```bash
bun scripts/curator-queue.ts list [--status pending|approved|rejected|launched]
bun scripts/curator-queue.ts show <draftId>
bun scripts/curator-queue.ts check-sources <draftId>
bun scripts/curator-queue.ts approve <draftId> --reason "Verified sources"
bun scripts/curator-queue.ts reject <draftId> --reason "Ambiguous cutoff"   # or alias: veto
bun scripts/curator-queue.ts launch <draftId> --keypair <operator-keypair> [--dry-run]

# P7 Operator Program Management CLIs:
bun scripts/fund-vault.ts --amount <usdc-units> [--execute]
bun scripts/pause.ts [--market <marketIdOrPda>] [--execute]
bun scripts/unpause.ts [--market <marketIdOrPda>] [--execute]
bun scripts/rotate-roles.ts --generate --out-dir ./operator-keys [--execute]
```

*(Direct operator event launch remains available via `bun scripts/create-event-market.ts`.)*

---

## 6. P4 Guardian & Watcher Operational Alerting (`workers/src/services/guardian.ts`, `solvency-watcher.ts`, `heartbeat.ts`)

- **Guardian Auto-Pause (`--mode=guardian`):** Polls global `Vault` vs `Config.vault_balance + config.bond_balance` and active markets on `publicRpcPool` using single-connection pinned reads (`readLedgerAccounts`) plus before/after `Config`/`Vault` buffer bookends whenever a P0 anomaly appears, and requires a two-step confirmation re-check across multiple slots (`2.5s` apart) before triggering `pause(None)` exclusively over `PRIVATE_RPC_URL` on persistent `INV1_SOLVENCY_DEFICIT` or `MARKET_LEDGER_DRIFT` (eliminates false pauses during concurrent `create_market` / trade transactions; skips safely if already paused; never pauses on external RPC failures).
- **6 Watcher Operational Alerts (`--mode=watcher`):** In addition to `INV-1` solvency alerts, checks and dispatches webhooks (`ALERT_WEBHOOK_URL`) for `RESOLVER_SOL_LOW`, `RESOLVER_USDC_LOW`, `FAUCET_BALANCE_LOW`, `MARKET_STUCK`, `MARKET_DISPUTED_PENDING_ARBITER`, and `WORKER_HEARTBEAT_STALE`.
- **Health & Commit Fingerprint (`WORKER_HEALTH_PORT`):** Every worker writes atomic heartbeats to `WORKER_HEARTBEAT_DIR` and serves HTTP `GET /health` with `gitSha`, `mode`, `lastTickAt`, and `ok`. Combined Compose deployment is automated via `bash deploy/redeploy.sh` (`deploy/docker-compose.yml`).

---

## 7. RPC Resilience, Failover & Secret Redaction (`app/src/lib/rpc-resilience.ts`, `workers/src/lib/rpc-pool.ts`)

- **Automatic Devnet Public Fallback, OrbitFlare Auth/Header & Cooldown Switchback:** `resolveRpcEndpoints` appends `https://api.devnet.solana.com` automatically on `devnet` even if `FALLBACK_RPC_URLS` is blank (`Guardian` orders `PRIVATE_RPC_URL -> PRIVATE_RPC_FALLBACK_URL -> RPC_URL -> FALLBACK_RPC_URLS -> https://api.devnet.solana.com`). `ORBITFLARE_LICENSE_KEY` resolves to `https://devnet.rpc.orbitflare.com` on `devnet` (never mainnet `{region}.rpc.orbitflare.com`), sends `x-api-key` via HTTP headers rather than query strings, normalizes accidental `?api-key=` to `?api_key=`, and keeps OrbitFlare keys off third-party fallback endpoints. `ResilientRpcExecutor` configures `disableRetryOnRateLimit: true`, applies a `10s` request timeout, fails over immediately with a `5m` cooldown on `401`/`403`/`-32404` (`IP not whitelisted` / `domain not allowed`), places `429`/timeout/network-failing endpoints into exponential cooldown (`30s`–`300s`), and switches back automatically when primary recovers (`RPC_PRIMARY_RECOVERED`).
- **Managed WebSocket Keepalive, Backoff & Zero Hidden Worker Sockets (`WS_DISABLED`):** `ManagedProgramWsSubscriber` sends `25s` WebSocket ping frames (preventing `1006` idle disconnects), uses wave exponential backoff (`1s` up to `30s`, or `5m` on `1008` connection cap / `403` rejections), and probes primary recovery every `60s`. Workers confirm transactions via HTTP `sendRawTransaction` + `getSignatureStatuses` polling (`sendAndConfirmRawTransactionByPolling`) so idle `RpcWebSocketClient` sockets are never opened across worker containers.
- **Archival RPS Compliance & Batched Polling:** API indexer Vault sync prefers OrbitFlare single-call `getTransactionsForAddress` (`maxSupportedTransactionVersion: 1`, `limit: 100`) and paces sequential fallback archival calls to `<= 1 RPS` (`1,050ms`) with `1s -> 2s -> 4s` `429` backoff (staying safely under OrbitFlare's 10% archival cap). Workers batch `getMultipleAccountsInfo` (Config + Pyth feeds + `PriceRing`s), coalesce `getSlot` (`1.5s`), cache faucet `genesisHash`/protected addresses, stagger loop startups (`0..5s`), and use mode-aware poll cadences (`curator: 300s`, `watcher: 90s`, `guardian: 30s`, `keeper/resolver/arbiter: 60s`).
- **Zero Secret Leaks:** `sanitizeUrlForLog` and `redactUrlSecrets` strip `?api_key=`, `?api-key=`, path tokens, and URL credentials from `WORKER_BOOT`, failover logs, and error messages.
