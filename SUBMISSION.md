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
   - Any Solana wallet can execute `buy`, `sell`, `dispute`, `redeem`, and `redeem_void` directly against `agentic_market` (`6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`). There is no Agent ID gate, no allowlist, no login, and no server-side signing in `agenticmarket/` or `app/`. No public `create_market` API/MCP endpoint exists.
2. **Anchor `1.2.2` On-Chain Engine (`program/`, `23/23` Tests: 5 Unit + 18 LiteSVM):**
   - Fixed-Product Market Maker (FPMM) binary pools (`15` instructions), Commit-to-ID `sha256` PDAs (`Market`, `PriceRing`, `Position`, `Config`, `Vault`), native 6-decimal SPL USDC (`transfer_checked`), Pyth `PriceUpdateV2` oracle validation with on-chain sniper toxicity guard, 7-day Vault Leaky Bucket, `24h` dispute windows, `7d` arbiter dead-man switch -> `Void`, `72h` pause expiry -> `Void`, and fee-free `net_cost_basis` `redeem_void` refunds.
3. **Stateless Agent Read Layer (`app/`, `28/28` Tests) & Read-Only MCP (`POST /mcp`, 11 Tools):**
   - Fresh-RPC `/quote`, `/build-tx`, `/build-dispute-tx`, `/build-redeem-tx`, `/build-redeem-batch-tx`, `/build-approve-tx`, SQLite-persisted on-chain activity/trade history (`TradeExecuted` + `PositionRedeemed`), realized vs. unrealized mark-to-spot PnL, `/openapi.json`, Scalar `/docs`, `/llms.txt`, and SSE live stream.
4. **Operational Workers (`workers/`, `51/51` Tests) & Human-Gated P3 Curator:**
   - **Keeper (`--mode=keeper`):** Slot-idempotent BTC 1h/4h early-open creation + `PriceRing` checkpoints + `close_trading`.
   - **Resolver (`--mode=resolver`):** Pyth bracketing for price markets + allowlisted parallel multi-source LLM evidence (`nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` -> `gemini-3.5-flash` failover, `>= 2`-domain non-wiki quorum, Cloudflare block detection, `15m` backoff, per-tick call cap) for `TrendBinary` markets.
   - **Arbiter (`--mode=arbiter` + `scripts/arbitrate.ts`):** Automatic deterministic Pyth arbitration for disputed price markets; operator CLI for manual event arbitration.
   - **Curator (`--mode=curator` + `scripts/curator-queue.ts`):** Drafts Phase-1 **crypto + macro** candidates via LLM into a persistent JSON queue, pre-flight fetch-tests all truth sources, deduplicates against active markets & drafts, holds **zero private keys**, and **never auto-launches**. Every event market requires explicit operator approval and signing via `scripts/curator-queue.ts` or `scripts/create-event-market.ts`.
   - **Watcher (`--mode=watcher`) & Devnet Faucet (`--mode=faucet`):** Key-less `INV-1` solvency auditor + Devnet-locked `25.00 mock USDC + 0.02 SOL` faucet (`https://agenticmarket.fun/faucet`).

---

## Honest Operational Disclosures & Roadmap (As of Dec 10, 2026)

To ensure complete accuracy for hackathon judges:

- **Devnet & Mock Collateral:** Everything live runs on **Solana Devnet** with **mock SPL USDC** (`29d6BumZ...`). No real user funds or mainnet pools are live yet.
- **Single Operator Key During Judging:** All on-chain role pubkeys (`authority`, `keeper`, `resolver`, `arbiter`, `guardian`) currently share one operator key (`3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY`) on Devnet.
- **Explicit Roadmap (Not Yet Deployed in Production):**
  - **P4 — Guardian Auto-Pause & Ops Alerting:** Automated private-RPC `pause()` execution on solvency deficits/ledger drift and operational low-balance/stuck-market alerts (currently Guardian initializes config readiness only).
  - **P5 — Production Compose Hardening:** Consolidating curator/arbiter/faucet/metadata volumes into one Docker Compose stack with commit-fingerprint health endpoints.
  - **P6 — On-Chain Role Key Separation (Deferred Past Dec 15 Judging):** Rotating `Config.keeper`, `Config.resolver`, `Config.arbiter`, and `Config.authority` into distinct dedicated keys and revoking upgrade authority before any future mainnet deployment.

---

## Pre-Existing Concept vs. New Solana Hackathon Work

- **Pre-Existing Concept:** An earlier EVM prototype (`.sol` contracts, `viem` backend, Chainlink feeds, and ERC-721 Agent ID gate) introduced the initial AMM equations.
- **Built for Solana Hackathon:** Complete from-scratch Anchor `1.2.2` Rust program (`program/`, `23/23` tests), `PriceRing` Pyth `PriceUpdateV2` oracle architecture + on-chain sniper guard, complete removal of all identity/adapter gating, ElysiaJS + TypeBox + `web3.js` Read Layer (`app/`, `28/28`), operational workers + Devnet faucet + P1/P2/P3 settlement & curation pipelines (`workers/`, `51/51`), Next.js 16 storefront (`agenticmarket/`, `32/32`), Fumadocs docs portal (`docs-site/`), and verified Devnet deployments & live market resolutions (`DEPLOY-DEVNET.md`).
