---

name: agentic-market-v5
description: Master engineering skill and architectural guardrails for Agentic Market (agenticmarket.fun) — a maximum-gas-optimized, AI-agent-native prediction market on BNB Smart Chain built on V5.0 Dual Immutable Singletons, Commit-to-ID MarketKey, 6-decimal bit-packed accounting, N-1 on-chain TWAP Void, and zero-login Agent Read Layer/MCP. Use this skill whenever designing, writing, auditing, refactoring, or testing smart contracts, Foundry fuzzing suites, Keeper/AI pipelines, REST/MCP APIs, or storefront UI components for this repository.
---

# Agentic Market — AI Coding Skill (V5.0)

## 1. Project Identity & Quick Context

- **Brand Name**: **Agentic Market** (supersedes all legacy names `Agentic Predict` / `AgentPredict`).
- **Domain**: `agenticmarket.fun`
- **Network**: BNB Smart Chain (BSC), collateralized in **USDT BEP-20** (18 decimals externally, scaled to 6 decimals internally).
- **Brand Assets (Root `/brand/`)**:
  - Dark Mode: `brand/Logo_DarkMode.png` (pure white geometric mark, transparent BG).
  - Light Mode: `brand/Logo_LighMode.png` (pure black geometric mark, transparent BG — _preserve exact filename spelling without `t`_).

---

## 2. Skill Directory & Reference Routing

Load **only** the reference file(s) relevant to the current task to stay focused and preserve context:

| Task Domain                                                                                                            | Read This Reference First                      |
| ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Smart contract architecture, storage packing, `MarketKey`, internal Vault/Bond ledgers, EVM/Solady/EIP-1153 standards  | `references/01-contracts-architecture.md`      |
| FPMM math, seeding depth, `hintCollateralOut` solver, $N-1$ TWAP Void, fees, Chainlink resolution, disputes & timeouts | `references/02-amm-twap-settlement.md`         |
| Foundry tests, 11 Mandatory Invariants, Global Cross-Market Solvency fuzzing, attack simulations & gas targets         | `references/03-security-invariants-testing.md` |
| REST API (`/api/v1`), `/mcp`, `/llms.txt`, fresh-RPC quoting, AI Curator/Resolver pipeline & Keeper operations         | `references/04-backend-api-ai-keeper.md`       |
| Frontend storefront UI, logo switching, monochrome design system, compliance, disclosures & naming rules               | `references/05-brand-frontend-compliance.md`   |

---

## 3. Five Non-Negotiable Guardrails (Apply Everywhere)

1. **Zero-Login, Strictly Read-Only Web Layer**: Never add user login, registration, server-side user sessions, third-party Agentic Wallet QR pairing, manual trade forms, or server-side transaction signing/broadcasting. All `/build-*` endpoints return **unsigned calldata only**.
2. **Unstoppable, Adapter-Free Exit Paths**: Query `AdapterRegistry.isVerified(msg.sender)` **exclusively** inside `buy()` (fail-closed). Never call `AdapterRegistry` on `sell()`, `redeem()`, `redeemVoid()`, `redeemBatch()`, optional `withdraw()`, or bond claims.
3. **100% Immutable Engines & Untouchable User Collateral**: `BinaryEngine` and `MultiEngine` must have **zero proxy, zero upgradeability, zero `delegatecall`, zero `unpause()`, and zero admin collateral withdrawal**. `sweep()` only transfers net fees and Vault/pool share proceeds into `vaultBalance`.
4. **Non-Transferable Position Shares**: Shares live exclusively in internal packed Engine mappings (`positions[marketId][trader]`) with no transfer or approval methods.
5. **Absolute Liveness & Hard Branding Compliance**: Every non-terminal market state must have a permissionless timeout path to `Final` or `Void`. Never use `"Binance"` or `"BNB"` in brand names, logos, or marketing copy.

---

## 4. Pre-Completion Verification Checklist

Before marking any coding task complete, verify:

- [ ] **Brand & Assets**: Zero occurrences of `"Binance"`, `"BNB"` (as brand), `"AgentPredict"`, or `"Agentic Predict"` in user-facing output; logo paths match `brand/Logo_DarkMode.png` and `brand/Logo_LighMode.png`.
- [ ] **Gas & Packing**: Hot-path structs fit single-slot budgets (`1e6` internal / `1e12` boundary scaling); no static rules written to storage (`MarketKey` hash pattern preserved).
- [ ] **Exit Safety**: No exit function touches `AdapterRegistry` or admin gates; `redeem*` calls `delete` on claimed position slots.
- [ ] **Gas Regression Gate**: `forge test --gas-report` meets V5.0 targets (binary launch $\le 75\text{k}$, binary trade $\le 70\text{k}$, atomic resolve+sweep $\le 55\text{k}$).
- [ ] **Invariant Suite**: All **11 Mandatory Invariants** pass under stateful Foundry fuzzing, including **Invariant #1 (Global Cross-Market Solvency)**.
