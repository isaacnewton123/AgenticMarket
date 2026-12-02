# Changelog

All notable changes to **Agentic Market** (`agenticmarket.fun`) will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html) and [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).

## [Unreleased]

### Verified (Independent Contract Review — 2026-12-02)

- Independent review of `contract/` completed: all 58 tests pass (default profile).
- `BinaryEngine` runtime size independently verified: `24,072 B` (`504 B` below EIP-170); `AdapterRegistry` `2,380 B`.
- Invariant suite passed the `deep` profile: `1,024` runs × `128` depth = `131,072` interleaved calls — the `>= 100,000`-sequence release gate in `docs/security` is now empirically met for this code version.
- OD-7 amended: bond formula documented as implemented (`1%`).

### Planned

- `app/`: ElysiaJS Agent Read Layer API, fresh-RPC `/quote` & unsigned `/build-tx` endpoints, `/mcp`, `/llms.txt`, and SSE streams.
- `agenticmarket/`: Read-only Next.js 16 App Router storefront (live probabilities/TWAP, resolution rules, address lookup, agent prompt templates).
- `contract/`: `MultiEngine` V1.1 multi-outcome trend markets ($N \in [3, 5]$) with Verify-Don't-Compute sell hint solver.

## [0.1.0-contracts] - 2026-12-02

Smart Contracts V5.0 — Binary-First & Audit-Verified milestone (`contract/`, `docs/`, typed Viem ABI exports).

### Added

- **Foundry-Only + Solady Workspace (`contract/`):** Configured `solc 0.8.28`, `evm_version = "cancun"`, `via_ir = true`, `optimizer_runs = 1`, Solady `v0.1.27`, and `forge-std`.
- **`AdapterRegistry` (`2,380 B` runtime):** 48-hour timelocked, fail-closed, return-bomb-safe Agent ID verification registry queried strictly on `buy()` only (never on `sell()`, `redeem()`, `redeemVoid()`, `redeemBatch()`, `withdraw()`, or `withdrawBond()`).
- **`EngineBase` & `BinaryEngine` V5.0 Immutable Singleton (`24,072 B` runtime, `504 B` below EIP-170 `24,576 B` limit):**
  - Commit-to-ID `MarketKey` (`keccak256(abi.encode(key))`) with zero static market metadata written to storage.
  - 6-decimal internal accounting (`1 USDT = 1e6` units) with exact `1e12` BSC USDT boundary scaling (zero 1-wei drift).
  - Single-slot bit-packed storage for `BinaryPool`, `BinaryTwap`, `BinaryPosition`, `VaultState`, `BondAccount`, `Resolution`, and `Dispute`.
  - $O(1)$ rolling 7-day Leaky Bucket Vault outflow circuit breaker (`maxOutflowPerWindow` = 25% float).
  - EIP-1153 transient storage reentrancy guard (`TSTORE` / `TLOAD`).
  - $N-1$ packed 64-checkpoint lazy TWAP ring buffer with virtual trading close and stop time $t_{\text{stop}} = \min(\text{block.timestamp},\ \text{cutoffTime},\ \text{pauseTime})$.
  - Chainlink 2-call historical `endPrice` bracketing with `phaseId + 1` rollover and `startPrice` staleness checks.
  - Rapid `VOID` from `Paused` (6h window), single-round disputes, permissionless liveness timeouts (Guardian 48h, Arbiter 72h, Fallback Proposer 6h), atomic `resolvePriceMarketAndSweep` / `finalizeAndSweep`, and `redeemBatch` with EIP-3529 `delete` gas refunds.
- **Core Libraries (`contract/src/libraries/`):** `MarketKeyLib`, `BinaryFpmmLib`, `FeeMathLib`, `LeakyBucketLib`, and `BinaryTwapLib`.
- **Typed ABI Export Pipeline:** `contract/scripts/export-abis.ts` exporting `as const` `AdapterRegistryAbi` and `BinaryEngineAbi` directly to `app/src/abi/` and `agenticmarket/lib/abi/`.
- **Deployment & Local E2E Tooling:** `contract/script/DeployTestnet.s.sol` (with explicit `block.chainid == 56` mainnet broadcast guard) and repeatable Anvil + Bun + Viem E2E verification script `contract/scripts/verify-anvil-e2e.ts`.
- **Documentation & Audit Suite (`docs/`):** Complete V5.0 architecture, economics/AMM, API/MCP, storefront, operations, 11-invariant security matrix, ADRs (`ADR-0001`, `ADR-0002`), and formal audit report (`docs/security/audit-report-v1-binary-engine.md`).

### Security

Remediated all 5 actionable findings (3 Medium, 2 Low; 0 Critical, 0 High) from the `BinaryEngine` V5.0 adversarial audit (`docs/security/audit-report-v1-binary-engine.md`):

- **M-01:** Restricted optimistic proposals on `Paused` price markets strictly to `VOID_OUTCOME`, preventing Chainlink oracle bypass.
- **M-02:** Enforced `block.timestamp >= key.cutoffTime` for all non-`VOID_OUTCOME` proposals on `Paused` trend markets.
- **M-03:** Blocked proposers from self-disputing their own proposals (`msg.sender == res.proposer` reverts with `AlreadyProposed`), preventing honest disputer lockout.
- **L-01:** Decayed and clamped `bucketLevel` inside `EngineBase.setVaultLimits()` so `bucketLevel <= maxOutflowPerWindow` holds immediately when tightening outflow caps.
- **L-02:** Widened `EngineErrors.MaxPositionExceeded(uint256 newBasis, uint40 cap)` to prevent revert-payload truncation and re-synced typed Viem ABIs.
- **I-01 (Acknowledged):** Documented `Swept` emitting `proposerReward = 0` on the fallback proposer path (reward is credited directly to `bondFree[res.proposer]` prior to `_sweepCore` to preserve EIP-170 runtime headroom).

### Changed

- Standardized the smart contract toolchain on **Foundry-only + Viem** (removed Hardhat completely; see `docs/adr/0001-v5-architecture-and-toolchain.md`).
- Locked Open Decisions `OD-1` through `OD-12` in `docs/architecture/open-decisions.md` (Binary-First V1, Chainlink Data Feeds for 1h/4h BTC, `100 -> 300 bps` dynamic fee ramp with `ceilDiv` + `250 -> 100 bps` opening fee, `endPrice >= startPrice` tie rule for UP, and Vault/Bond internal ledgers only in V1).

### Verified

- **Unit, Fuzz, Attack & Regression Suite:** `57 / 57` tests passing (`0` failed, `0` skipped), including all `16` mandatory attack simulations (`BinaryEngineAttacksTest`) and `10` differential/audit regression tests (`BinaryEngineAuditRegressionsTest`).
- **Stateful 11-Invariant Deep Fuzzing:** `1,600` runs / `204,800` stateful cross-market calls (`7,389` expected reverts, `0` discards) passing all 11 mandatory invariants (`INV-1`–`INV-11`) across 24 concurrent markets, mid-fuzz `AdapterRegistry` outages, and unsolicited 1-wei USDT donations.
- **Real Anvil + Viem E2E Verification:** `bun contract/scripts/verify-anvil-e2e.ts` passing 100% against `anvil --hardfork cancun` via real `DeployTestnet.s.sol` broadcast, confirming Viem `decodeEventLog` compatibility on assembly `log3` `MarketCreated`, `Trade`, `MarketFinalized`, `Swept`, and `Redeemed` plus exact `1e12` USDT balance deltas.
- **Gas Benchmarks & Code Quality:** Updated `contract/.gas-snapshot`; `forge fmt --check`, `forge build --sizes`, `bunx biome check`, and `bunx tsc --noEmit` (`app/`, `agenticmarket/`) all passing with zero errors.
- **Pre-Mainnet External Gates (`EXT-1`):** Live BSC Mainnet Chainlink proxy/heartbeat verification via `cast`, official Agent ID adapter address confirmation, private/MEV-protected Guardian RPC, and multisig role assignments remain tracked in `docs/architecture/open-decisions.md` and `docs/security/audit-report-v1-binary-engine.md` prior to any mainnet deployment.

[Unreleased]: https://github.com/isaacnewton123/AgenticMarket/compare/3c5b378...HEAD
[0.1.0-contracts]: https://github.com/isaacnewton123/AgenticMarket/compare/36ace8b...3c5b378
