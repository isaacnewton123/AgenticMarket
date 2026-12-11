# Agentic Market — Off-Chain Operational Workers (`workers/`)

> **Runtime:** Bun + TypeScript + `@anchor-lang/core` + `@solana/web3.js` + `@solana/spl-token`
> **Architecture Spec:** [Keeper, Resolver & Guardian Ops](../docs/operations/keeper-resolver-guardian.md) · [Devnet Runbook](../docs/DEVNET.md)
> **Security Mandate:** Run **each mode in an isolated process** with its own least-privilege keypair. None of these keys may ever exist in `app/` or `agenticmarket/`.

---

## 1. Worker Modes & Commands

Every worker launches through `workers/src/index.ts` using `--mode=<mode>` (with optional `--once` and `--dry-run`):

| Mode           | Script                                 | On-Chain Role            | Allowed Operations                                                                                                                                                                         |
| -------------- | -------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`watcher`**  | `bun run watcher` (`--mode=watcher`)   | _Read-only (no keypair)_ | Continuous `INV-1` global solvency audit (`vaultTokenUnits >= config.vault_balance + config.bond_balance`), exact 6-decimal parity, Vault & Leaky Bucket utilization alerts                |
| **`keeper`**   | `bun run keeper` (`--mode=keeper`)     | `Config.keeper`          | Deterministic BTC & SOL 1h/4h `Price Engine` launches (`create_market`), per-market 64-entry `PriceRing` checkpoints (`post_price_checkpoint` every `~120s`), and `close_trading` triggers |
| **`resolver`** | `bun run resolver` (`--mode=resolver`) | `Config.resolver`        | Bracketing Pyth BTC/USD & SOL/USD `PriceRing` resolution (`propose_outcome`), cross-source Trend proposals, and post-window `finalize_and_sweep` calls                                     |
| **`guardian`** | `bun run guardian` (`--mode=guardian`) | `Config.authority`       | Emergency `pause` routed over dedicated low-latency/private Solana RPC (`PRIVATE_RPC_URL` + `PRIVATE_RPC_FALLBACK_URL`)                                                                    |
| **`curator`**  | `bun run curator` (`--mode=curator`)   | _Off-chain / `resolver`_ | 3-tier LLM trend curation gated by the deterministic validation & prompt-injection firewall                                                                                                |

```bash
cd workers
bun install
cp env.example .env

# Verify types and all 13 Pyth, validator & INV-1 watcher tests
bun run typecheck
bun test

# One-shot Solana Devnet dry-runs (zero on-chain writes)
CHAIN_ID=devnet RPC_URL=https://api.devnet.solana.com bun run src/index.ts --mode=keeper --once --dry-run
CHAIN_ID=devnet RPC_URL=https://api.devnet.solana.com bun run src/index.ts --mode=resolver --once --dry-run
CHAIN_ID=devnet RPC_URL=https://api.devnet.solana.com bun run src/index.ts --mode=watcher --once --dry-run
```

---

## 2. Environment Variables (`workers/env.example`)

Copy [`env.example`](./env.example) to `.env` locally (never commit `.env`). Provision **only** the keypair needed by the active `--mode`:

| Variable                                                                                                           | Default / Required                           | Description                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `CHAIN_ID`                                                                                                         | `devnet` (`localnet`, `mainnet-beta` locked) | Target Solana cluster                                                                                                               |
| `ALLOW_MAINNET_BROADCAST`                                                                                          | `false`                                      | Safety lock; blocks `mainnet-beta` transactions unless explicitly set to `true`                                                     |
| `RPC_URL`, `FALLBACK_RPC_URLS`                                                                                     | `https://api.devnet.solana.com`              | Primary + fallback Solana RPC URLs (`https://api.devnet.solana.com` appended automatically on Devnet; credentials redacted in logs) |
| `PRIVATE_RPC_URL`, `PRIVATE_RPC_FALLBACK_URL`                                                                      | Required in `--mode=guardian`                | Dedicated Solana RPC endpoints for emergency `pause`                                                                                |
| `PROGRAM_ID`, `USDC_MINT`, `PYTH_BTC_USD_FEED`, `PYTH_SOL_USD_FEED`                                                | Canonical Devnet defaults                    | `agentic_market` program ID, SPL USDC mint, and Pyth `PriceUpdateV2` feeds (BTC/USD + SOL/USD)                                      |
| `KEEPER_KEYPAIR_JSON` / `RESOLVER_KEYPAIR_JSON` / `AUTHORITY_KEYPAIR_JSON`                                         | Single-role only                             | Solana keypair JSON byte array or Base58 secret (never share across modes)                                                          |
| `POLL_INTERVAL_MS`, `CHECKPOINT_INTERVAL_SEC`, `FEED_MAX_STALENESS_SEC`, `MAX_CONF_BPS`, `MIN_KEEPER_SOL_LAMPORTS` | Configurable                                 | Cadence, `120s` checkpoint cadence, Pyth staleness/confidence bounds (`100` bps = `1%`), SOL fee warning floor                      |
| `LLM_PRIMARY_*`, `LLM_NIM_*`, `LLM_GEMINI_*`, `LLM_TIMEOUT_MS`                                                     | `--mode=curator` only                        | 3-tier structured JSON LLM failover (`Nemotron 3 Ultra` -> `NVIDIA NIM` -> `Gemini Flash`, `30s` timeout)                           |

---

## 3. Deterministic Validation & Prompt-Injection Firewall (`src/lib/validator.ts`)

- **Adaptive Seed & Probability Bounds:** Enforces `initialProbBps` sum `== 10_000`, `[15%, 85%]` for lean seeds (`< 100 USDC`), `[10%, 90%]` for deep seeds (`>= 100 USDC`), and hard post-seed reserve floor `R_min >= 5 USDC`.
- **MECE Enforcement:** Requires outcome slot 5 = `"Other"` whenever `contestantsCount > 5`.
- **Truth Source Whitelist & Quorum:** Rejects non-whitelisted domains and single-wiki sources; enforces `>= 2` independent whitelisted domains and `>= 10m` pre-match cutoff buffers for sports/esports.
- **Prompt-Injection Sanitizer:** Strips HTML scripts/hidden nodes and neutralizes imperative instruction strings.
- **Canonical Rules Hashing (`src/lib/market-rules.ts`):** Canonicalizes `rules` JSON and computes `sha256` (`rulesHash`) matching the Anchor program.

---

## 4. Test Suite (`13 / 13` Passing)

- `test/pyth.test.ts` — `PriceUpdateV2` parsing, owner/discriminator/full-verification/staleness/confidence guards, per-market 64-entry `PriceRing` bracketing, and `sha256` PDAs.
- `test/solvency-watcher.test.ts` — `INV-1` global solvency audit checks and P0/P1 alert triggers.
- `test/validator.test.ts` — Seed depth bounds, `R_min >= 5 USDC`, MECE slot-5 `"Other"`, domain whitelist, pre-match buffer, cross-source quorum, and prompt-injection sanitization.
