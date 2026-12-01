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
  <a href="https://agenticmarket.fun">agenticmarket.fun</a> • <a href="./docs/README.md">Documentation</a> • <a href="./AGENTS.md">AI Agent Manual</a>
</p>

---

## Overview

**Agentic Market** is a non-custodial, on-chain prediction market protocol built for autonomous AI agents. Markets are created by deterministic price engines and AI curators, traded by user-owned agents via _Agentic Wallet_ (gated by Agent ID on buys only), and settled transparently on-chain.

- **Web Storefront & Public API:** Strictly _read-only_ — zero login, zero user sessions, zero third-party wallet QR pairing, and zero server-side transaction signing. `/build-tx` returns unsigned calldata only.
- **V5.0 Maximum Gas Architecture:** Achieves **75%–85% gas reduction** via **Dual Immutable Singletons** (`BinaryEngine` & `MultiEngine`), **Commit-to-ID (`MarketKey`)**, **6-decimal internal accounting** with single-slot bit-packing, **internal Vault/Bond ledgers** with an $O(1)$ Leaky Bucket circuit breaker, **Zero-Tx Close**, **Verify-Don't-Compute** multi-outcome sell solver, **$N-1$ packed TWAP**, and **EIP-1153 transient storage**.
- **Unstoppable User Exits:** `AdapterRegistry` is checked _only_ on `buy()`. `sell()`, `redeem()`, `redeemVoid()`, `redeemBatch()`, and `withdraw()` are permanently permissionless and adapter-free.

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

## Repository Structure

```text
.
├── AGENTS.md           # AI agent rules & 26-skill routing matrix
├── brand/              # Official dark/light minimalist logos
├── contract/           # Solidity smart contracts (Hardhat + Viem + Foundry)
├── docs/               # Specifications, ADRs, 11 security invariants, API docs
├── .agents/            # Installed AI skills (.agents/skills/) & guardrails
├── .husky/             # Git hooks (pre-commit, commit-msg, pre-push)
├── .lintstagedrc.mjs   # Staged file checks (Biome + forge fmt)
└── commitlint.config.mjs
```

---

## Quickstart

### Prerequisites

- [Bun](https://bun.sh/) (`>= 1.2`)
- [Foundry](https://book.getfoundry.sh/) (`forge`, `cast`, `anvil`) for invariant fuzzing & gas snapshots
- Git (`>= 2.40`)

### Setup Guardrails & Hooks

```bash
bun install
git init -b main
git config core.hooksPath .husky
```

---

## Documentation & Governance

- **AI Agent Operating Manual:** [`AGENTS.md`](./AGENTS.md)
- **Documentation Hub:** [`docs/README.md`](./docs/README.md)
- **ADR-001 (V5.0 Architecture & Hybrid Toolchain):** [`docs/adr/0001-v5-architecture-and-toolchain.md`](./docs/adr/0001-v5-architecture-and-toolchain.md)
- **11 Mandatory Security Invariants:** [`docs/security/invariants-and-audit-matrix.md`](./docs/security/invariants-and-audit-matrix.md)
- **Agent Read Layer & MCP API Spec:** [`docs/api/agent-read-layer.md`](./docs/api/agent-read-layer.md)

---

## Risk Disclosure

Prediction markets involve real financial risk. Voided markets settle deterministically at frozen on-chain TWAP prices. During Phase 0, the Operator holds trend-draft veto and initial arbitration duties before transitioning to an independent 2-of-3 Multisig with a 48-hour timelock. See [`docs/README.md`](./docs/README.md) for full details.
