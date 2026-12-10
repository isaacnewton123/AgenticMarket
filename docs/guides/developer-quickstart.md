# Agentic Market — Developer Quickstart (Solana Devnet)

> **Companion Runbooks:** [`docs/DEVNET.md`](../DEVNET.md) · [`README.md`](../../README.md) · [`docs/operations/keeper-resolver-guardian.md`](../operations/keeper-resolver-guardian.md)

---

## 1. Prerequisites

| Tool | Version | Notes |
| --- | --- | --- |
| **Bun** | `>= 1.2` | Root tooling, `app/`, `workers/`, `agenticmarket/`, `docs-site/`, `scripts/` |
| **Rust / Agave / Anchor** | Rust `1.89.0`, Anchor `1.2.2`, Platform-Tools `v1.57` | Required only when building or testing `program/` (`NO_DNA=1 anchor build`) |
| **Git** | `>= 2.40` | Repository hooks configured cleanly via `git config core.hooksPath .husky` |

> **Never run `bunx husky init`**: It overwrites `.husky/pre-commit`. Use `git config core.hooksPath .husky`.

---

## 2. One-Command Local Devnet Stack & Smoke Check

```bash
# Install root workspace tools and configure git hooks
bun install
git config core.hooksPath .husky

# Start app/ (:3001) and agenticmarket/ (:3000) against Solana Devnet
bun run dev:local

# Or run the automated non-mutating Devnet health + API/MCP + worker smoke test
bun scripts/dev-local.ts --smoke-test
```

Use `--localnet` (`bun run dev:local -- --localnet`) if running against a local `solana-test-validator` (`http://127.0.0.1:8899`).

---

## 3. Workspace Verification Commands

```bash
# Anchor program (`program/`) — Windows PowerShell: set $env:NO_DNA = "1"
cd program
cargo fmt --check
cargo clippy --all-targets -- -D warnings
NO_DNA=1 anchor build
cargo test
cd ..
bun scripts/export-idl.ts

# Public Read Layer API (`app/`)
cd app && bun install && cp env.example .env && bunx tsc --noEmit && bun test

# Off-Chain Workers (`workers/`)
cd ../workers && bun install && cp env.example .env && bunx tsc --noEmit && bun test

# Read-Only Storefront (`agenticmarket/`)
cd ../agenticmarket && bun install && cp env.example .env.local && bunx tsc --noEmit && bun test && bun run lint && bun run build

# Documentation Portal (`docs-site/`)
cd ../docs-site && bun install && bunx fumadocs-mdx && bunx tsc --noEmit && bun run build
```

---

## 4. Operator Control CLIs (`scripts/`)

```bash
bun scripts/curator-queue.ts list                     # Inspect P3 curator draft queue (SQLite)
bun scripts/curator-queue.ts approve <id> --reason "Verified sources"
bun scripts/curator-queue.ts reject <id> --reason "..."   # or veto
bun scripts/curator-queue.ts launch <id> --dry-run
bun scripts/fund-vault.ts --amount 1000000000        # Fund Protocol Vault (add --execute)
bun scripts/pause.ts                                 # Global pause via Config.guardian or authority
bun scripts/unpause.ts                               # Global unpause (Config.authority only)
bun scripts/rotate-roles.ts --generate --out-dir ./operator-keys
```

---

## 4. Conventional Commits

Commits must follow `commitlint.config.mjs` (`<type>(<scope>): <subject>`):
Allowed scopes include `program`, `contract` (historical), `binary`, `multi`, `adapter` (historical), `vault`, `api`, `mcp`, `indexer`, `keeper`, `web`, `docs`, `adr`, `security`, `brand`, `ci`, `deps`, `repo`.
