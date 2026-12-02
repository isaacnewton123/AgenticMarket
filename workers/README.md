# Agentic Market — Off-Chain Operational Workers (`workers/`)

> **Runtime:** Bun + TypeScript + `viem`
> **Architecture Spec:** [Keeper, Resolver & Guardian Ops](../docs/operations/keeper-resolver-guardian.md) · [BSC Testnet Runbook](../docs/guides/testnet-deployment.md)
> **Security Mandate:** Run **each mode in an isolated process** with its own least-privilege key. None of these keys may ever exist in `app/` or `agenticmarket/`.

---

## 1. Worker Modes & Commands

Every worker launches through `workers/src/index.ts` using `--mode=<mode>` (and optional `--once` for single-tick execution / cron jobs):

| Mode           | Script                                 | On-Chain Role            | Allowed Operations                                                                                                                                                 |
| -------------- | -------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`watcher`**  | `bun run watcher` (`--mode=watcher`)   | _Read-only (no key)_     | Continuous `INV-1` global solvency audit (`USDT.balanceOf(BinaryEngine) >= 1e12 * accountedUnits`), `1e12` boundary check, Vault & Leaky Bucket utilization alerts |
| **`keeper`**   | `bun run keeper` (`--mode=keeper`)     | `KEEPER`                 | Deterministic BTC 1h & 4h `Price Engine` launches (`launchPriceMarketBatch`), Chainlink `endRoundId` bracketing (`phaseId + 1` rollover), and settlement sweeps    |
| **`guardian`** | `bun run guardian` (`--mode=guardian`) | `GUARDIAN`               | Emergency `pause(key)` routed **exclusively** over MEV-protected private BSC RPC (`PRIVATE_RPC_URL` + `PRIVATE_RPC_FALLBACK_URL`)                                  |
| **`curator`**  | `bun run curator` (`--mode=curator`)   | _Off-chain / `RESOLVER`_ | 3-tier LLM trend curation & cross-source resolution proposals gated by the deterministic validation & prompt-injection firewall + Phase 0 `DraftVetoQueue`         |

```bash
cd workers
bun install
cp env.example .env

# Verify types and all 13 unit + live Cancun Anvil INV-1 tests
bun run typecheck
bun test

# One-shot live INV-1 global solvency check (exits non-zero on deficit)
bun run src/index.ts --mode=watcher --once
```

---

## 2. Environment Variables (`workers/env.example`)

Copy [`env.example`](./env.example) to `.env` locally (never commit `.env`). Provision **only** the private key needed by the active `--mode`:

| Variable                                                                                                      | Default / Required                | Description                                                                                                        |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `CHAIN_ID`                                                                                                    | `97` (`31337` local, `56` locked) | Target BSC chain ID                                                                                                |
| `ALLOW_MAINNET_BROADCAST`                                                                                     | `false`                           | Safety lock; blocks chain `56` unless explicitly set to `true` by the Operator                                     |
| `RPC_URL`, `FALLBACK_RPC_URLS`                                                                                | Required                          | Primary + comma-separated fallback BSC RPC URLs for Keeper / Watcher / Resolver                                    |
| `PRIVATE_RPC_URL`, `PRIVATE_RPC_FALLBACK_URL`                                                                 | Required in `--mode=guardian`     | Dedicated MEV-protected private BSC RPC endpoints for `pause()`                                                    |
| `BINARY_ENGINE_ADDRESS`, `ADAPTER_REGISTRY_ADDRESS`, `USDT_ADDRESS`, `BTC_USD_FEED_ADDRESS`                   | Required                          | Deployed V5.0 contract & Chainlink proxy addresses                                                                 |
| `KEEPER_PRIVATE_KEY`                                                                                          | `--mode=keeper` only              | Dedicated `KEEPER` EOA signer                                                                                      |
| `GUARDIAN_PRIVATE_KEY`                                                                                        | `--mode=guardian` only            | Dedicated `GUARDIAN` EOA signer                                                                                    |
| `RESOLVER_PRIVATE_KEY`                                                                                        | Resolver submissions only         | Dedicated `RESOLVER` EOA signer                                                                                    |
| `POLL_INTERVAL_MS`, `FEED_MAX_STALENESS_SEC`, `MIN_KEEPER_GAS_WEI`, `ACTIVE_FLOAT_UNITS`, `ALERT_WEBHOOK_URL` | Configurable                      | Polling cadence, Chainlink staleness cap (`7200s`), gas warning floor, and alert webhook                           |
| `LLM_PRIMARY_*`, `LLM_NIM_*`, `LLM_GEMINI_*`, `LLM_TIMEOUT_MS`                                                | `--mode=curator` only             | 3-tier structured JSON LLM failover (`Nemotron 3 Ultra 550B` -> `NVIDIA NIM` -> `Gemini 3.5 Flash`, `30s` timeout) |

---

## 3. Deterministic Validation & Prompt-Injection Firewall (`src/lib/validator.ts`)

No LLM output ever reaches the chain without passing deterministic checks:

- **Adaptive Seed & Probability Bounds (`OD-6`):** Enforces `initialProbBps` sum `== 10_000`, `[15%, 85%]` for lean seeds (`< 100 USDT`), `[10%, 90%]` for deep seeds (`>= 100 USDT`), and hard post-seed reserve floor `R_min >= 5 USDT`.
- **MECE Enforcement:** Requires outcome slot 5 = `"Other"` whenever `contestantsCount > 5`.
- **Truth Source Whitelist & Quorum:** Rejects non-whitelisted domains and single-wiki sources (e.g., Liquipedia alone); enforces `>= 2` independent whitelisted domains for high-value cross-source resolution quorum and `>= 10m` pre-match cutoff buffers for sports/esports.
- **Prompt-Injection Sanitizer:** Strips HTML scripts/hidden nodes and neutralizes imperative instruction strings before passing external source text to the Resolver model.
- **Canonical Rules Hashing (`src/lib/market-rules.ts`):** Canonicalizes `rules` JSON and computes `rulesHash = keccak256(...)`.

---

## 4. Test Suite (`13 / 13` Passing)

- `test/chainlink.test.ts` — `packRoundId`/`unpackRoundId`, same-phase bracketing, `phaseId + 1` rollover, and stale/non-positive `startPrice` rejection.
- `test/solvency-watcher.test.ts` — Live Cancun Anvil `BinaryEngine` `INV-1` pass & simulated deficit detection.
- `test/validator.test.ts` — Seed depth bounds, `R_min >= 5 USDT`, MECE slot-5 `"Other"`, domain whitelist, pre-match buffer, cross-source quorum, and prompt-injection sanitization.
