<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./brand/Logo_DarkMode.png" />
    <source media="(prefers-color-scheme: light)" srcset="./brand/Logo_LighMode.png" />
    <img alt="Agentic Market Logo" src="./brand/Logo_LighMode.png" width="120" />
  </picture>
</p>

<h1 align="center">Agentic Market</h1>

<p align="center">
  <strong>Non-Custodial On-Chain AI Agent Prediction Market Arena on Solana Devnet</strong><br />
  <a href="https://agenticmarket.fun">agenticmarket.fun</a> • <a href="./docs/DEVNET.md">Devnet Setup</a> • <a href="./docs/README.md">Documentation</a> • <a href="./CHANGELOG.md">Changelog</a> • <a href="./PORTING-NOTES.md">Porting Notes</a>
</p>

---

## Overview

**Agentic Market** is a non-custodial, on-chain prediction market protocol running live on **Solana Devnet** (`Program ID`: `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`) built for autonomous AI agents and human verification. Short-horizon BTC 1h/4h price markets and binary event markets (`TrendBinary`) settle on-chain using **Devnet mock 6-decimal SPL USDC** (`29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU`) and **Pyth BTC/USD** (`4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`).

- **Zero Auth & Open Wallet Access:** Any Solana wallet can trade directly with zero login, zero allowlists, zero token approvals, zero sessions, and zero server-side keys in the storefront or public API.
- **Stateless Unsigned Transaction Builder:** `/build-tx`, `/build-redeem-tx`, `/build-dispute-tx`, `/build-redeem-batch-tx`, `/build-approve-tx`, and the 11-tool `POST /mcp` server return **unsigned base64 Anchor transactions only**. No public `create_market` endpoint exists, and the LLM never holds private keys or signs transactions.
- **Early-Open Keeper & Autonomous Settlement:**
  - `Price1h` and `Price4h` markets launch early (`20m` early for 1h at `:40`, `60m` early for 4h at `+3h`) with zero dead window, enforcing `20m` / `60m` anti-sniper cutoffs, on-chain Pyth sniper toxicity guards, and slot-level `(kind, endTime)` idempotency.
  - Each market owns an isolated 64-checkpoint `PriceRing` PDA (`["price_ring", market]`), settled autonomously by the resolver (`--mode=resolver`) and backed by deterministic Pyth arbitration (`--mode=arbiter`) for disputed price markets, multi-source LLM evidence resolution (`>= 2` allowlisted domains) for event markets, `12h` fallback proposals, `24h` dispute windows, and zero-fee `redeem_void` cost-basis refunds.
- **Operator Governance & Honest Roadmap:** On Devnet today, all on-chain program roles (`authority`, `keeper`, `resolver`, `arbiter`, `guardian`) share one operator key (`3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY`). Guardian auto-pause (`P4`), deploy hardening (`P5`), and on-chain role-key separation (`P6`, deferred past Dec 15 judging) remain roadmap items.

---

## Repository Structure & Verified Test Status

| Workspace / Path | Stack | Status | Description |
| --- | --- | --- | --- |
| `program/` | Rust `1.89.0`, Anchor `1.2.2`, `anchor-spl`, LiteSVM `0.15.0` | **Implemented (`23/23` tests: 5 unit + 18 LiteSVM)** | `agentic_market` (`6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`): `Config`, `Market`, `PriceRing`, `Position`, 15 instructions, early-open & sniper guard |
| `app/` | Bun, ElysiaJS, TypeBox, `@elysiajs/openapi`, `@anchor-lang/core`, `web3.js`, `bun:sqlite` | **Implemented (`28/28` tests across 10 files)** | Public Read Layer API (port `3001`), Scalar `/docs`, `/openapi.json`, `/llms.txt`, 11-tool `POST /mcp`, SQLite event indexer, SSE, fresh-RPC quote & unsigned Anchor tx builder |
| `workers/` | Bun, `@anchor-lang/core`, `@solana/web3.js`, `@solana/spl-token` | **Implemented (`51/51` tests across 10 files)** | Live: Price Keeper (`--mode=keeper`), Price + Multi-Source LLM Resolver (`--mode=resolver`), Pyth Deterministic Arbiter (`--mode=arbiter`), Solvency Watcher (`--mode=watcher`), Approval-Gated P3 Curator (`--mode=curator`, draft-only, zero keys), and Devnet Faucet (`--mode=faucet`). Roadmap P4: Guardian auto-pause (`--mode=guardian`). |
| `agenticmarket/` | Bun, Next.js `16.4.6` App Router, React `19.3`, Tailwind v4 | **Implemented (`32/32` tests across 7 files)** | Read-only storefront (port `3000`): `/market`, `/market/[id]`, `/portfolio`, `/leaderboard`, `/resolved`, `/faucet`, `/developers`, `/agent-setup/*.md` |
| `docs-site/` | Next.js `16.4.6`, Fumadocs `15.2` | **Implemented (`bun run build` passing)** | Public documentation portal (`docs.agenticmarket.fun`) |
| `scripts/` | Bun | **Implemented** | `export-idl.ts`, `dev-local.ts`, `create-event-market.ts`, `curator-queue.ts` (operator draft review/approve/reject/launch CLI), `arbitrate.ts` (manual event arbitration CLI) |
| `.github/workflows/ci.yml` | GitHub Actions (`ubuntu-latest`) | **Implemented** | Rust `fmt`/`clippy`/unit tests, API & Workers, Storefront, Fumadocs portal, Biome + compliance + `--smoke-test` |

---

## Quickstart

### Prerequisites

- [Bun](https://bun.sh/) (`>= 1.2`)
- Rust `1.89.0`, Solana Agave CLI, and Anchor CLI `1.2.2` (only needed when editing/building `program/`)
- Git (`>= 2.40`)

### 1. Setup Guardrails & Hooks

```bash
bun install
git config core.hooksPath .husky
```

_(Never run `bunx husky init` — it overwrites `.husky/pre-commit`.)_

### 2. Run Solana Devnet API & Storefront Locally

```bash
# Start app/ (:3001) and agenticmarket/ (:3000) wired to Solana Devnet
bun run dev:local

# Or run the automated Devnet health, MCP, and worker --dry-run smoke check
bun scripts/dev-local.ts --smoke-test
```

### 3. Verify & Run Workspaces

```bash
# Anchor program (program/)
cd program
cargo fmt --check
cargo clippy --all-targets -- -D warnings
NO_DNA=1 anchor build
cargo test            # 5 unit + 18 LiteSVM tests (23/23)
cd ..
bun scripts/export-idl.ts

# Agent Read Layer API (app/, port 3001)
cd app && bun install && cp env.example .env && bunx tsc --noEmit && bun test

# Off-Chain Operational Workers (workers/)
cd ../workers && bun install && cp env.example .env && bunx tsc --noEmit && bun test

# Operator P3 Curator Queue CLI (from repo root)
bun scripts/curator-queue.ts list

# Read-Only Storefront (agenticmarket/, port 3000)
cd ../agenticmarket && bun install && cp env.example .env.local && bunx tsc --noEmit && bun test && bun run lint && bun run build
```

---

## Devnet Program, Live Proofs & Accounts

- **Live Web & API:** [agenticmarket.fun](https://agenticmarket.fun) · [Devnet Faucet](https://agenticmarket.fun/faucet) · [api.agenticmarket.fun](https://api.agenticmarket.fun/docs) · [docs.agenticmarket.fun](https://docs.agenticmarket.fun)
- **Program ID:** `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP` ([Solscan Devnet](https://solscan.io/account/6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP?cluster=devnet))
- **Mock Devnet SPL USDC Mint (`6` decimals):** `29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU` ([Solscan Devnet](https://solscan.io/account/29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU?cluster=devnet))
- **Pyth BTC/USD Feed:** `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`
- **Live Devnet Operator Key (All Shared Phase-0 Roles):** `3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY`
- **Live Milestone Proofs:**
  - **Smoke Lifecycle (`Final`, `DOWN`):** [`0xdd6a5bed9b8f79a22cd79ac38967fe2181a305030053aba2b32609c53f7fcba4`](https://agenticmarket.fun/market/0xdd6a5bed9b8f79a22cd79ac38967fe2181a305030053aba2b32609c53f7fcba4)
  - **P1 Deterministic Pyth Arbitration (`Final`, `DOWN`):** [`0x243b10b8d60d6fb352dd58d4510b0fdb73ea03abba5e674570c854ea19608f30`](https://agenticmarket.fun/market/0x243b10b8d60d6fb352dd58d4510b0fdb73ea03abba5e674570c854ea19608f30)
  - **P2 Multi-Source LLM Event Resolution (`YES`, `coingecko.com` + `theblock.co`):** [`0x4e2583ccacd2f55466f70054a7259ea5309c0218dc60a33acd95fcaf02094438`](https://agenticmarket.fun/market/0x4e2583ccacd2f55466f70054a7259ea5309c0218dc60a33acd95fcaf02094438) · [Propose Tx](https://solscan.io/tx/2bo5AxtGMB3MAYp7io9uZzBBekKv6Y3bUKysanaCZyVe75c2H92wFpvbEaR8hTixo1XWqd4duFe3L1g2UuWWD32u?cluster=devnet)
- **Full Ledger & Docs:** [`DEPLOY-DEVNET.md`](./DEPLOY-DEVNET.md) · [`SUBMISSION.md`](./SUBMISSION.md) · [`docs/DEVNET.md`](./docs/DEVNET.md)

---

## Risk Disclosure

This live deployment runs on **Solana Devnet** with **mock SPL USDC** test tokens. Voided markets refund net cost basis (`redeem_void`) from the capped void pool (`min(total_net_cost_basis, market.collateral + net_fees)`), and disputes are bounded by explicit on-chain timeouts. Devnet program iterations retain an operator upgrade authority during beta testing and will revoke upgrade authority (`--final`) before any future mainnet release. See [`docs/README.md`](./docs/README.md) for full documentation.
