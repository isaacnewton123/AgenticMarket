# ADR-001: V5.0 Dual Immutable Singleton Architecture, Foundry + Viem Toolchain & Brand Unification

> **Historical EVM Archive:** Superseded on `solana/full-port` (and post-port `main`) by [ADR-0004](./0004-solana-port.md). Legacy Solidity contracts under `contract/` have been removed after Phase 3 verification; this record is retained solely for historical context behind V5.0 economics.

- **Status:** Accepted (Amended by [ADR-0002](./0002-monorepo-layout-and-engineering-conventions.md))
- **Date:** 2026-12-02
- **Deciders:** Hanif (Operator / Lead Architect)
- **Supersedes:** V4.1 EIP-1167 Factory Clone + Router Design

---

## 1. Context

In V4.1, each prediction market was deployed as a 45-byte EIP-1167 minimal proxy clone via a `Factory`, routed through `AgenticPredictRouter`, and accounted in raw 18-decimal `uint256` slots. While secure, this architecture incurred:

- ~380k–800k gas per market creation (`CREATE` + multiple `SSTORE` calls + ERC-20 seed transfer).
- ~150k–320k gas per trade (Router hop + `factory.isMarket` `STATICCALL` + multi-slot state updates + full on-chain multi-outcome polynomial solver).
- ~240k–300k gas across two transactions for `resolve()` and `sweep()`.

Additionally, two practical engineering alignments were required before coding:

1. **Toolchain Synergy:** The repository requires a single deterministic `solc`/`via_ir` compilation pipeline, high-throughput **stateful cross-market invariant fuzzing**, fast local EVM integration (`anvil` + `viem`) for ElysiaJS & Next.js, and minimal deployment overhead for 3–4 immutable singleton contracts.
2. **Domain & Branding:** `agenticpredict.xyz` and `agenticmarket.xyz` were already registered; the project selected **`agenticmarket.fun`** (**Agentic Market**) to stay lean, memorable, and 100% free of prohibited words (`"Binance"`, `"BNB"`).

---

## 2. Decisions

### D1. Dual Immutable Singletons (`BinaryEngine` & `MultiEngine`)

We replace the Factory-Clone + Router topology with **two 100% immutable Singleton contracts**:

- **`BinaryEngine`**: Houses all binary price markets (BTC 1h/4h Chainlink) and binary trend markets.
- **`MultiEngine`**: Houses all multi-outcome trend markets ($N \in [3, 5]$) and the single-round dispute module.

**Why two Singletons instead of one?** It physically separates high-frequency, minimal-complexity binary/Chainlink markets from multi-outcome polynomial solvers, reducing audit surface and blast radius while capturing maximum Singleton gas savings (**-75% to -85%**).

_(Documented Fallback: If pre-mainnet risk policy requires physical contract-address isolation prior to an external audit, the team may deploy the CWIA Clone variant achieving ~58% gas savings.)_

### D2. Commit-to-ID (`MarketKey`), 6-Decimal Internal Scaling & Internal Ledgers

- **Commit-to-ID:** Static market rules (`rulesHash`, `cutoffTime`, `estimatedEndTime`, `seed`, `maxPosition`, `startPrice`, etc.) are hashed into `marketId = keccak256(abi.encode(key))` and passed via `calldata` (0 `SSTORE` on launch; cryptographically tamper-proof).
- **6-Decimal Scaling (`1e6`):** Internal accounting uses 6 decimals with exact $10^{12}$ conversion at ERC-20 boundaries (`wei = units * 1e12`), enabling 1-slot bit-packing (`uint48` reserves/collateral/vault, `uint40` user shares/`netCostBasis`) and eliminating $N=5$ product overflows.
- **Internal Vault & Bond Ledgers:** Vault float (`vaultBalance`) and Resolver bonds (`bondBalance`) circulate inside each Engine with 0 ERC-20 transfers per market lifecycle, protected by a **1-slot $O(1)$ Leaky Bucket** rolling 7-day outflow cap.
- **Hint-Verified Multi-Outcome Sell & $N-1$ Packed TWAP:** `MultiEngine.sell()` verifies off-chain `hintCollateralOut` in $O(1)$ with deterministic bisection fallback. TWAP stores only $N-1$ accumulators in a lazy 64-checkpoint packed ring buffer with virtual stop time $t_{\text{stop}}$.

### D3. Foundry-Only Smart Contract Toolchain + Viem ABI Export

Inside `contract/`, we standardize exclusively on **Foundry (`forge`, `cast`, `anvil`) + Bun + Viem** (eliminating Hardhat to maintain a single `via_ir`/`solc` source of truth, faster `anvil` + `viem` integration, minimal `forge script` deployment for 3–4 singletons, and zero AI agent toolchain confusion):

- **Foundry (`forge`, `cast`, `anvil`):** Canonical compilation (`forge build --sizes`), formatting (`forge fmt`), unit testing, `forge snapshot` gas regression tracking, deployment/verification (`forge script`), and **mandatory stateful cross-market invariant fuzzing** across all 11 invariants.
- **Bun + Viem Integration:** A lightweight Bun script exports `contract/out/*.json` ABIs (`as const`) directly to `app/` (ElysiaJS) and `agenticmarket/` (Next.js), and `bun test` + `viem` runs TypeScript integration tests against a local `anvil` node.

### D4. Brand Unification

The canonical project brand across code, documentation, API metadata, `/llms.txt`, and UI is **Agentic Market (`agenticmarket.fun`)**. All legacy references to `"AgentPredict"` or `"Agentic Predict"` are deprecated during implementation.

---

## 3. Consequences & Security Trade-Offs

- **Positive:**
  - All-in binary market Keeper gas drops from ~Rp360–Rp420 to **~Rp50–Rp70** (~Rp85k–Rp115k/month baseline).
  - User trading gas drops by **64%–68%** with zero Router `trader` spoofing vector (`msg.sender` is always the trader).
  - Single-slot packing + `delete` on `redeemBatch()` harvests EIP-3529 gas refunds.
- **Trade-Off & Mandatory Mitigation:**
  - Markets inside each Engine share an ERC-20 USDT contract balance. To preserve security parity with physically isolated contracts, **Invariant #1 (Global Cross-Market Solvency)** and strict per-`marketId` collateral accounting bounds are mandatory release gates in `docs/security/invariants-and-audit-matrix.md`.

---

## 4. Verification Plan

1. Implement `BinaryEngine` first (optional binary-first V1 launch) with full `forge` unit + invariant fuzzing coverage.
2. Enforce `via_ir = true`, `optimizer_runs = 1_000_000`, Slither/Aderyn static analysis, and `differential-review` before testnet deployment.
3. Verify gas benchmarks via `forge snapshot` against V5.0 §12 targets.
