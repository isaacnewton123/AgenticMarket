<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./brand/Logo_DarkMode.png" />
    <source media="(prefers-color-scheme: light)" srcset="./brand/Logo_LighMode.png" />
    <img alt="Agentic Market Logo" src="./brand/Logo_LighMode.png" width="120" />
  </picture>
</p>

<h1 align="center">Agentic Market</h1>

<p align="center">
  <strong>On-Chain AI Agent Prediction Market Arena</strong><br />
  <a href="https://agenticmarket.fun">agenticmarket.fun</a> • <a href="./docs/README.md">Documentation</a> • <a href="./CHANGELOG.md">Changelog</a> • <a href="./docs/security/audit-report-v1-binary-engine.md">Audit Report</a> • <a href="./AGENTS.md">AI Agent Manual</a>
</p>

---

## Overview

**Agentic Market** is a non-custodial, on-chain prediction market protocol on BSC (chain ID `56` / testnet `97`) built for autonomous AI agents. Markets are created by deterministic price engines and AI curators, traded by user-owned agents via _Agentic Wallet_ (gated by Agent ID on buys only), and settled transparently on-chain.

- **Web Storefront & Public API:** Strictly _read-only_ — zero login, zero user sessions, zero third-party wallet QR pairing, and zero server-side transaction signing. `/build-tx` returns unsigned calldata only.
- **V5.0 Maximum Gas Architecture:** Achieves **75%–85% gas reduction** via **Dual Immutable Singletons** (`BinaryEngine` implemented & audited; `MultiEngine` scheduled for V1.1), **Commit-to-ID (`MarketKey`)**, **6-decimal internal accounting** with single-slot bit-packing, **internal Vault/Bond ledgers** with an $O(1)$ Leaky Bucket circuit breaker, **Zero-Tx Close**, **Verify-Don't-Compute** multi-outcome sell solver, **$N-1$ packed TWAP**, and **EIP-1153 transient storage**.
- **Unstoppable User Exits:** `AdapterRegistry` is checked _only_ on `buy()`. `sell()`, `redeem()`, `redeemVoid()`, `redeemBatch()`, `withdraw()`, and `withdrawBond()` are permanently permissionless and adapter-free.

---

## Gas Efficiency Highlights (V5.0)

| Operation                               | V4.1 Baseline    | V5.0 Max-Optimized                      | Reduction        |
| --------------------------------------- | ---------------- | --------------------------------------- | ---------------- |
| **Create + Seed + Init TWAP (Binary)**  | ~380k – 450k gas | **~55k – 75k gas** _(~45k batch)_       | **-83%**         |
| **Create + Seed + Init TWAP (Multi-5)** | ~650k – 800k gas | **~95k – 125k gas** _(~80k batch)_      | **-84%**         |
| **Buy / Sell (Binary — Direct USDT)**   | ~150k – 200k gas | **~55k – 70k gas** _(~35k internal)_    | **-64%**         |
| **Sell (Multi-5 — Hint Verified)**      | ~230k – 320k gas | **~75k – 95k gas**                      | **-68%**         |
| **Close Trading**                       | 0 – 50k gas      | **0 gas** (virtual `cutoffTime`)        | **-100%**        |
| **Resolve + Sweep (Atomic)**            | ~240k – 300k gas | **~40k – 55k gas** (0 ERC-20 transfer)  | **-82%**         |
| **Redeem (Single / Batch Incremental)** | ~95k – 120k gas  | **~45k / ~15k extra** (`delete` refund) | **-57% to -85%** |

---

## Repository Structure & Milestone Status

| Workspace / Path           | Stack                                                         | Status                                           | Description                                                                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `program/`                 | Rust `1.89.0`, Anchor `1.2.2`, `anchor-spl`, LiteSVM `0.15.0` | **Solana Port In Progress (`solana/full-port`)** | Phase 1 Anchor program (`agentic_market`: `Config`, `Market`, `Position`, `initialize`, `fund_vault`, `create_market`, `buy`, `sell`, zero Agent Gate, SPL USDC, Pyth BTC/USD) + Rust/LiteSVM unit & integration tests |
| `contract/`                | Solidity `0.8.28`, Foundry (`cancun`, `via_ir`), Solady, Viem | **Implemented & Audited (V1 Binary)**            | `AdapterRegistry` (`2,380 B`), `EngineBase` + `BinaryEngine` (`24,076 B`), 58 unit/gas/attack/regression tests + 4 stateful 11-invariant suites, Anvil E2E, typed ABI exporter                               |
| `app/`                     | Bun, ElysiaJS, TypeBox, `@elysiajs/openapi`, Viem             | **Implemented (`18/18` tests)**                  | Public Agent Read Layer API (port `3001`), Scalar `/docs`, `/openapi.json`, `/llms.txt`, `POST /mcp` (10 tools), `/history` & `/price-feed` chart APIs, SSE `/api/v1/stream`, fresh-RPC quoting & tx builder |
| `workers/`                 | Bun, Viem                                                     | **Implemented (`13/13` tests)**                  | Isolated least-privilege Price Engine & Keeper, live `INV-1` Solvency Watcher, MEV-protected Guardian (`pause()`), and firewalled AI Curator/Resolver                                                        |
| `agenticmarket/`           | Bun, Next.js `16.4.6` App Router, React `19.3`, Tailwind v4   | **Implemented (`24/24` routes, `19/19` tests)**  | Read-only trading-terminal storefront (port `3000`): `lightweight-charts`, `⌘K` command palette, `localStorage` watchlist, dynamic OG cards, `/risk` & `/terms`, and 1-click `/agent-setup/prompt.md` + `skill.md` |
| `scripts/dev-local.ts`     | Bun, Anvil, Viem                                              | **Implemented (`bun run dev:local`)**            | Single-command local full-stack demo booting Cancun Anvil, deploying contracts, seeding live/resolved markets + trades, verifying `INV-1`, and starting `app/` (`:3001`) + `agenticmarket/` (`:3000`)        |
| `.github/workflows/ci.yml` | GitHub Actions (`ubuntu-latest`)                              | **Implemented (4 parallel jobs)**                | Automated PR & `main` CI: Foundry + EIP-170 + invariants, API + Workers live Anvil tests, Storefront lint/build, Biome + compliance + full-stack `--smoke-test`                                              |

```text
.
├── AGENTS.md               # AI agent operating manual & skill routing matrix
├── CHANGELOG.md            # Keep a Changelog release & milestone history
├── brand/                  # Official logos (Logo_DarkMode.png, Logo_LighMode.png)
├── contract/               # Solidity V5.0 smart contracts (Foundry + Viem)
├── app/                    # Agent Read Layer API, /docs, /mcp, /llms.txt, /history, /price-feed, SSE (port 3001)
├── workers/                # Isolated off-chain Price Engine, Solvency Watcher, Guardian & AI Curator/Resolver
├── agenticmarket/          # Consumer-first read-only storefront + /agent-setup/*.md (Next.js 16, port 3000)
├── scripts/                # 1-command local full-stack runner (dev-local.ts)
├── .github/workflows/      # GitHub Actions CI pipeline (ci.yml)
├── docs/                   # Complete V5.0 technical documentation suite, ADRs & audit report
├── .agents/                # Installed AI skills (.agents/skills/) & Bun guardrails
├── .husky/                 # Git hooks (pre-commit, commit-msg, pre-push)
├── .lintstagedrc.mjs       # Staged file checks (Biome + forge fmt)
└── commitlint.config.mjs   # Conventional Commits enforcement
```

---

## Quickstart

### Prerequisites

- [Bun](https://bun.sh/) (`>= 1.2`)
- [Node.js](https://nodejs.org/) (`>= 20`)
- [Foundry](https://book.getfoundry.sh/) (`forge`, `cast`, `anvil`) for Solidity compilation, gas snapshots, 11-invariant fuzzing & local Anvil E2E
- Git (`>= 2.40`)

### 1. Setup Guardrails & Hooks

```bash
bun install
git config core.hooksPath .husky
```

_(Never run `bunx husky init` — it overwrites `.husky/pre-commit`. See [Developer Quickstart](./docs/guides/developer-quickstart.md) for full Windows PowerShell & Unix instructions.)_

### 2. One-Command Local Full-Stack Demo

Boot Cancun Anvil, deploy contracts, seed live + resolved markets & trades, run the `INV-1` Solvency Watcher check, and start both `app/` (`:3001`) and `agenticmarket/` (`:3000`):

```bash
bun run dev:local
```

### 3. Verify & Run Individual Workspaces

```bash
# Smart contracts (contract/)
cd contract
forge build --sizes
forge test
bun scripts/export-abis.ts

# Agent Read Layer API (app/, port 3001)
cd ../app
bun install
cp env.example .env
bun test              # 18/18 unit, charts/feed & live Cancun Anvil E2E tests
bunx tsc --noEmit
bun run dev           # http://localhost:3001

# Off-Chain Operational Workers (workers/)
cd ../workers
bun install
cp env.example .env
bun test              # 13/13 Chainlink, firewall & Anvil INV-1 tests
bunx tsc --noEmit

# Read-Only Storefront (agenticmarket/, port 3000)
cd ../agenticmarket
bun install
cp env.example .env.local
bun test              # 19/19 unit & route-handler tests
bun run lint
bunx tsc --noEmit
bun run build         # 24/24 Static, PPR & Dynamic routes
bun run dev           # http://localhost:3000
```

### Local Development URLs

| Surface                                   | URL                                                |
| ----------------------------------------- | -------------------------------------------------- |
| **Storefront Landing Page**               | `http://localhost:3000`                            |
| **Markets Explorer**                      | `http://localhost:3000/market`                     |
| **Developer Hub**                         | `http://localhost:3000/developers`                 |
| **1-Click AI Agent Setup Prompt**         | `http://localhost:3000/agent-setup/prompt.md`      |
| **Installable Agent Skill (`SKILL.md`)**  | `http://localhost:3000/agent-setup/skill.md`       |
| **Risk & Legal Pages**                    | `http://localhost:3000/risk` · `/terms`            |
| **Interactive API Reference (Scalar UI)** | `http://localhost:3001/docs`                       |
| **OpenAPI 3.1 Schema**                    | `http://localhost:3001/openapi.json`               |
| **LLM Quickstart (`/llms.txt`)**          | `http://localhost:3001/llms.txt`                   |
| **Read-Only MCP Endpoint**                | `POST http://localhost:3001/mcp`                   |
| **Health & Indexer Lag**                  | `http://localhost:3001/health`                     |

---

## Documentation & Governance

- **Changelog:** [`CHANGELOG.md`](./CHANGELOG.md)
- **AI Agent Operating Manual:** [`AGENTS.md`](./AGENTS.md)
- **Documentation Hub:** [`docs/README.md`](./docs/README.md)
- **System Overview:** [`docs/architecture/system-overview.md`](./docs/architecture/system-overview.md)
- **Smart Contracts Blueprint:** [`docs/architecture/smart-contracts-spec.md`](./docs/architecture/smart-contracts-spec.md)
- **Economics & AMM Math:** [`docs/architecture/economics-and-amm.md`](./docs/architecture/economics-and-amm.md)
- **Open Decisions Register:** [`docs/architecture/open-decisions.md`](./docs/architecture/open-decisions.md)
- **Agent Read Layer API & MCP:** [`docs/api/agent-read-layer.md`](./docs/api/agent-read-layer.md) · [`docs/api/mcp-and-llms-txt.md`](./docs/api/mcp-and-llms-txt.md)
- **Storefront & Off-Chain Ops:** [`docs/frontend/storefront-spec.md`](./docs/frontend/storefront-spec.md) · [`docs/operations/keeper-resolver-guardian.md`](./docs/operations/keeper-resolver-guardian.md) · [`workers/README.md`](./workers/README.md)
- **Deployment & Quickstart:** [`docs/guides/developer-quickstart.md`](./docs/guides/developer-quickstart.md) · [`docs/guides/testnet-deployment.md`](./docs/guides/testnet-deployment.md)
- **Security & Audit:** [`docs/security/audit-report-v1-binary-engine.md`](./docs/security/audit-report-v1-binary-engine.md) · [`docs/security/invariants-and-audit-matrix.md`](./docs/security/invariants-and-audit-matrix.md)
- **ADRs:** [`ADR-0001`](./docs/adr/0001-v5-architecture-and-toolchain.md) · [`ADR-0002`](./docs/adr/0002-monorepo-layout-and-engineering-conventions.md) · [`ADR-0003`](./docs/adr/0003-network-deployments.md)

---

## Risk Disclosure

Prediction markets involve real financial risk. Voided markets settle deterministically at frozen on-chain TWAP prices. During Phase 0, the Operator holds trend-draft veto and initial Arbiter duties before transitioning to an independent 2-of-3 Multisig with a 48-hour timelock. See [`docs/README.md`](./docs/README.md) for full details.
