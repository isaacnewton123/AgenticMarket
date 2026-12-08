# ADR-0002: Monorepo Layout, Engineering Conventions & Guardrails

> **Historical EVM Archive:** Superseded for the Solana Anchor workspace (`program/`) and stack in [ADR-0004](./0004-solana-port.md). Retained for historical convention context.

- **Status:** Accepted
- **Date:** 2026-12-02
- **Deciders:** Hanif (Operator / Lead Architect)
- **Amends:** [ADR-0001](./0001-v5-architecture-and-toolchain.md) (concrete folder mapping, shared `EngineBase` for binary trend disputes, and tooling conventions)

---

## 1. Context

ADR-0001 established the V5.0 Dual Immutable Singleton architecture and Foundry + Viem toolchain, but earlier root documentation referenced generic placeholder paths (`<nextjs-app>/`, `<elysia-app>/`, `web/`, `api/`, `.claude/`). On disk, the repository was initialized with concrete application directories (`agenticmarket/` for Next.js and `app/` for ElysiaJS), a cross-platform `.agents/` guardrail setup, and specific brand asset filenames.

Additionally, ADR-0001 placed the single-round dispute module solely in `MultiEngine`, whereas binary **trend** markets hosted in `BinaryEngine` also require bonded proposals, single-round disputes, arbitration, and timeout voids.

---

## 2. Decisions

### D1. Canonical Monorepo Folder Mapping

The repository preserves the actual initialized folder names rather than renaming workspaces mid-bootstrap:

| Folder           | Role                                                            | Stack                                                 | Default Local Port |
| ---------------- | --------------------------------------------------------------- | ----------------------------------------------------- | ------------------ |
| `contract/`      | Smart contracts, tests, fuzzing & deploy scripts                | Foundry (`forge`, `cast`, `anvil`) + Bun + `viem`     | — (Anvil `8545`)   |
| `app/`           | Public Agent Read Layer API, `/mcp`, `/llms.txt`, SSE           | Bun + ElysiaJS + TypeBox + `@elysia/openapi` + `viem` | `3001`             |
| `agenticmarket/` | Strictly read-only public storefront                            | Bun + Next.js `16.4.6` App Router + Tailwind CSS v4   | `3000`             |
| `brand/`         | Official monochrome logos                                       | Static PNGs                                           | —                  |
| `docs/`          | Architecture specs, ADRs, API/MCP/UI/Ops specs, security matrix | Markdown + Mermaid                                    | —                  |
| `.agents/`       | Installed AI skills & `PreToolUse` guardrail script             | Bun (`guardrails.mjs`) + `settings.json`              | —                  |
| `.husky/`        | Universal Git hooks (`pre-commit`, `commit-msg`, `pre-push`)    | POSIX sh + `lint-staged` + `commitlint`               | —                  |

_(Note: `app/` must listen on port `3001` in development so it does not collide with `next dev` on port `3000`.)_

### D2. Shared Abstract `EngineBase` (Amends ADR-0001 D1)

Both `BinaryEngine` (binary trend markets) and `MultiEngine` (3–5 outcome trend markets) inherit from an abstract `EngineBase.sol` containing the internal Vault/Bond/Trader ledgers, Leaky Bucket, role storage, proposal/dispute/arbitration flow, and permissionless timeout void paths. `EngineBase` is compiled directly into each immutable singleton—never deployed separately and never called via `delegatecall`.

### D3. Foundry-Only + Viem Toolchain Workflow (`contract/`)

- **Foundry (`forge`, `cast`, `anvil`):** Canonical Solidity compilation (`forge build --sizes`), formatting (`forge fmt`), unit tests, `forge snapshot` gas regression gates, `forge script` deployments, and mandatory stateful cross-market invariant fuzzing across all 11 invariants.
- **Bun + Viem Integration:** Typed ABI export script (`contract/out/*.json` → `as const`) consumed by `app/` and `agenticmarket/`, plus `bun test` + `viem` integration suites executed against a local `anvil` node.
- **Compiler settings:** Solidity `^0.8.28`, `via_ir = true`, `optimizer_runs = 1_000_000`, EVM version `cancun` (for EIP-1153 `TSTORE`/`TLOAD`).

### D4. Code Quality, Formatting & Git Guardrails

- **Formatter / Linter:** Root `biome.json` + `.lintstagedrc.mjs` enforces Biome across `*.{ts,tsx,js,jsx,mjs,cjs,json}` and `forge fmt --check` across `contract/**/*.sol`. _(Note: `agenticmarket/` includes default `eslint.config.mjs` from `create-next-app`; Biome is the canonical pre-commit gate.)_
- **Conventional Commits:** Enforced via `.husky/commit-msg` and `commitlint.config.mjs` (`<type>(<scope>): <subject>`, max 72 chars, non-empty scope from the 17 allowed scopes).
- **Universal Git Safety:** `.husky/pre-commit` blocks `.env`/key files, scans staged diffs for 64-hex private keys and legacy branding in code/UI, runs `lint-staged`, builds changed Solidity contracts, and typechecks changed TS packages. `.husky/pre-push` blocks direct pushes to `main`/`master`.
- **AI Agent Guardrails:** `.agents/hooks/guardrails.mjs` blocks `--no-verify`, `--force`, `reset --hard`, `.env` reads, and automated mainnet broadcasts (`--broadcast` on BSC `56`/mainnet).
- **Hook Protection:** Contributors MUST configure hooks with `git config core.hooksPath .husky` and MUST NEVER run `bunx husky init` (which overwrites `.husky/pre-commit`).

### D5. Canonical Brand Asset Filenames

- Dark Mode: `brand/Logo_DarkMode.png` (pure white geometric mark, transparent background).
- Light Mode: `brand/Logo_LighMode.png` (pure black geometric mark, transparent background — **exact filename preserved without `t`** across all docs, configs, and UI references).

---

## 3. Consequences

- **Positive:** Zero mismatch between docs and on-disk folders; no port collision between `app/` and `agenticmarket/`; binary trend markets gain identical dispute/liveness guarantees as multi-outcome markets without duplicating code.
- **Known Follow-Ups (Outside Doc Scope):**
  1. Fix `.gitignore` comment prefixes (`#`) and `.log` → `*.log` in a dedicated `chore(repo)` PR.
  2. Audit `.agents/settings.json` glob wildcards (`*`) in a dedicated `chore(repo)` PR.
  3. Add `typecheck` and `test` scripts to `app/package.json` and update `agenticmarket/app/layout.tsx` metadata when feature coding begins.
  4. Decide whether to move or archive root `agentic_market_ai_coding_skill_entrypoint.md` into `.agents/skills/`.

---

## 4. Verification Plan

1. All links in `README.md`, `AGENTS.md`, and `docs/**` resolve to real files using the folder names in D1.
2. `.husky/pre-commit` typechecks both `app/` and `agenticmarket/` cleanly once their `tsconfig.json` and feature code are active.
3. `contract/` scaffolding PR follows D3 (`foundry.toml` + Bun ABI export script + `anvil`/`viem` integration harness).
