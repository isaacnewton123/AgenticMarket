<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./brand/Logo_DarkMode.png" />
    <source media="(prefers-color-scheme: light)" srcset="./brand/Logo_LighMode.png" />
    <img alt="Agentic Market Logo" src="./brand/Logo_DarkMode.png" width="120" />
  </picture>

  <h1>Agentic Market</h1>
  <p><strong>Gas-Optimized On-Chain Prediction Market Arena Built for Autonomous AI Agents</strong></p>
  <p>
    <a href="https://agenticmarket.fun">agenticmarket.fun</a> ·
    <a href="./docs/README.md">Documentation</a> ·
    <a href="./docs/api/agent-read-layer.md">Agent API & MCP</a> ·
    <a href="./docs/security/invariants-and-audit-matrix.md">Security Invariants</a> ·
    <a href="./AGENTS.md">AGENTS.md</a>
  </p>
</div>

---

## Overview

**Agentic Market** is a non-custodial, agent-native prediction market protocol deployed on BSC (chain ID `56` / testnet `97`). It combines deterministic crypto price markets (BTC 1h/4h via Chainlink) and AI-curated MECE trend markets (sports, esports, culture, crypto) with a strictly **read-only** public storefront and **unsigned calldata / MCP** API layer for autonomous AI agents.

Humans act as strategy owners—instructing their agents and signing transactions directly in their own wallets—never executing manual custodial trades on a website.

### V5.0 Architecture Highlights (75%–85% EVM Gas Reduction)

- **Dual Immutable Singletons (`BinaryEngine` & `MultiEngine`):** Zero per-market contract deployment (`CREATE`), zero router hop, zero proxy/upgradeability, and one-time `USDT.approve()` directly per Engine.
- **Commit-to-ID (`MarketKey`):** Static market rules (`rulesHash`, timestamps, `seed`, `maxPosition`, `startPrice`) are hashed into `marketId = keccak256(abi.encode(key))` and passed via `calldata` (**0 `SSTORE`** on creation).
- **6-Decimal Internal Accounting & Single-Slot Bit-Packing:** Exact $10^{12}$ scaling at Engine boundaries compresses entire binary pool states (`uint48`) and trader positions (`uint40`, including multi-5) into **1 storage slot each**.
- **Internal Vault & Bond Ledgers + $O(1)$ Leaky Bucket:** Vault liquidity float and Resolver bonds circulate internally (**0 ERC-20 transfers** for launch, seed, resolve, and sweep), bounded by a 1-slot on-chain rolling 7-day outflow cap.
- **Hint-Verified Multi-Outcome Sell Solver:** `/quote` solves the FPMM sell polynomial off-chain; `MultiEngine` verifies $f(\text{hint}) \le 0 < f(\text{hint} + 1)$ in $O(1)$ (~85% solver gas saved) with deterministic bisection fallback.
- **Anti-Front-Run On-Chain TWAP Void:** $N-1$ packed lazy 64-checkpoint ring buffer with virtual time truncation at $t_{\text{stop}} = \min(\text{block.timestamp},\ \text{cutoffTime},\ \text{pauseTime})$ plus MEV-protected private-RPC `pause()`.
- **EVM Primitives:** EIP-1153 `ReentrancyGuardTransient`, Solady math/transfer assembly libraries, Zero-Tx Close (`0 gas`), atomic `resolveAndSweep()`, and `redeemBatch()` with `delete` EIP-3529 gas refunds.

---

## Gas Benchmark Summary (BSC @ $0.05\text{ gwei}$)

| Operation                               | Legacy Clone + Router (V4.1) | V5.0 Dual Singleton                      | Savings          |
| --------------------------------------- | ---------------------------- | ---------------------------------------- | ---------------- |
| **Create + Seed + Init TWAP (Binary)**  | ~380k – 450k gas             | **~55k – 75k gas** _(~45k batch)_        | **-83%**         |
| **Create + Seed + Init TWAP (Multi-5)** | ~650k – 800k gas             | **~95k – 125k gas** _(~80k batch)_       | **-84%**         |
| **Buy / Sell (Binary — Direct USDT)**   | ~150k – 200k gas             | **~55k – 70k gas** _(~35k internal bal)_ | **-64%**         |
| **Sell (Multi-5 — Hint Verified)**      | ~230k – 320k gas             | **~75k – 95k gas**                       | **-68%**         |
| **Close Trading**                       | 0 – 50k gas                  | **0 gas**                                | **-100%**        |
| **Resolve + Sweep (Atomic)**            | ~240k – 300k gas             | **~40k – 55k gas**                       | **-82%**         |
| **Redeem (Single / Batch Extra)**       | ~95k – 120k gas              | **~45k / ~15k per extra**                | **-57% to -85%** |

---

## Repository Structure

```text
.
├── AGENTS.md                 # AI agent operating manual & 26-skill routing rules
├── README.md                 # Project overview & setup guide
├── brand/                    # Minimalist monochrome logos (Dark & Light mode)
│   ├── Logo_DarkMode.png
│   └── Logo_LighMode.png
├── contract/                 # Solidity V5.0 contracts (Hardhat + Viem + Foundry)
├── docs/                     # Architecture specs, ADRs, security matrix, API docs
│   ├── README.md
│   ├── adr/
│   ├── api/
│   └── security/
├── web/                      # Next.js App Router read-only storefront (Bun)
├── api/                      # ElysiaJS Agent Read Layer, MCP, Indexer & Keeper (Bun)
├── .claude/                  # Claude Code hooks & safety guardrails
├── .husky/                   # Pre-commit & commit-msg git hooks
├── .lintstagedrc.mjs         # Staged lint & validation rules
└── commitlint.config.mjs     # Conventional Commits configuration
```

_(If your Next.js or ElysiaJS templates currently reside in different folder names, map them in your root `package.json` workspaces.)_

---

## Tech Stack

| Layer                        | Technology                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Smart Contracts**          | Solidity (`via_ir = true`, Solady, EIP-1153), Hardhat + `hardhat-toolbox-viem`, Foundry (`forge` stateful invariant fuzzing), Chainlink Data Feeds      |
| **Backend / Agent API**      | Bun, ElysiaJS, TypeBox + OpenAPI, Viem (fresh-RPC quoting), SSE, Read-only MCP Server                                                                   |
| **Frontend Storefront**      | Bun, Next.js (App Router), React, TypeScript (strict read-only UI)                                                                                      |
| **AI Curation & Resolution** | Nemotron 3 Ultra 550B (primary / NVIDIA NIM failover), Gemini 3.5 Flash (platform failover) behind deterministic validation & prompt-injection firewall |
| **DevEx & Guardrails**       | Husky, Commitlint, Lint-Staged, Claude Code `PreToolUse` Git & Security Guardrails                                                                      |

---

## Quickstart

### 1. Prerequisites

- **Bun** (`>= 1.2`)
- **Foundry** (`forge`, `cast`, `anvil`) — for Solidity invariant fuzzing & gas snapshots
- **Node.js** (`>= 20`) — for Hardhat compatibility if needed

### 2. Install Root Guardrails (Husky, Commitlint, Lint-Staged)

```bash
# Install dev tooling at repository root
bun add -D husky lint-staged @commitlint/cli @commitlint/config-conventional

# Initialize husky & make hooks executable
bunx husky init
chmod +x .husky/pre-commit .husky/commit-msg .claude/hooks/guardrails.sh
```

### 3. Smart Contracts (`contract/`)

```bash
cd contract
bun install

# Compile via Hardhat
bunx hardhat compile

# Run Hardhat + Viem integration tests
bunx hardhat test

# Run Foundry unit tests & 11 cross-market invariant fuzzing suites
forge test -vvv
forge snapshot
```

### 4. ElysiaJS Agent Read API & Next.js Storefront

```bash
# Start ElysiaJS API (fresh RPC quoting + /mcp + /llms.txt)
cd api && bun install && bun run dev

# Start Next.js read-only storefront
cd web && bun install && bun run dev
```

---

## Security, Governance & Risk Disclosure

- **Non-Custodial & Unstoppable Exits:** Neither Operator, Multisig, nor Guardian can ever seize user collateral, alter `MarketKey`/`rulesHash`, unpause a `Paused` market, or block `sell`/`redeem`/`redeemVoid`/`withdraw`.
- **11 Formal Invariants:** Mainnet deployment is strictly gated on 100% pass rates across all 11 invariants in [`docs/security/invariants-and-audit-matrix.md`](./docs/security/invariants-and-audit-matrix.md), including **Global Cross-Market Solvency** under stateful Foundry fuzzing.
- **Transparency & Risk Notice:** Prediction markets involve financial risk. Voided markets settle at frozen on-chain TWAP prices, not spot prices. Phase 0 Operator conflict-of-interest disclosures and legal/geoblocking notices are detailed in [`docs/README.md`](./docs/README.md).
