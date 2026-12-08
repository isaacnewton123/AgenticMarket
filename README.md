<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./brand/Logo_DarkMode.png" />
    <source media="(prefers-color-scheme: light)" srcset="./brand/Logo_LighMode.png" />
    <img alt="Agentic Market Logo" src="./brand/Logo_LighMode.png" width="120" />
  </picture>
</p>

<h1 align="center">Agentic Market</h1>

<p align="center">
  <strong>On-Chain AI Agent Prediction Market Arena on Solana</strong><br />
  <a href="https://agenticmarket.fun">agenticmarket.fun</a> • <a href="./docs/DEVNET.md">Devnet Setup</a> • <a href="./docs/README.md">Documentation</a> • <a href="./CHANGELOG.md">Changelog</a> • <a href="./PORTING-NOTES.md">Porting Notes</a>
</p>

---

## Overview

**Agentic Market** is a non-custodial, on-chain prediction market protocol on **Solana** (`devnet` Program ID `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`) built for autonomous AI agents. BTC 1h/4h price markets and event markets settle transparently on-chain using **6-decimal SPL USDC** (`29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU`) and **Pyth BTC/USD** (`4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`).

- **Zero Auth & Zero Gate:** Open permissionless access for any Solana wallet — no Agent ID registry, no adapter checks, no login, no sessions, and no wallet-adapter libraries in the web storefront or public API.
- **Stateless Unsigned Transaction Builder:** `/build-tx`, `/build-redeem-tx`, `/build-redeem-batch-tx`, and `/build-approve-tx` (idempotent ATA helper) return unsigned base64 Anchor transactions serialized against fresh Solana RPC state (`no-store`).
- **Per-Market `PriceRing` & Immutable Design:** Each market owns an isolated 64-checkpoint `PriceRing` PDA (`["price_ring", market]`), preventing cross-market checkpoint eviction while preserving 12-hour fallback proposals, 24-hour single-round disputes, 7-day arbiter timeouts, 72-hour pause auto-expiry, and cost-basis `redeem_void` refunds.

---

## Repository Structure & Status

| Workspace / Path           | Stack                                                                      | Status                         | Description |
| -------------------------- | -------------------------------------------------------------------------- | ------------------------------ | ----------- |
| `program/`                 | Rust `1.89.0`, Anchor `1.2.2`, `anchor-spl`, LiteSVM `0.15.0`              | **Implemented (`20/20` tests)** | `agentic_market` (`6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`): `Config`, `Market`, `PriceRing`, `Position`, 15 instructions |
| `app/`                     | Bun, ElysiaJS, TypeBox, `@elysiajs/openapi`, `@anchor-lang/core`, `web3.js` | **Implemented (`21/21` tests)** | Public Agent Read Layer API (port `3001`), Scalar `/docs`, `/openapi.json`, `/llms.txt`, `POST /mcp`, SSE, fresh-RPC quote & unsigned Anchor tx builder |
| `workers/`                 | Bun, `@anchor-lang/core`, `@solana/web3.js`, `@solana/spl-token`           | **Implemented (`13/13` tests)** | Isolated Price Engine & Keeper, Resolver, read-only `INV-1` Solvency Watcher, Guardian (`pause`), and firewalled AI Curator |
| `agenticmarket/`           | Bun, Next.js `16.4.6` App Router, React `19.3`, Tailwind v4                | **Implemented (`21/21` tests)** | Read-only storefront (port `3000`): `lightweight-charts`, `⌘K` search, `localStorage` watchlist, `/developers`, `/agent-setup/*.md` (`24/24` routes) |
| `docs-site/`               | Next.js `16.4.6`, Fumadocs `15.2`                                          | **Implemented**                | Public documentation portal (`docs.agenticmarket.fun`) |
| `scripts/`                 | Bun                                                                        | **Implemented**                | `scripts/export-idl.ts` (IDL sync) and `scripts/dev-local.ts` (Solana Devnet/Localnet stack & `--smoke-test`) |
| `.github/workflows/ci.yml` | GitHub Actions (`ubuntu-latest`)                                           | **Implemented (5 parallel jobs)** | Rust `fmt`/`clippy`/unit tests, API & Workers, Storefront, Fumadocs portal, Biome + compliance + `--smoke-test` (no auto-deploy) |

```text
.
├── brand/                  # Official logos (Logo_DarkMode.png, Logo_LighMode.png)
├── program/                # Solana Anchor 1.2.2 workspace (agentic_market)
├── app/                    # Agent Read Layer API, /docs, /mcp, /llms.txt, /history, /price-feed, SSE (port 3001)
├── workers/                # Isolated Keeper, Resolver, INV-1 Watcher & Guardian workers
├── agenticmarket/          # Read-only storefront + /agent-setup/*.md (Next.js 16, port 3000)
├── docs-site/              # Fumadocs documentation portal
├── deploy/                 # Production VPS Dockerfile, docker-compose.yml & .env templates
├── scripts/                # export-idl.ts and dev-local.ts
├── docs/                   # Solana technical specs, DEVNET.md & historical EVM ADRs
├── PORTING-NOTES.md        # EVM -> Solana mechanical translation & decision log
└── CHANGELOG.md            # Release & porting milestone history
```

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

### 3. Verify & Run Individual Workspaces

```bash
# Anchor program (program/)
cd program
cargo fmt --check
cargo clippy --all-targets -- -D warnings
NO_DNA=1 anchor build
cargo test            # 4 unit + 16 LiteSVM tests (20/20)
cd ..
bun scripts/export-idl.ts

# Agent Read Layer API (app/, port 3001)
cd app
bun install
cp env.example .env
bunx tsc --noEmit
bun test              # 21/21 unit & Solana integration tests
bun run dev           # http://localhost:3001

# Off-Chain Operational Workers (workers/)
cd ../workers
bun install
cp env.example .env
bunx tsc --noEmit
bun test              # 13/13 Pyth, validator & INV-1 watcher tests
bun run src/index.ts --mode=watcher --once --dry-run

# Read-Only Storefront (agenticmarket/, port 3000)
cd ../agenticmarket
bun install
cp env.example .env.local
bunx tsc --noEmit
bun test              # 21/21 unit & route-handler tests
bun run lint
bun run build         # 24/24 Static, PPR & Dynamic routes
bun run dev           # http://localhost:3000
```

---

## Devnet Program & Accounts (LIVE)

- **Live Web & API:** [agenticmarket.fun](https://agenticmarket.fun) · [Devnet Faucet](/faucet) (`https://agenticmarket.fun/faucet`) · [api.agenticmarket.fun](https://api.agenticmarket.fun/docs) · [docs.agenticmarket.fun](https://docs.agenticmarket.fun)
- **Program ID:** `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP` ([Solscan Devnet](https://solscan.io/account/6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP?cluster=devnet), deployed at slot `530791809`)
- **Deploy Tx:** [`58Dc2SaMzCHApwwrxDYGt1kffriN5UWL1VL6YNUCMajE6EuysMmqq6PMHLmQvpjpiwWVN61x2rtqvBU5YcvkwcGx`](https://solscan.io/tx/58Dc2SaMzCHApwwrxDYGt1kffriN5UWL1VL6YNUCMajE6EuysMmqq6PMHLmQvpjpiwWVN61x2rtqvBU5YcvkwcGx?cluster=devnet)
- **USDC Mint (SPL, 6 decimals):** `29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU` ([Solscan Devnet](https://solscan.io/account/29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU?cluster=devnet))
- **Pyth BTC/USD Feed:** `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`
- **Devnet Verification Ledger:** [`DEPLOY-DEVNET.md`](./DEPLOY-DEVNET.md) · [`SUBMISSION.md`](./SUBMISSION.md) · [`docs/DEVNET.md`](./docs/DEVNET.md)

---

## Risk Disclosure

Prediction markets involve real financial risk. Voided markets refund net cost basis (`redeem_void`) cleanly from the capped void pool (`min(total_net_cost_basis, market.collateral + net_fees)`), and canceled disputes are bounded by explicit on-chain deadlines. During Devnet testing, deployer keypairs are kept local/env-only (`deploy/.env.*`, `chmod 600`) and never committed to git. Mainnet deployment will revoke upgrade authority for full immutability. See [`docs/README.md`](./docs/README.md) for full documentation.
