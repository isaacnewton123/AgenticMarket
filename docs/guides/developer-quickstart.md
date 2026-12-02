# Developer Quickstart Guide

> **Audience:** Human contributors and AI coding agents setting up the **Agentic Market** monorepo locally on Windows (PowerShell) or Unix/macOS.
> **Companion docs:** [ADR-0002](../adr/0002-monorepo-layout-and-engineering-conventions.md), [AGENTS.md](../../AGENTS.md), [CHANGELOG.md](../../CHANGELOG.md).

---

## 1. Prerequisites

| Tool                                   | Minimum Version | Purpose                                                                                                  |
| -------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------- |
| **Bun**                                | `>= 1.2`        | Root tooling, `app/` (ElysiaJS), `agenticmarket/` (Next.js), ABI export, `viem` tests, guardrail hooks   |
| **Foundry** (`forge`, `cast`, `anvil`) | Latest stable   | Solidity compilation, unit tests, gas snapshots (`forge snapshot`), 11-invariant fuzzing, `forge script` |
| **Git**                                | `>= 2.40`       | Branching & `.husky` hooks                                                                               |

### Installing Foundry

- **Unix / macOS / WSL:**

  ```bash
  curl -L https://foundry.paradigm.xyz | bash
  foundryup
  ```
- **Windows (PowerShell):** Install via `foundryup` in Git Bash / WSL, or download the official Windows release binaries from [Foundry Releases](https://github.com/foundry-rs/foundry/releases) and add `forge.exe`, `cast.exe`, and `anvil.exe` to your `PATH`.

---

## 2. Repository Setup

```bash
# 1. Install root dev tooling (Biome, Commitlint, Lint-Staged, Husky)
bun install

# 2. Point Git to the repository's .husky hooks
git config core.hooksPath .husky
```

> [!CAUTION]
> **NEVER run `bunx husky init`.** It overwrites `.husky/pre-commit` and deletes the repository's secret-scanning, legacy-branding, Solidity-build, and TypeScript-typecheck gates. Only `git config core.hooksPath .husky` is needed.

On Unix/macOS, ensure hook scripts are executable:

```bash
chmod +x .husky/pre-commit .husky/commit-msg .husky/pre-push
```

---

## 3. Running & Verifying Workspaces

### 3.0 One-Command Local Full-Stack Demo (`bun run dev:local`)

Spin up the entire live stack locally in one command — boots Cancun Anvil, deploys `AdapterRegistry` + `BinaryEngine` + `MockUSDT18` + `MockAgentIdAdapter` + `MockChainlinkFeed`, seeds 5 realistic markets (4 live + 1 settled) with multi-agent trades, runs the `INV-1` Solvency Watcher check, and launches both `app/` (`:3001`) and `agenticmarket/` (`:3000`):

```bash
bun run dev:local
# Or run automated full-stack CI smoke test (exits 0 on pass):
bun scripts/dev-local.ts --smoke-test
```

### 3.1 Smart Contracts (`contract/`)

```bash
cd contract

# Compile & check contract bytecode sizes (solc 0.8.28, cancun, via_ir = true, optimizer_runs = 1)
forge build --sizes

# Run unit, gas, attack & audit regression tests (58 tests) + 4 stateful 11-invariant suites
forge test

# Run deep 11-invariant fuzzing profile (1,024 runs x 128 depth = 131,072 calls)
forge test --match-path "test/invariants/*" --profile deep

# Verify formatting & gas snapshot
forge fmt --check
forge snapshot --check

# Export typed Viem ABIs (as const) from contract/out/*.json to app/src/abi/ & agenticmarket/lib/abi/
bun scripts/export-abis.ts

# Run repeatable Anvil (Cancun) + DeployTestnet.s.sol + Viem E2E verification
bun scripts/verify-anvil-e2e.ts
```

### 3.2 ElysiaJS Agent Read Layer (`app/`, port `3001`)

**Unix / macOS / Git Bash:**

```bash
cd app
bun install
cp env.example .env
bun test              # 18/18 unit, charts/feed & live Cancun Anvil E2E tests (316 assertions)
bunx tsc --noEmit     # TypeScript check
bun run dev           # http://localhost:3001 (Scalar UI at /docs, /openapi.json, /llms.txt, POST /mcp)
```

**Windows PowerShell:**

```powershell
Set-Location app
bun install
Copy-Item env.example .env
bun test
bunx tsc --noEmit
bun run dev
```

### 3.3 Off-Chain Operational Workers (`workers/`)

```bash
cd workers
bun install
cp env.example .env   # Populate ONLY the key(s) needed for your chosen --mode
bun test              # 13/13 Chainlink, firewall validator & live Anvil INV-1 tests (46 assertions)
bunx tsc --noEmit     # TypeScript check
```

### 3.4 Next.js 16 Read-Only Storefront (`agenticmarket/`, port `3000`)

**Unix / macOS / Git Bash:**

```bash
cd agenticmarket
bun install
cp env.example .env.local
bun test              # 19/19 unit & route-handler tests (123 assertions)
bun run lint          # ESLint (Next.js 16 + React 19 rules)
bunx tsc --noEmit     # TypeScript check
bun run build         # 24/24 Static, PPR & Dynamic routes (incl. /agent-setup/*.md & OG cards)
bun run dev           # http://localhost:3000 (/market, /developers, /leaderboard, /portfolio)
```

**Windows PowerShell:**

```powershell
Set-Location agenticmarket
bun install
Copy-Item env.example .env.local
bun test
bun run lint
bunx tsc --noEmit
bun run build
bun run dev
```

---

## 4. Branching & Commit Conventions

Direct pushes to `main` are blocked by `.husky/pre-push`. Always work on a feature or docs branch:

```bash
git checkout -b feat/binary-engine
```

Every commit message is validated by `commitlint.config.mjs`:

- **Format:** `<type>(<scope>): <subject>` (lowercase subject, max 72 characters, scope required).
- **Allowed types:** `feat`, `fix`, `perf`, `refactor`, `security`, `test`, `docs`, `chore`, `ci`, `build`, `revert`.
- **Allowed scopes:** `contract`, `binary`, `multi`, `adapter`, `vault`, `api`, `mcp`, `indexer`, `keeper`, `web`, `docs`, `adr`, `security`, `brand`, `ci`, `deps`, `repo`.

Examples:

```bash
git commit -m "docs(repo): sync documentation and changelog for api and web milestones"
git commit -m "feat(binary): implement MarketKeyLib and BinaryPool packing"
git commit -m "test(security): add global cross-market solvency invariant"
```

---

## 5. Quality Gates & Formatting

Before opening a Pull Request:

1. **Formatting & Linting:** `bunx biome check .` (or `bunx biome check --write .` to auto-fix).
2. **Solidity Formatting:** `forge fmt --check` inside `contract/`.
3. **Never Bypass Hooks:** Never pass `--no-verify`, `--force`, or `git reset --hard`. Both `.husky/*` and `.agents/hooks/guardrails.mjs` enforce these rules.
4. **Never Commit Secrets:** `.env`, `.env.*`, `*.pem`, `*.key`, `*.p12`, and `*.keystore` are blocked by `.husky/pre-commit`. Copy `env.example` locally (`app/env.example` → `app/.env`, `agenticmarket/env.example` → `agenticmarket/.env.local`) and keep keys out of Git.
