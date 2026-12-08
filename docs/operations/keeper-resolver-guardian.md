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

---

## 3. Validation & Prompt-Injection Firewall (`workers/src/lib/validator.ts`)

- Adaptive seed bounds (`[15%, 85%]` `< 100 USDC`; `[10%, 90%]` `>= 100 USDC`; `R_MIN >= 5 USDC`).
- MECE slot-5 `"Other"` enforcement whenever `contestantsCount > 5`.
- Domain allowlist & `>= 2` independent non-wiki sources for cross-source quorum + `>= 10m` pre-match cutoff buffer.
- Strips `<script>` / hidden HTML and neutralizes imperative prompt-injection strings.
- Canonical `sha256` `rulesHash` computation in `workers/src/lib/market-rules.ts`.
