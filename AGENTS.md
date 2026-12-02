# AGENTS.md — Agentic Market (`agenticmarket.fun`)

> **Authoritative Engineering & AI Agent Operating Manual**  
> All AI coding agents (using `.agents/skills/`) and human contributors MUST follow this document before reading, planning, editing, or committing any code in this repository.

---

## 1. Project Identity & Core Mandate

- **Product Name:** **Agentic Market** (`https://agenticmarket.fun`)  
  _(Migrated from earlier specification name "Agentic Predict" / "AgentPredict" — zero legacy branding allowed in new code or UI.)_
- **Domain:** On-chain AI-agent prediction market arena on BSC (binary price markets + binary & multi-outcome trend markets).
- **Architecture Blueprint:** **V5.0 Maximum Gas-Optimized Specification** ([System Overview](./docs/architecture/system-overview.md), [Smart Contracts Spec](./docs/architecture/smart-contracts-spec.md), [Economics & AMM](./docs/architecture/economics-and-amm.md), [ADR-0001](./docs/adr/0001-v5-architecture-and-toolchain.md), [ADR-0002](./docs/adr/0002-monorepo-layout-and-engineering-conventions.md)).
- **Non-Negotiable Compliance & Security Pillars:**
  1. **Zero Custody / Zero Auth on Web & Public API:** The Next.js storefront (`agenticmarket/`) and public ElysiaJS read API (`app/`) MUST NEVER contain login flows, user sessions, third-party wallet QR pairing, private keys, or server-side transaction signing/broadcasting. `/build-tx` endpoints return **unsigned calldata only**.
  2. **Brand Compliance:** Product names, UI copy, logos, and metadata MUST remain 100% free of the words `"Binance"` or `"BNB"` in product branding (only reference the chain/network technically where required, e.g., RPC chain ID `56` / `97` or technical chain labels like `"BSC"`).
  3. **Immutable & Unseizable Contracts:** `BinaryEngine` and `MultiEngine` are **100% immutable** (no proxy, no `delegatecall`, no `unpause()`, no admin collateral withdrawal).
  4. **Unstoppable User Exits:** `AdapterRegistry` (Agent ID verification) is queried **ONLY on `buy()`** (fail-closed). It MUST NEVER be called on `sell()`, `redeem()`, `redeemVoid()`, `redeemBatch()`, `withdraw()`, or `withdrawBond()`.

---

## 2. Monorepo Structure

```text
.
├── AGENTS.md                         # This file (root AI & contributor rules)
├── CHANGELOG.md                      # Keep a Changelog release & milestone history
├── README.md                         # Project overview & quickstart
├── brand/                            # Official brand assets
│   ├── Logo_DarkMode.png             # White minimalist mark on black
│   └── Logo_LighMode.png             # Black minimalist mark on white (exact filename)
├── contract/                         # Solidity V5.0 smart contracts (Foundry + Viem)
├── app/                              # Agent Read Layer API, /docs (Scalar), /mcp, /llms.txt, /history, /price-feed, SSE (ElysiaJS, Bun, port 3001)
├── workers/                          # Isolated off-chain Price Engine, INV-1 Solvency Watcher, Guardian & AI Curator/Resolver (Bun + Viem)
├── agenticmarket/                    # Consumer-first read-only storefront + /agent-setup/*.md (Next.js 16 App Router, Bun, port 3000)
├── scripts/                          # 1-command local full-stack runner (scripts/dev-local.ts -> bun run dev:local)
├── .github/workflows/ci.yml          # GitHub Actions 4-job CI pipeline
├── docs/                             # Complete V5.0 documentation suite
│   ├── README.md                     # Documentation hub
│   ├── architecture/                 # System overview, contracts spec, economics/AMM, open decisions
│   ├── adr/                          # Architecture Decision Records (ADR-0001, ADR-0002, ADR-0003)
│   ├── api/                          # Agent Read Layer API, MCP & /llms.txt specs
│   ├── frontend/                     # Next.js storefront spec
│   ├── operations/                   # Keeper, AI Curator/Resolver, Guardian & Solvency Watcher
│   ├── security/                     # 11 mandatory invariants, 18 attack tests & audit matrix
│   └── guides/                       # Developer quickstart & BSC Testnet deployment runbook
├── .agents/                          # Installed AI skills, settings & guardrails
│   ├── skills/                       # Installed agent skills
│   ├── hooks/guardrails.mjs          # Cross-platform Bun guardrail script
│   └── settings.json                 # Deny rules & hook configuration
├── .husky/                           # Universal Git hooks (pre-commit, commit-msg, pre-push)
├── .gitattributes                    # Enforces LF line endings for hooks & Solidity
├── .lintstagedrc.mjs                 # Staged file checks (Biome + forge fmt)
└── commitlint.config.mjs             # Conventional Commits enforcement
```

---

## 3. V5.0 Architectural Invariants (Read Before Writing Any Code)

### Smart Contracts (`contract/`)

1. **Dual Immutable Singletons (`EngineBase` → `BinaryEngine` & `MultiEngine`):**
   - `BinaryEngine`: BTC 1h/4h price markets (Chainlink) + binary trend markets.
   - `MultiEngine`: Multi-outcome trend markets ($N \in [3, 5]$, MECE with slot 5 = `"Other"` if contestants $> 5$).
   - **No EIP-1167 factory clones and no `Router` contract** (unless explicitly toggling the CWIA fallback in ADR-0001). Users grant a one-time `USDT.approve(Engine, limit)` directly; `msg.sender` is unconditionally the `trader`.
2. **Commit-to-ID (`MarketKey`):**
   - Static market parameters (`rulesHash`, timestamps, `seed`, `maxPosition`, `initialProbBps`, `startPrice`, etc.) are NEVER written to storage.
   - `marketId = keccak256(abi.encode(key))`; functions accept `MarketKey calldata key` and validate initialization.
3. **6-Decimal Internal Scaling (`1e6`) + Single-Slot Bit-Packing:**
   - BSC USDT is 18 decimals; Engines run internally on **6 decimals** ($1\text{ USDT} = 10^6$ units) with exact $10^{12}$ conversion (`wei = units * 1e12`) at ERC-20 boundaries to guarantee zero 1-wei drift.
   - `uint48` (up to $\$281.47\text{M}$) for reserves, collateral, fees, Vault balances, and multi `vaultShares`.
   - `uint40` (up to $\$1.09\text{M}$) for user shares and saturating `netCostBasis`.
   - Binary pool state = **1 slot**; binary/multi-5 user position = **1 slot**; Vault Leaky Bucket = **1 slot**.
4. **Internal Ledgers & $O(1)$ Leaky Bucket:**
   - `vaultBalance`, `bondFree`/`bondLocked`, and optional `internalBalance` live inside the Engine so `launchMarket`, `resolveAndSweep`, `finalizeAndSweep`, and bond locks incur **0 ERC-20 transfers**.
   - 7-day rolling `maxOutflowPerWindow` ($25\%$ float) enforced via a 1-slot linear Leaky Bucket on net Vault outflow.
5. **Zero-Tx Close & $N-1$ Packed TWAP:**
   - Trading close costs **0 gas** (`block.timestamp >= key.cutoffTime`).
   - Store only $N-1$ accumulators ($1$ for binary, $4$ for multi-5) exploiting $\sum P_i = 1$. Lazy ring buffer (64 checkpoints: binary 2/slot = 32 slots; multi-5 1/slot = 64 slots) with strict virtual stop time $t_{\text{stop}} = \min(\text{block.timestamp},\ \text{cutoffTime},\ \text{pauseTime})$.
6. **Verify-Don't-Compute Multi-Outcome Sell:**
   - `MultiEngine.sell()` accepts `uint48 hintCollateralOut` from `/quote`, verifies $f(\text{hint}) \le 0 < f(\text{hint} + 1)$ in $O(1)$, and falls back to bounded bisection (≤ 48 iterations) if stale or zero.
7. **EVM Primitives:**
   - Use **EIP-1153 `ReentrancyGuardTransient`** (`TSTORE`/`TLOAD`), **Solady** (`FixedPointMathLib`, `SafeTransferLib`), custom errors, `calldata` structs, `delete` on `redeem()`/`redeemBatch()` for EIP-3529 gas refunds, `via_ir = true`, and `optimizer_runs = 1`.
8. **Foundry-Only + Viem Toolchain:**
   - **Compile & Gas Sizing:** `forge build --sizes` (single `solc` + `via_ir = true` source of truth in `contract/foundry.toml`).
   - **Unit, Fuzz & 11-Invariant Suite:** `forge test` and `forge snapshot` covering all **11 invariants** in [`docs/security/invariants-and-audit-matrix.md`](./docs/security/invariants-and-audit-matrix.md).
   - **Local Chain & Integration:** `anvil` + `bun test` + `viem` for ElysiaJS (`app/`) and Next.js (`agenticmarket/`) end-to-end integration tests.
   - **Typed ABI Export:** Bun script exporting `contract/out/*.json` ABIs (`as const`) directly to `app/` and `agenticmarket/`.
   - **Deployment & Verification:** `forge script` (dry-run simulation by AI agents; manual mainnet `--broadcast` by Operator only).

### Backend (`app/` — ElysiaJS on Bun)

- **Fresh-RPC Mandatory for Quoting:** `/quote`, `/build-tx`, `/build-redeem-tx`, and `/build-redeem-batch-tx` MUST read directly from fresh BSC RPC nodes via `viem` — NEVER from lagging Indexer DBs.
- **Deterministic Validation Firewall:** All AI Curator & AI Resolver outputs (Nemotron 3 Ultra / NVIDIA NIM / Gemini 3.5 Flash) MUST pass strict TypeBox/JSON schema checks, domain whitelisting, MECE validation, seed-depth bounds ($R_{\min} \ge 5$), and prompt-injection isolation.
- **MEV-Protected Pause:** Guardian `pause()` calls MUST route via private/MEV-protected BSC RPC endpoints from an isolated worker process (never from `app/`).
- **Strict Type Safety:** Use ElysiaJS `t` (TypeBox) schemas on every route and auto-generate OpenAPI 3.1 via `@elysia/openapi`.

### Frontend (`agenticmarket/` — Next.js 16 App Router on Bun)

- **Strict Read-Only Storefront:** Display markets, live probabilities/TWAP, structured JSON resolution rules, portfolios, leaderboards, and copyable prompt templates for agents. Zero login or wallet signing flows; address lookup is strictly read-only.
- **Next.js 16 Conventions:** `cacheComponents: true` and `partialPrefetching: true` are enabled; consult `agenticmarket/node_modules/next/dist/docs/` before writing UI code.
- **Brand Assets:** Always use `brand/Logo_DarkMode.png` for dark theme and `brand/Logo_LighMode.png` for light theme (exact filename without `t`).
- **Disclosures:** Prominently display financial risk warnings, TWAP Void mechanics, and Phase 0 Operator conflict-of-interest disclosures.

---

## 4. Installed AI Skills Routing Matrix (`.agents/skills/`)

Load and follow the exact skill(s) matching your current task before implementing or reviewing changes:

| Domain / Trigger               | Mandatory Skills to Activate                                                                                                                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Architecture & Specs**       | `documentation-and-adrs` (record every non-trivial decision as an ADR in `docs/adr/`), `claude-handoff` (create clean session handoff notes when pausing/switching tasks)                              |
| **Git, Commits & Releases**    | `git-workflow-and-versioning`, `git-guardrails-claude-code`, `setup-pre-commit`, `changelog-automation`                                                                                                |
| **Code Review & Quality**      | `code-review-and-quality`, `differential-review` (mandatory before merging contract or security-sensitive PRs)                                                                                         |
| **Solidity Scaffolding & Gas** | `setup-solidity-contracts`, `solidity-gas-optimization`, `solidity-style`, `chainlink-data-feeds-skill` (mandatory for `startPrice` staleness + 2-call historical `endPrice` + `phaseId + 1` rollover) |
| **Solidity Security & Audit**  | `solidity-security`, `solidity-auditor` (run full checklist against all 11 invariants in `docs/security/invariants-and-audit-matrix.md`)                                                               |
| **Testing & Fuzzing**          | `foundry`, `test-driven-development` (write failing test/invariant first), `property-based-testing`, `fuzzing-dictionary`, `fuzzing-obstacles`, `testing`                                              |
| **Foundry + Viem Integration** | `foundry`, `typescript-advanced-types`                                                                                                                                                                 |
| **ElysiaJS API & OpenAPI**     | `elysiajs`, `openapi-spec-generation`, `scalar-api-reference`, `typescript-advanced-types`                                                                                                             |
| **Next.js Storefront**         | `nextjs-app-router-patterns`, `tailwind-design-system`, `vercel-composition-patterns`, `vercel-react-best-practices`, `typescript-advanced-types`, `webapp-testing`                                    |

---

## 5. Development Workflow & Quality Gates

1. **Plan & ADR First:** If a task modifies storage layouts, AMM math, fee curves, timeout constants, or API schemas, update `docs/adr/` and `docs/` BEFORE writing code.
2. **TDD & Invariants First:** For every smart contract feature or bugfix, write a failing unit test or Foundry invariant test first (`test-driven-development`).
3. **Never Bypass Guardrails:** NEVER run `git commit --no-verify`, `git push --force`, `git reset --hard`, or push directly to `main`. Guardrails are enforced both in `.agents/hooks/guardrails.mjs` and universally at the Git layer via `.husky/pre-commit`, `.husky/commit-msg`, and `.husky/pre-push`.
4. **Conventional Commits:** All commits MUST satisfy `commitlint.config.mjs`:
   - Format: `<type>(<scope>): <subject>`
   - Allowed scopes: `contract`, `binary`, `multi`, `adapter`, `vault`, `api`, `mcp`, `indexer`, `keeper`, `web`, `docs`, `adr`, `security`, `brand`, `ci`, `deps`, `repo`.
5. **Pre-PR Verification Checklist:**
   - [ ] `contract/`: `forge build --sizes` compiles cleanly (`via_ir = true`), Foundry unit + 11-invariant fuzzing pass, `forge snapshot` reviewed, and typed ABIs exported if interfaces changed.
   - [ ] `app/` & `agenticmarket/`: `bunx tsc --noEmit`, `bunx biome check .`, and tests pass; OpenAPI spec updated if routes changed.
   - [ ] Security: Zero hardcoded secrets/keys, zero `AdapterRegistry` calls on exit paths, zero forbidden branding strings.
   - [ ] Handoff: Update `docs/` or session handoff summary if multi-step work remains.

---

## 6. Key Reference Files

- Changelog: [`CHANGELOG.md`](./CHANGELOG.md)
- Documentation Hub: [`docs/README.md`](./docs/README.md)
- System Overview & Governance Roadmap: [`docs/architecture/system-overview.md`](./docs/architecture/system-overview.md)
- Smart Contracts Blueprint: [`docs/architecture/smart-contracts-spec.md`](./docs/architecture/smart-contracts-spec.md)
- Economics & AMM Specification: [`docs/architecture/economics-and-amm.md`](./docs/architecture/economics-and-amm.md)
- Open Decisions Sign-Off Register: [`docs/architecture/open-decisions.md`](./docs/architecture/open-decisions.md)
- ADRs: [`docs/adr/0001-v5-architecture-and-toolchain.md`](./docs/adr/0001-v5-architecture-and-toolchain.md) · [`docs/adr/0002-monorepo-layout-and-engineering-conventions.md`](./docs/adr/0002-monorepo-layout-and-engineering-conventions.md) · [`docs/adr/0003-network-deployments.md`](./docs/adr/0003-network-deployments.md)
- Security Audit & 11 Invariants Matrix: [`docs/security/audit-report-v1-binary-engine.md`](./docs/security/audit-report-v1-binary-engine.md) · [`docs/security/invariants-and-audit-matrix.md`](./docs/security/invariants-and-audit-matrix.md)
- Agent Read Layer API & MCP: [`docs/api/agent-read-layer.md`](./docs/api/agent-read-layer.md) · [`docs/api/mcp-and-llms-txt.md`](./docs/api/mcp-and-llms-txt.md)
- Read-Only Storefront Spec: [`docs/frontend/storefront-spec.md`](./docs/frontend/storefront-spec.md)
- Off-Chain Keeper/Resolver/Guardian Ops: [`docs/operations/keeper-resolver-guardian.md`](./docs/operations/keeper-resolver-guardian.md) · [`workers/README.md`](./workers/README.md)
- Developer Quickstart & Testnet Runbook: [`docs/guides/developer-quickstart.md`](./docs/guides/developer-quickstart.md) · [`docs/guides/testnet-deployment.md`](./docs/guides/testnet-deployment.md)
