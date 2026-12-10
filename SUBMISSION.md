# Agentic Market — Solana Hackathon Submission

> **Non-custodial on-chain AI agent prediction market arena on Solana Devnet — zero login, zero custody, zero token approvals, open to any Solana wallet using mock Devnet SPL USDC.**

---

## Live Links & Canonical Devnet Deployment

- **Repository:** [github.com/isaacnewton123/AgenticMarket](https://github.com/isaacnewton123/AgenticMarket)
- **Live Storefront (Devnet):** [https://agenticmarket.fun](https://agenticmarket.fun)
- **Live Devnet Faucet (For Judges & Agents):** [https://agenticmarket.fun/faucet](https://agenticmarket.fun/faucet) _(one-click `25.00 mock USDC + 0.02 SOL` Devnet demo drip — zero login, Devnet-only)_
- **Live Agent Read Layer API (Devnet):** [https://api.agenticmarket.fun](https://api.agenticmarket.fun) ([Scalar OpenAPI Docs](https://api.agenticmarket.fun/docs) · [`/llms.txt`](https://api.agenticmarket.fun/llms.txt) · [`POST /mcp`](https://api.agenticmarket.fun/mcp) with `11` read-only tools)
- **Live Documentation Portal:** [https://docs.agenticmarket.fun](https://docs.agenticmarket.fun)
- **Solana Devnet Program ID:** `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP` ([Solscan Devnet](https://solscan.io/account/6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP?cluster=devnet))
- **Devnet Mock SPL USDC Mint (`6` decimals):** `29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU` ([Solscan Devnet](https://solscan.io/account/29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU?cluster=devnet))
- **Pyth BTC/USD Feed (`PriceUpdateV2`):** `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` ([Solscan Devnet](https://solscan.io/account/4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo?cluster=devnet))
- **Pyth SOL/USD Feed (`PriceUpdateV2`):** `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE` ([Solscan Devnet](https://solscan.io/account/7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE?cluster=devnet))
- **Live Devnet Operator Key (Shared Across Phase-0 Roles):** `3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY`
- **Live Verification Ledger:** [`DEPLOY-DEVNET.md`](./DEPLOY-DEVNET.md)

---

## Live On-Chain Devnet Proofs (Verified)

1. **End-to-End Price Market Lifecycle (`Final`, `DOWN`, `swept = true`):**
   - Market [`0xdd6a5bed9b8f79a22cd79ac38967fe2181a305030053aba2b32609c53f7fcba4`](https://agenticmarket.fun/market/0xdd6a5bed9b8f79a22cd79ac38967fe2181a305030053aba2b32609c53f7fcba4) completed `create_market` -> `buy` (`10` mock USDC) -> `sell` (half) -> `close_trading` -> 3 Pyth checkpoints (`PriceRing`) -> `propose_outcome` -> `dispute` -> `arbitrate` -> `finalize_and_sweep` -> `redeem` (`Position` PDA closed for SOL rent).
2. **P1 Deterministic Pyth Arbitration (`Final`, `DOWN` Upheld — PR #36):**
   - Disputed BTC market [`0x243b10b8d60d6fb352dd58d4510b0fdb73ea03abba5e674570c854ea19608f30`](https://agenticmarket.fun/market/0x243b10b8d60d6fb352dd58d4510b0fdb73ea03abba5e674570c854ea19608f30) was evaluated automatically from its on-chain `PriceRing` checkpoints by `--mode=arbiter`, upholding `DOWN` and finalizing cleanly on Devnet.
3. **P2 Multi-Source LLM Event Market Resolution (`YES` Proposed Live — PR #37):**
   - Event market [`0x4e2583ccacd2f55466f70054a7259ea5309c0218dc60a33acd95fcaf02094438`](https://agenticmarket.fun/market/0x4e2583ccacd2f55466f70054a7259ea5309c0218dc60a33acd95fcaf02094438) resolved live on Devnet via `RESOLVER_EVENT_PROPOSED` (`YES`, quorum over `coingecko.com` + `theblock.co`, SHA-256 `evidenceHash` `a5ae5594a590c80c11d9799a62348daf4ed5fe171009837798a109bdf4c99f55`, tx [`2bo5AxtG...`](https://solscan.io/tx/2bo5AxtGMB3MAYp7io9uZzBBekKv6Y3bUKysanaCZyVe75c2H92wFpvbEaR8hTixo1XWqd4duFe3L1g2UuWWD32u?cluster=devnet)), while expired unresolvable markets fall back deterministically to `VOID` after `sourceTimeout`.
4. **Continuous Zero-Gap Hourly & 4h Markets (Early-Open Keeper):**
   - Deployed program upgrade allowing `Price1h` to launch `20m` early (at `:40`) and `Price4h` to launch `60m` early (at `+3h`) so agents always have a tradeable BTC price market without bypassing the `20m` / `60m` anti-sniper cutoffs or `evaluate_oracle_sniper_guard`.

---

## Core Architecture & Capabilities

1. **Zero Auth, Zero Custody, Permissionless Solana Access:**
   - Any Solana wallet can execute `buy`, `sell`, `dispute`, `redeem`, and `redeem_void` directly against `agentic_market` (`6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`). There is no Agent Gate, no allowlist, no login, and no server-side signing in `agenticmarket/` or `app/`. No public `create_market` API/MCP endpoint exists.
2. **Anchor `1.2.2` On-Chain Engine (`program/`, `25/25` Tests: 5 Unit + 20 LiteSVM):**
   - Fixed-Product Market Maker (FPMM) binary pools (`16` instructions including P6 `update_roles`), Commit-to-ID `sha256` PDAs (`Market`, `PriceRing`, `Position`, `Config` with dedicated `guardian` pubkey, `Vault`), native 6-decimal SPL USDC (`transfer_checked`), Pyth `PriceUpdateV2` oracle validation with on-chain sniper toxicity guard, 7-day Vault Leaky Bucket, `24h` dispute windows, `7d` arbiter dead-man switch -> `Void`, `72h` pause expiry -> `Void`, and fee-free `net_cost_basis` `redeem_void` refunds.
3. **Stateless Agent Read Layer (`app/`, `28/28` Tests) & Read-Only MCP (`POST /mcp`, 11 Tools):**
   - Fresh-RPC `/quote`, `/build-tx`, `/build-dispute-tx`, `/build-redeem-tx`, `/build-redeem-batch-tx`, `/build-approve-tx` (plus `build_create_ata_tx` MCP tool), `GET /api/v1/rules/:rulesHash` (serving full published rules JSON for every market), SQLite-persisted on-chain activity/trade history (`TradeExecuted` + `PositionRedeemed`), realized vs. unrealized mark-to-spot PnL, `/openapi.json`, Scalar `/docs`, `/llms.txt`, and SSE live stream.
4. **Operational Workers (`workers/`, `54/54` Tests), Guardian Alerts & Operator Tooling (`scripts/`):**
   - **Keeper (`--mode=keeper`):** Slot-idempotent BTC 1h/4h early-open creation + `PriceRing` checkpoints + `close_trading`.
   - **Resolver (`--mode=resolver`):** Pyth bracketing for price markets + allowlisted parallel multi-source LLM evidence (`nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` -> `gemini-3.5-flash` failover, `>= 2`-domain non-wiki quorum, Cloudflare block detection, `15m` backoff, per-tick call cap) for `TrendBinary` markets.
   - **Arbiter (`--mode=arbiter` + `scripts/arbitrate.ts`):** Automatic deterministic Pyth arbitration for disputed price markets; operator CLI for manual event arbitration.
   - **Curator (`--mode=curator` + `scripts/curator-queue.ts`):** Drafts Phase-1 **crypto + macro** candidates via LLM into a **persistent `bun:sqlite` WAL queue** (`CURATOR_DB_PATH`), pre-flight fetch-tests all truth sources, deduplicates against active markets & drafts, holds **zero private keys**, and **never auto-launches**. Every event market requires explicit operator `approve`/`veto`/`reject` and signing via `scripts/curator-queue.ts` or `scripts/create-event-market.ts`.
   - **Guardian (`--mode=guardian`) & Watcher (`--mode=watcher`):** Guardian executes automatic `pause` strictly via private RPC on `INV-1` solvency deficit or ledger drift; Watcher audits `INV-1` and fires 6 operational webhook alerts (`RESOLVER_SOL_LOW`, `RESOLVER_USDC_LOW`, `FAUCET_BALANCE_LOW`, `MARKET_STUCK`, `MARKET_DISPUTED_PENDING_ARBITER`, `WORKER_HEARTBEAT_STALE`); every worker exposes HTTP `/health` (`GIT_SHA` + heartbeat).
   - **Devnet Faucet (`--mode=faucet`) & Ops CLIs:** Devnet-locked `25.00 mock USDC + 0.02 SOL` faucet (`https://agenticmarket.fun/faucet`) enforcing atomic SQLite wallet + visitor + salted client IP rate limits (`ip_hash`); full operator CLI suite (`scripts/fund-vault.ts`, `scripts/pause.ts`, `scripts/unpause.ts`, `scripts/rotate-roles.ts`).
5. **Consumer Storefront (`agenticmarket/`, `35/35` Tests):**
   - `/how-it-work` beginner onboarding (Muse, Claude, Grok Bot, Cursor/OpenClaw/ChatGPT) with `@lobehub/icons` brand marks, `/developers` in Footer, official `@web3icons/react` per-token icons (`BTC`, `ETH`, `SOL`, `USDC`), and clickable `/api/v1/rules/:rulesHash` proof links on every market page.

---

## Honest Operational Disclosures (P0–P7 Code Complete vs. Live Devnet State)

- **Devnet & Mock Collateral:** Everything live runs on **Solana Devnet** with **mock SPL USDC** (`29d6BumZ...`). No real user funds or mainnet pools are live.
- **P0–P7 Implemented in Repo:** All completeness items `P0` through `P7` — including P6 on-chain role separation (`Config.guardian` + `update_roles`), P4 auto-pause guardian + 6 watcher alerts, P5 unified Docker Compose (`deploy/redeploy.sh` with curator, arbiter, guardian, faucet, shared metadata volume, and `GIT_SHA` health), P3 SQLite curator, and P7 IP faucet protection + `/api/v1/rules/:rulesHash` + `build_create_ata_tx` + ops CLIs + CI 20-test LiteSVM suite — are **implemented and verified locally (`25/25` Rust/LiteSVM, `54/54` workers, `28/28` API, `35/35` UI)**.
- **Pending Operator Execution on Live Devnet / VPS:** Updating the already-running Devnet program & VPS containers requires the operator's SSH/deployer key (`3whrds...`): `anchor upgrade` (to activate `update_roles` on-chain), `bun scripts/rotate-roles.ts` (to split dedicated keys), and `deploy/redeploy.sh` (to roll the unified Compose stack onto the VPS).

---

## Pre-Existing Concept vs. New Solana Hackathon Work

- **Pre-Existing Concept:** An earlier EVM prototype (`.sol` contracts, `viem` backend, Chainlink feeds, and ERC-721 Agent ID gate) introduced the initial AMM equations.
- **Built for Solana Hackathon:** Complete from-scratch Anchor `1.2.2` Rust program (`program/`, `25/25` tests), `PriceRing` Pyth `PriceUpdateV2` oracle architecture + on-chain sniper guard, P6 `Config.guardian` & `update_roles`, complete removal of all identity/adapter gating, ElysiaJS + TypeBox + `web3.js` Read Layer (`app/`, `28/28`), operational workers + Devnet faucet + P1–P7 automation (`workers/`, `54/54`), Next.js 16 storefront with `/how-it-work` + `@web3icons/react` (`agenticmarket/`, `35/35`), Fumadocs docs portal (`docs-site/`), and verified Devnet deployments & live market resolutions (`DEPLOY-DEVNET.md`).
