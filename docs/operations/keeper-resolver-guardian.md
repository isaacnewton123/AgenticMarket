# Off-Chain Operations: Keeper, AI Curator, AI Resolver & Guardian (V5.0)

> **Isolation Mandate:** Every privileged worker below MUST run as an isolated background process with its own least-privilege signer key and dedicated RPC pool. None of these keys may ever exist in the public `app/` API or `agenticmarket/` storefront environments.
> **Companion docs:** [smart-contracts-spec.md](../architecture/smart-contracts-spec.md), [economics-and-amm.md](../architecture/economics-and-amm.md), [invariants-and-audit-matrix.md](../security/invariants-and-audit-matrix.md).

---

## 1. Worker Topology & Key Isolation

| Worker                         | On-Chain Role           | Allowed Calls                                                                                      | RPC Routing                                                           |
| ------------------------------ | ----------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| **Price Engine + Keeper**      | `KEEPER`                | `launchMarket`, `launchMarketBatch`, `resolveAndSweep`, `batchResolveAndSweep`, `finalizeAndSweep` | Primary + backup BSC RPC                                              |
| **AI Curator**                 | _None (off-chain only)_ | Produces validated trend drafts queued for Keeper (and Phase 0 Operator veto)                      | N/A                                                                   |
| **AI Resolver**                | `RESOLVER`              | `propose`, `depositBond`, `withdrawBond`                                                           | Primary + backup BSC RPC                                              |
| **Guardian**                   | `GUARDIAN`              | `pause` **only**                                                                                   | **MEV-protected private BSC RPC** (failover to secondary private RPC) |
| **Solvency Watcher & Indexer** | _None (read-only)_      | Subscribes to Engine events, writes Indexer DB, alerts on INV-1 / balance anomalies                | Dedicated archive/full RPC                                            |

---

## 2. Price Engine (Deterministic BTC 1h & 4h Markets)

Zero LLM involvement. Runs on a deterministic cron aligned to UTC boundaries:

1. **Schedule:**
   - **BTC 1h:** Launches on the hour (`HH:00:00 UTC`), `cutoffTime = start + 55m`, `estimatedEndTime = start + 60m`, `twapWindow = 1800s`, `sourceTimeout = 86400s`.
   - **BTC 4h:** Launches at `00/04/08/12/16/20:00 UTC`, `cutoffTime = start + 3h45m`, `estimatedEndTime = start + 4h`, `twapWindow = 3600s`, `sourceTimeout = 86400s`.
2. **Start-Price Discovery:** Queries the Chainlink BTC/USD proxy for the latest round `r` with `updatedAt <= startTime` and `startTime - updatedAt <= FEED_MAX_STALENESS`. If the feed is stale or `answer <= 0`, skips the slot and emits an alert.
3. **Launch:** Builds `MarketKey` with `initialProbBps = [5000, 5000, 0, 0, 0]`, `seed = 30_000_000` (lean), `maxPosition = 45_000_000`, pre-simulates via `eth_call`, and submits `launchMarketBatch` when multiple markets align (e.g., 1h + 4h at 00:00 UTC).
4. **Resolution:** After `estimatedEndTime`, locates the bracketing `endRoundId` (`updatedAt(r) <= endTime < updatedAt(r_next)`, handling `phaseId + 1` rollover) and submits `batchResolveAndSweep`. If unresolved past `sourceTimeout`, submits `voidIfStale`.

---

## 3. AI Curator & AI Resolver Pipeline

### 3.1 Model Routing & Failover Chain

Both AI Curator and AI Resolver route LLM inference through a 3-tier failover stack:

1. **Primary:** Nemotron 3 Ultra 550B (self-hosted / primary endpoint)
2. **Secondary Failover:** NVIDIA NIM (hosted Nemotron 3 Ultra)
3. **Platform Failover:** Gemini 3.5 Flash

Every call enforces structured JSON output mode, deterministic temperature (`0.0` for Resolver, `<= 0.2` for Curator), and hard request timeouts (`30s`).

### 3.2 Deterministic Validation Firewall (AI Curator)

No AI Curator output ever touches the chain directly. Every draft MUST pass a deterministic TypeBox + rule-engine firewall:

1. **Schema Check:** Valid question, category, `outcomes[]` (`2` for `BinaryEngine`; `3..5` for `MultiEngine`), `startTime < cutoffTime <= estimatedEndTime`, `disputeWindow`, `sourceTimeout`, `twapWindow`, and structured `rules` JSON.
2. **MECE Enforcement:** Outcomes must be mutually exclusive and collectively exhaustive. If a real-world event has `> 5` possible contestants, outcome index `4` (slot 5) MUST be `"Other"`.
3. **Whitelisted Truth Sources Only:** Every URL in `rules.truthSources[]` must match an allowlisted domain registry (official sports/esports league APIs, exchange/regulator feeds, canonical public registries). Social media posts, blogs, or arbitrary domains are rejected.
4. **Seed Depth & Probability Bounds:** Validates `initialProbBps` sums to `10_000`, falls within `[15%, 85%]` (lean seed `< 100 USDT`) or `[10%, 90%]` (deep seed `>= 100 USDT`), satisfies `R_MIN >= 5 USDT`, and `maxPosition <= seed * MAX_POSITION_MULT_BPS / BPS`.
5. **Canonical Hashing & IPFS Pinning:** Canonicalizes the `rules` JSON (RFC 8785 JCS), pins it to IPFS, and sets `key.rulesHash = keccak256(canonicalJsonBytes)`.
6. **Phase 0 Veto Gate:** Passed drafts enter a review queue where the Operator can veto ambiguous or risky drafts before the Keeper batches them into `launchMarketBatch`.

### 3.3 Prompt-Injection Firewall (AI Resolver)

Because the AI Resolver fetches external web/API data to determine outcomes, untrusted external text is treated as hostile:

1. **Source Whitelist & Fetch Sandbox:** Only fetches URLs explicitly listed in the market's `rulesHash`-verified `rules.truthSources[]`. Strips scripts, hidden HTML, and non-content DOM nodes before passing text to the model.
2. **Strict Data/Instruction Separation:** System prompt and `rules` JSON are isolated from untrusted source content wrapped in explicit delimiters; the model is instructed to ignore any imperative directives found inside fetched documents.
3. **Cross-Source Quorum:** For high-value markets (`collateral >= 500 USDT`), requires agreement across `>= 2` independent whitelisted sources (or two independent model runs across primary + failover tiers). Disagreement halts auto-proposal and escalates to human review / `VOID` assessment.
4. **Evidence Bundle & On-Chain Proposal:** Pins raw source snapshots, timestamps, citations, and reasoning to IPFS (`evidenceCid`), verifies `bondFree` is sufficient, simulates `propose(key, outcome)`, and broadcasts.

---

## 4. Keeper Batching & Gas Hygiene

- **Batch Launch:** Aggregates due price markets and approved trend drafts into `launchMarketBatch` (max `10` keys per tx) to save warm-slot SLOAD/SSTORE overhead (~45k marginal gas for binary).
- **Batch Resolve:** Aggregates ready price markets into `batchResolveAndSweep` (max `15` keys per tx).
- **Pre-Simulation Rule:** Every batch is simulated via `eth_call` before signing. If one market in a batch reverts (e.g., Chainlink round not yet finalized), the Keeper bisects/isolates the failing key and submits the remaining valid keys rather than stalling the queue.
- **Permissionless Backstop:** Anyone can call `resolveAndSweep`, `finalizeAndSweep`, or `voidIf*`, so a Keeper outage never deadlocks markets (INV-11).

---

## 5. Guardian: MEV-Protected `pause()` & Failover

- **Triggers:**
  - Truth source outage, official event cancellation, or leaked outcome prior to `cutoffTime`.
  - Chainlink feed anomaly or unexpected deviation alert.
  - Solvency watcher alert (INV-1 violation or unexpected balance drift).
- **MEV-Protected Private RPC Mandatory:** Guardian `pause(key)` transactions MUST NEVER be broadcast to the public BSC mempool, where searchers could front-run a pause with a last-block buy. Route exclusively through MEV-protected private BSC RPC endpoints (with an automatic secondary private-RPC failover).
- **No Unpause:** Once `pause(key)` lands, `pauseTime` freezes `t_stop`. The Resolver follows up with a Rapid `VOID` proposal (`6h` dispute window), or anyone calls `voidIfPauseExpired()` after `72h`.

---

## 6. Real-Time Global Solvency Watcher (INV-1)

Runs continuously against both `BinaryEngine` and `MultiEngine` on every finalized block:

1. Reconstructs the exact right-hand side of **INV-1** from indexed events (`vaultBalance`, `sum(internalBalance + bondFree + bondLocked)`, `sum(collateral + feeAcc)`).
2. Reads live `USDT.balanceOf(Engine)` on-chain.
3. Asserts `USDT.balanceOf(Engine) >= 1e12 * totalAccountedUnits` AND checks that `USDT.balanceOf(Engine) % 1e12 == 0` (modulo any unsolicited direct ERC-20 donations).
4. **Alerting & Runbook:**
   - Any solvency deficit triggers **P0 critical alert** (PagerDuty / Telegram) and automatically instructs the Guardian to pause active markets and halts Keeper launches.
   - Also monitors: Vault `vaultBalance < 1.5 × Active Float`, Leaky Bucket utilization `> 70%`, Keeper/Resolver gas balance low, and pending disputes approaching `ARBITER_TIMEOUT` (`> 5 days`).

---

## 7. Implementation Map (`workers/` & `scripts/dev-local.ts`)

All operational workers are implemented as an isolated Bun + Viem workspace in `workers/` (`13 / 13` tests passing across 3 suites; zero keys shared with `app/` or `agenticmarket/` — see [workers/README.md](../../workers/README.md)):

| Module | Purpose |
| --- | --- |
| `workers/src/index.ts` | Role-selected CLI entrypoint (`--mode=keeper\|watcher\|guardian\|curator` + optional `--once`; scripts `bun run keeper\|watcher\|guardian\|curator`) |
| `workers/src/config/env.ts` & `workers/env.example` | Strict least-privilege per-mode env validation (never loads unused role keys) |
| `workers/src/lib/rpc-pool.ts` | Multi-endpoint RPC failover and dedicated private/MEV-protected RPC transport for Guardian |
| `workers/src/lib/chainlink.ts` | Start-price staleness checks + 2-call historical `endRoundId` bracketing with `phaseId + 1` rollover |
| `workers/src/lib/validator.ts` | Deterministic AI Curator & Resolver firewall (MECE slot-5 `"Other"`, adaptive `[15%, 85%]` / `[10%, 90%]` bounds, `R_min >= 5 USDT`, domain whitelist, `>= 10m` pre-match buffer, cross-source quorum, HTML/prompt-injection sanitizer) |
| `workers/src/lib/llm-client.ts` | 3-tier structured JSON LLM failover client (Primary Nemotron 3 Ultra -> NVIDIA NIM -> Gemini 3.5 Flash) |
| `workers/src/lib/market-rules.ts` | Canonical RFC 8785 rules serialization & `keccak256` `rulesHash` builder |
| `workers/src/services/price-engine.ts` | Deterministic BTC 1h/4h launcher & resolver with pre-simulation and batch error isolation |
| `workers/src/services/solvency-watcher.ts` | Continuous `INV-1` ledger vs. `USDT.balanceOf(BinaryEngine)` auditor (tested live on Cancun Anvil) |
| `workers/src/services/guardian.ts` | MEV-protected private-RPC `pause()` executor |
| `workers/src/services/curator-resolver.ts` | Firewalled AI trend curation & cross-source evidence proposal pipeline |
| `scripts/dev-local.ts` (`bun run dev:local`) | Single-command local full-stack runner booting Cancun Anvil, deploying contracts, seeding live + resolved markets & trades, verifying `INV-1`, and launching `app/` (`:3001`) + `agenticmarket/` (`:3000`) |
