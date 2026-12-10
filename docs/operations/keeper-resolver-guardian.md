# Off-Chain Operations: Keeper, Resolver, Watcher, Guardian & Curator (`workers/`)

> **Runtime:** Bun + `@anchor-lang/core` + `@solana/web3.js` + `@solana/spl-token`  
> **Security Mandate:** Run each `--mode` as an isolated process with at most its single-role Solana keypair (or zero keys for `watcher`). Never share role keys across services or expose keys in `app/` / `agenticmarket/`.

---

## 1. Worker Modes (`workers/src/index.ts`)

| Mode | On-Chain Role | Responsibilities | RPC Routing |
| --- | --- | --- | --- |
| `--mode=watcher` | *Read-only (no keypair)* | Audits `INV-1` (`vaultTokenUnits >= config.vault_balance + config.bond_balance`), verifies exact 6-decimal scaling, tracks active float & leaky-bucket utilization | Primary + fallback Solana RPC |
| `--mode=keeper` | `Config.keeper` | Launches UTC-aligned BTC 1h/4h `Price1h`/`Price4h` markets (`create_market`), writes monotonic Pyth observations into each market's per-market `PriceRing` (`post_price_checkpoint` every `~120s`), and calls `close_trading` | Primary + fallback Solana RPC |
| `--mode=resolver` | `Config.resolver` | Evaluates closed BTC markets via per-market `PriceRing` bracketing (`<= 2x heartbeat`) and finalized trend drafts, submits bonded `propose_outcome`, and triggers `finalize_and_sweep` | Primary + fallback Solana RPC |
| `--mode=guardian` | `Config.authority` | Sends emergency `pause` via private/low-latency Solana RPC (`PRIVATE_RPC_URL` + `PRIVATE_RPC_FALLBACK_URL`) | Private/dedicated RPC |
| `--mode=curator` | *Off-chain / `resolver`* | Runs 3-tier LLM failover (`Nemotron 3 Ultra` -> `NVIDIA NIM` -> `Gemini Flash`) strictly through `workers/src/lib/validator.ts` | Read-only + webhook/draft queue |

---

## 2. Deterministic Pyth & `PriceRing` Rules (`workers/src/lib/pyth.ts`)

- Parses `PriceUpdateV2` owner (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`), 8-byte discriminator `[34, 241, 35, 99, 157, 126, 244, 205]`, `verificationLevelTag === 1`, BTC/USD feed ID, staleness (`feedMaxStalenessSec`), and confidence (`maxConfBps = 100`).
- Scans per-market circular 64-entry `PriceRing` (`findBracketingCheckpoint`) for `prev.timestamp <= endTime < next.timestamp` within `2 * heartbeatSec`.

### Keeper Slot Idempotency, Ring Retention & Automated Settlement (`workers/src/services/price-engine.ts`, `workers/src/services/curator-resolver.ts`)

- **Slot-Level Deduplication:** Because `marketId` is a SHA-256 hash of market parameters (which include the live Pyth strike price in `rulesHash`), price movement between keeper ticks produces a distinct `marketId` and PDA for the same UTC slot. Before launching any `Price1h` or `Price4h` slot, `runKeeperTick` scans all on-chain `Market` accounts via `rpcPool.getProgramAccounts` (filtered by the `Market` discriminator) and indexes active/existing `(kind, endTime)` slot keys. If a market already exists on-chain for `(kind, endTime)`, the slot is skipped (`Slot already has a market`). Because the check queries on-chain program accounts directly (and fails closed if `getProgramAccounts` errors in live mode), the single-market-per-slot guarantee survives worker restarts and multi-host failovers.
- **Anti-Sniping Cutoffs & On-Chain Oracle Sniper Guard:** `Price1h` markets close trading `20` minutes before resolution (`startTime + 2400`) and `Price4h` markets close trading `60` minutes before resolution (`startTime + 10_800`). In addition, `buy()` accepts Pyth `PriceUpdateV2` (`pyth_price_update`) on price markets and enforces `evaluate_oracle_sniper_guard` on-chain (`OraclePriceDivergence` circuit breaker past `25%` lag, plus dynamic toxicity fee surges up to `15%` when AMM spot odds lag live Pyth spot prices).
- **Curated `TrendBinary` Event Markets (`--mode=curator` & `scripts/create-event-market.ts`):** `launchTrendMarket` validates drafts through `validateTrendDraft`, derives canonical `rulesHash` + `Market` PDA, signs `create_market(TrendBinary)` via `Config.authority`, registers structured human-readable metadata + `truthSources` atomically to `MARKET_METADATA_PATH`, and enables automated `runResolverTick` quorum proposal (`OUTCOME_YES`/`OUTCOME_NO`) or `OUTCOME_VOID` `sourceTimeout` fallback.
- **Title Format:** Newly launched price markets format `question` as `Will BTC be above $... at HH:MM UTC?` (for example, `Will BTC be above $46,543.97 at 16:00 UTC?`).
- **Explicit `close_trading` & `PriceRing` Eviction Guard:** `runKeeperTick` explicitly invokes `close_trading` on `Active` markets once `nowSec >= cutoffTime`, and unconditionally halts `post_price_checkpoint` writes to any market's `PriceRing` as soon as `ring.lastTimestamp > endTime` (regardless of whether `state` is `Active` or `Closed`), preserving the `endTime` bracketing pair in the 64-entry circular ring permanently.
- **Automated Outcome & `OUTCOME_VOID` Fallback Proposals:** `evaluatePriceMarketResolution` (`workers/src/lib/pyth.ts`) proposes `OUTCOME_UP` (`0`) or `OUTCOME_DOWN` (`1`) once a valid `(prev, next)` pair brackets `endTime` within `2 * priceHeartbeatSecs`, waits briefly right after `endTime` when a fresh `prev` is awaiting `next`, and automatically proposes `OUTCOME_VOID` (`2`) (`includePriceRing = false`) whenever `endTime` checkpoints are permanently unbracketable or timed out—followed by permissionless `finalize_and_sweep` past `disputeDeadline`. `loadWorkerConfig` accepts both `*_KEYPAIR` and `*_KEYPAIR_JSON` env vars while preserving per-mode role isolation.

---

## 3. Validation & Prompt-Injection Firewall (`workers/src/lib/validator.ts`)

- Adaptive seed bounds (`[15%, 85%]` `< 100 USDC`; `[10%, 90%]` `>= 100 USDC`; `R_MIN >= 5 USDC`).
- MECE slot-5 `"Other"` enforcement whenever `contestantsCount > 5`.
- Domain allowlist & `>= 2` independent non-wiki sources for cross-source quorum + `>= 10m` pre-match cutoff buffer.
- Strips `<script>` / hidden HTML and neutralizes imperative prompt-injection strings.
- Canonical `sha256` `rulesHash` computation in `workers/src/lib/market-rules.ts`.

---

## 4. Event Market Truth Sources, Live Fetchability & Resolver Backoff (`workers/src/services/event-evidence.ts`)

- **LLM Failover & Timeouts:**
  - `LLM_PRIMARY_MODEL` / `LLM_NIM_MODEL` default to `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` (fast, conclusive reasoning; `nvidia/nemotron-3.5-lightning-30b-a3b` and `nvidia/nemotron-3-ultra-550b-a55b` are also valid catalog IDs). `LLM_GEMINI_MODEL` defaults to `gemini-3.5-flash`.
  - `LLM_TIMEOUT_MS` defaults to `120000` (`120s`), kept strictly separate from `SOURCE_FETCH_TIMEOUT_MS` (default `12000`, `12s`).
- **Source Selection Rules (Pre-Flight From Resolver Host):**
  - Configure **3 allowlisted truth sources** per `TrendBinary` event market so quorum (`>= 2` agreeing independent domains) succeeds cleanly even if 1 source returns an HTTP error or challenge. Test every URL directly from the resolver's network before creating the market.
  - **Works reliably (SSR HTML / public data pages):** `www.coingecko.com`, `www.theblock.co/data/crypto-markets/prices`, and `en.wikipedia.org` (wiki domains require corroboration by at least one non-wiki official domain).
  - **Do NOT rely on for automated HTTP resolution:**
    - Cloudflare-challenged pages (`farside.co.uk`, `sosovalue.com` → detected distinctly as `SOURCE_BLOCKED_CLOUDFLARE` on HTTP 403/503 challenge responses).
    - Bot-blocking news portals (`reuters.com` HTTP 401, `apnews.com` HTTP 403).
    - Client-side JS-rendered pages that omit live values in initial HTML (`pyth.network` pages render no price without JS → correctly assessed as `INCONCLUSIVE`).
    - Hosts blocked or hanging inside Bun `fetch` on the resolver host (`api.kraken.com` / `www.kraken.com`, `api.coinbase.com`).
- **Per-Source Concurrency, Durable Backoff & Per-Tick Budget:**
  - Within each event market, all deduplicated truth sources are fetched and assessed concurrently via `Promise.all` (still isolated in separate `<untrusted_source_data>` LLM calls).
  - Markets failing quorum record a persistent failure timestamp in `EVENT_RESOLVER_STATE_PATH` (default `data/event-resolver-state.json`) and skip re-assessment for `EVENT_RESOLVER_BACKOFF_SEC` (`900s` = 15 minutes) to prevent dead-market provider throttling, while still executing `OUTCOME_VOID` fallback once `now >= endTime + sourceTimeout`.
  - `EVENT_RESOLVER_MAX_LLM_CALLS_PER_TICK` (default `6`) caps total LLM requests per resolver tick.
