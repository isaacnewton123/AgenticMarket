# Developer Quickstart Guide

> **Audience:** Human contributors and AI coding agents setting up the **Agentic Market** monorepo locally on Windows (PowerShell) or Unix/macOS.
> **Companion docs:** [ADR-0002](../adr/0002-monorepo-layout-and-engineering-conventions.md), [AGENTS.md](../../AGENTS.md).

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

## 3. Running Workspaces

### 3.1 ElysiaJS Agent Read Layer (`app/`, port `3001`)

```bash
cd app
bun install
bun run dev        # starts watcher (configure PORT=3001 in app/.env)
bun test           # run Elysia route & unit tests
bunx tsc --noEmit  # typecheck
```

### 3.2 Next.js Read-Only Storefront (`agenticmarket/`, port `3000`)

```bash
cd agenticmarket
bun install
bun run dev        # http://localhost:3000
bun run build      # production build check
bunx tsc --noEmit  # typecheck
```

### 3.3 Smart Contracts (`contract/`, once scaffolded)

```bash
cd contract

# Compile & check contract bytecode sizes (via_ir = true)
forge build --sizes

# Run Foundry unit tests, 11-invariant fuzzing & gas snapshots
forge test -vvv
forge test --match-path "test/invariants/*" --fuzz-runs 1000
forge snapshot --check

# Export typed ABIs (as const) from contract/out/*.json for app/ & agenticmarket/
bun run export-abis

# Run local Anvil node & Viem integration tests
anvil --chain-id 31337
bun test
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
git commit -m "docs(docs): add complete v5 technical documentation suite"
git commit -m "feat(binary): implement MarketKeyLib and BinaryPool packing"
git commit -m "test(security): add global cross-market solvency invariant"
```

---

## 5. Quality Gates & Formatting

Before opening a Pull Request:

1. **Formatting & Linting:** `bunx biome check .` (or `bunx biome check --write .` to auto-fix).
2. **Solidity Formatting:** `forge fmt --check` inside `contract/`.
3. **Never Bypass Hooks:** Never pass `--no-verify`, `--force`, or `git reset --hard`. Both `.husky/*` and `.agents/hooks/guardrails.mjs` enforce these rules.
4. **Never Commit Secrets:** `.env`, `.env.*`, `*.pem`, `*.key`, `*.p12`, and `*.keystore` are blocked by pre-commit. Copy `.env.example` locally and keep keys out of Git.
