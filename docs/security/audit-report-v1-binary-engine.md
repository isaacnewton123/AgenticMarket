# Security Audit Report — `BinaryEngine` & `AdapterRegistry` (V5.0)

> **Historical EVM Archive:** Documents the completed Solidity V1 audit of the retired EVM contracts prior to the Solana Anchor overhaul ([ADR-0004](../adr/0004-solana-port.md)). Current Solana Anchor invariants and LiteSVM test suites are tracked in [`invariants-and-audit-matrix.md`](./invariants-and-audit-matrix.md).

> **Target Protocol:** Agentic Market (`agenticmarket.fun`)  
> **Audit Scope:** `BinaryEngine` V5.0, `EngineBase`, `AdapterRegistry`, and Core Libraries (`MarketKeyLib`, `BinaryFpmmLib`, `FeeMathLib`, `LeakyBucketLib`, `BinaryTwapLib`)  
> **Baseline Commit Audited:** `1789196` (`main`)  
> **Remediation Branch:** `security/audit-binary-engine`  
> **Compiler & Toolchain:** Foundry `1.10.1` · `solc 0.8.28` · EVM `cancun` · `via_ir = true` · `optimizer_runs = 1` · Solady `v0.1.27`  
> **Status:** All Medium & Low findings remediated and verified via regression tests, stateful invariant fuzzing, and real Anvil + Viem E2E decoding.

---

## 1. Executive Summary & Security Posture Verdict

An adversarial line-by-line security audit, assembly memory-safety review, differential ABI/event verification, and stateful 11-invariant stress campaign were performed on the Agentic Market V5.0 `BinaryEngine` smart contract suite.

### Severity Summary

| Severity | Identified | Fixed | Acknowledged | Open |
| --- | :---: | :---: | :---: | :---: |
| **Critical** | 0 | 0 | 0 | 0 |
| **High** | 0 | 0 | 0 | 0 |
| **Medium** | 3 | 3 | 0 | 0 |
| **Low** | 2 | 2 | 0 | 0 |
| **Informational** | 1 | 0 | 1 | 0 |
| **Total** | **6** | **5** | **1** | **0** |

### Verdict

**PASS — Ready for Backend (`app/`) Integration & BSC Testnet Deployment.**  
Zero Critical or High vulnerabilities were discovered. Three Medium state-transition/griefing edge cases (`M-01`, `M-02`, `M-03`) and two Low defensive/diagnostics issues (`L-01`, `L-02`) were identified, proven with failing PoCs, fixed, and locked with regression tests while keeping `BinaryEngine` safely under the EIP-170 runtime bytecode ceiling (**`24,072 B`** / `504 B` margin below `24,576 B`).

> **Static Analysis Tool Availability Note:** `slither` and `aderyn` were checked on `PATH` and are not installed in this environment. Coverage was compensated through exhaustive manual line-by-line auditing across all 10 adversarial lenses (`access-control`, `math-precision`, `numerical-gap`, `boundary`, `asymmetry`, `economic-security`, `flow-gap`, `invariant`, `trust-gap`, `first-principles`), Foundry compiler/linter inspection, differential testing, and >200,000-call stateful invariant fuzzing.

---

## 2. Scope & Bytecode Footprint (`forge build --sizes`)

| Contract | Source File | Runtime Size (B) | EIP-170 Margin (B) | Initcode Size (B) |
| --- | --- | ---: | ---: | ---: |
| `BinaryEngine` | `contract/src/BinaryEngine.sol` | **24,072** | **504** | 25,173 |
| `AdapterRegistry` | `contract/src/AdapterRegistry.sol` | **2,380** | **22,196** | 2,992 |

Core libraries & supporting contracts audited:
- `contract/src/EngineBase.sol`
- `contract/src/libraries/MarketKeyLib.sol`
- `contract/src/libraries/BinaryFpmmLib.sol`
- `contract/src/libraries/FeeMathLib.sol`
- `contract/src/libraries/LeakyBucketLib.sol`
- `contract/src/libraries/BinaryTwapLib.sol`
- `contract/src/types/MarketTypes.sol`
- `contract/src/errors/EngineErrors.sol`
- `contract/src/interfaces/IBinaryEngine.sol`
- `contract/src/interfaces/IAdapterRegistry.sol`

---

## 3. Detailed Findings

### [M-01] `Paused` Price Market Accepted Non-Void Optimistic Proposal (Bypassing Chainlink) — **FIXED**

- **Location:** `contract/src/BinaryEngine.sol` (`propose`)
- **Description:** Previously, `propose()` checked `if (state == Active) { require(marketType == TREND_BINARY && timestamp >= cutoffTime) }` but allowed `state == Paused` to propose *any* outcome (`0`, `1`, or `VOID_OUTCOME`). On a paused BTC price market, a resolver could propose `0` or `1` through the optimistic path instead of Chainlink or `VOID_OUTCOME`.
- **Impact:** A paused Chainlink price market could be resolved to a non-Void outcome via optimistic proposal rather than solely via Chainlink oracle or TWAP Void.
- **Remediation:** Enforced unconditionally in `propose()` that any non-`VOID_OUTCOME` proposal requires `key.marketType == MARKET_TYPE_TREND_BINARY && block.timestamp >= key.cutoffTime`. Paused price markets only accept `VOID_OUTCOME`.
- **Verification:** `BinaryEngineAuditRegressionsTest::test_Regression_M01_PausedPriceMarketRejectsNonVoidProposal` (PASS).

### [M-02] `Paused` Trend Market Accepted Non-Void Proposal Before `cutoffTime` — **FIXED**

- **Location:** `contract/src/BinaryEngine.sol` (`propose`)
- **Description:** Because the `block.timestamp >= key.cutoffTime` guard was previously scoped only to `state == Active`, a `Paused` trend market could receive a `0` or `1` proposal prior to `cutoffTime` (instead of strictly `VOID_OUTCOME` for Rapid Void).
- **Impact:** Premature non-Void resolution could begin its dispute window before the market's trading cutoff elapsed.
- **Remediation:** Unified in the same `outcome != VOID_OUTCOME` gate as `M-01`, requiring `block.timestamp >= key.cutoffTime` for all non-Void proposals regardless of whether the market is `Active` or `Paused`.
- **Verification:** `BinaryEngineAuditRegressionsTest::test_Regression_M02_PausedTrendBeforeCutoffRejectsNonVoidProposal` (PASS).

### [M-03] Proposer Could Self-Dispute Own Proposal to Lock Out Honest Disputers — **FIXED**

- **Location:** `contract/src/BinaryEngine.sol` (`dispute`)
- **Description:** `dispute()` did not check `msg.sender == res.proposer`. Because a market permits only one dispute (`Disputed` state), a malicious proposer could immediately self-dispute their own invalid proposal with a second bond, blocking external disputers and capturing both sides of the bond accounting under arbitration or stalling until Arbiter timeout.
- **Impact:** Griefing / honest disputer lockout on trend markets.
- **Remediation:** Added `if (msg.sender == res.proposer) revert EngineErrors.AlreadyProposed();` inside `dispute()`.
- **Verification:** `BinaryEngineAuditRegressionsTest::test_Regression_M03_ProposerCannotSelfDispute` (PASS).

### [L-01] `setVaultLimits()` Could Leave `bucketLevel > maxOutflowPerWindow` — **FIXED**

- **Location:** `contract/src/EngineBase.sol` (`setVaultLimits`)
- **Description:** Lowering `maxOutflowPerWindow` below the currently decayed `bucketLevel` temporarily left `bucketLevel > maxOutflowPerWindow` until the next `consume` or `credit` call, transiently violating `INV-10` (`bucketLevel <= maxOutflowPerWindow`).
- **Impact:** Transient invariant violation and inaccurate view state when governance tightens outflow caps.
- **Remediation:** Updated `setVaultLimits()` to decay `bucketLevel` first and clamp `v.bucketLevel = lvl > maxOutflowPerWindow_ ? maxOutflowPerWindow_ : lvl;`.
- **Verification:** `BinaryEngineAuditRegressionsTest::test_Regression_L01_SetVaultLimitsClampsBucketLevel` (PASS).

### [L-02] `MaxPositionExceeded` Error Payload Could Truncate `newBasis` — **FIXED**

- **Location:** `contract/src/errors/EngineErrors.sol`, `contract/src/BinaryEngine.sol` (`buy`)
- **Description:** `MaxPositionExceeded(uint40 newBasis, uint40 cap)` cast `newBasis` (`uint256`) to `uint40`, which would silently truncate the diagnostic value in revert data if `collateralIn > type(uint40).max`.
- **Impact:** Misleading revert payload in off-chain tooling/clients (no funds at risk; the revert itself still triggered correctly).
- **Remediation:** Widened error signature to `MaxPositionExceeded(uint256 newBasis, uint40 cap)` and re-exported typed Viem ABIs to `app/src/abi/` and `agenticmarket/lib/abi/`.
- **Verification:** Confirmed in ABI export and `forge test`.

### [I-01] `Swept` Event Reports `proposerReward = 0` on Fallback Proposer Path — **ACKNOWLEDGED**

- **Location:** `contract/src/BinaryEngine.sol` (`_sweepCore` / `finalizeAndSweep`)
- **Description:** When a permissionless fallback proposer earns the 50% fee reward (`fallbackReward`), the reward is deducted from `totalFees` and credited directly to `bondFree[res.proposer]` before calling `_sweepCore`, which emits `Swept(..., 0)`.
- **Rationale:** Passing an extra `uint48` parameter into `_sweepCore` triggers Yul `FunctionSpecializer` duplication, eroding EIP-170 runtime headroom. All ledger balances (`bondFree`, `vaultBalance`, `protocolFeesAccrued`) are 100% exact and verified by `INV-1`. Off-chain indexers track fallback rewards via `bondFree` / `MarketFinalized` + `Swept`.

---

## 4. Assembly (`memory-safe`) & `unchecked` Verification

| Module | Low-Level Construct | Audit Proof & Verification |
| --- | --- | --- |
| `MarketKeyLib.hash` | `assembly ("memory-safe")` `calldatacopy(ptr, key, 0x220)` + `keccak256(ptr, 0x220)` | Copies 17 ABI words (`544 B`) to free memory pointer without clobbering `0x40` or scratch space. Dirty upper bits in calldata cannot collide with clean canonical `MarketKey` hashes (proven in `test_DirtyUpperBitsInCalldataCannotMatchMarket`). |
| `MarketKeyLib.hashMemory` | `assembly ("memory-safe")` 17-word copy (`uint16[5]` flattened) + `keccak256(ptr, 0x220)` | Differentially verified bit-for-bit identical to `keccak256(abi.encode(key))` in `test_Differential_Log3MatchesNativeSolidityEmit`. |
| `MarketKeyLib.emitMarketCreated` | `assembly ("memory-safe")` `log3(ptr, 0x220, TOPIC, marketId, marketType)` | Differentially verified bit-for-bit identical to native Solidity `emit MarketCreated(...)` on all topics & data bytes, AND verified end-to-end with real Viem `decodeEventLog` against live Anvil in `contract/scripts/verify-anvil-e2e.ts`. |
| `AdapterRegistry.isVerified` | Bounded `staticcall(50000, adapter, ...)` reading at most `32` bytes | Immune to return-data bombs (`returndatasize >= 32` checked, only `32` bytes copied into scratch memory). Fail-closed on revert, OOG, or malformed return data. |
| `EngineBase._requireVerifiedAgent` | Bounded `staticcall(100000, ADAPTER_REGISTRY, ...)` reading `32` bytes | Strictly called **only** inside `buy()`. Verified zero calls on `sell()`, `redeem()`, `redeemVoid()`, `redeemBatch()`, `withdraw()`, and `withdrawBond()`. |
| `ReentrancyGuardTransient` | EIP-1153 `TSTORE` / `TLOAD` | Verified active and blocking cross-market reentrancy on both BSC Mainnet (`chainId = 56`) and BSC Testnet (`chainId = 97`) in `test_EIP1153_ReentrancyBlockedOnBscMainnetAndTestnet` (BSC activated EIP-1153 in the Haber hardfork, June 2024). |
| `unchecked` blocks | `BinaryFpmmLib`, `FeeMathLib`, `LeakyBucketLib`, `BinaryTwapLib`, `EngineBase`, `BinaryEngine` | Every `unchecked` arithmetic operation was verified against explicit preceding range checks or `uint48`/`uint40` upper bounds: `2 * 1e6 <= seed <= 2.81e14`, `k = r0 * r1 <= 7.92e28 < 2^96`, `dt <= 2^40`, `feeBps <= 300`, `shares <= max(r0, r1)`. No overflow or underflow is reachable. |

---

## 5. 11-Invariant Matrix & Deep Fuzzing Results

All 11 mandatory protocol invariants from [`docs/security/invariants-and-audit-matrix.md`](./invariants-and-audit-matrix.md) were verified simultaneously in `BinaryEngineInvariantTest` (`contract/test/invariants/BinaryEngine.invariant.t.sol`) against `BinaryEngineHandler` supporting **24 concurrent markets** (price & trend, balanced & unbalanced), mid-fuzz `AdapterRegistry` total outages, and unsolicited 1-wei USDT donations:

| Invariant | Property Enforced | Status |
| --- | --- | :---: |
| **INV-1** | Global Solvency & Cross-Market Isolation: `(USDT.balanceOf(Engine) - donatedWei) >= totalAccountedUnits * 1e12` | **PASS** |
| **INV-2** | FPMM Pool Solvency: `r0 * r1 >= k_init` and `poolCollateral >= max(shares0, shares1)` | **PASS** |
| **INV-3** | Fee Bounds & Rounding: `fee >= ceilDiv(gross, 100)` (`100..300 bps`, non-zero on dust) | **PASS** |
| **INV-4** | Anti-Void Front-Run Boundedness: `payout <= min(shares * twap / 1e6, netCostBasis)` (also dedicated 1,000-run fuzz) | **PASS** |
| **INV-5** | Zero 1-Wei Drift: `(USDT.balanceOf(Engine) - donatedWei) % 1e12 == 0` | **PASS** |
| **INV-6** | Single-Use Redemption: `delete pos` prevents double redemption in `redeem` / `redeemVoid` / `redeemBatch` | **PASS** |
| **INV-7** | Zero-Tx Close & Virtual Stop Time: no buys/sells after `cutoffTime`; TWAP frozen at `min(now, cutoff, pause)` | **PASS** |
| **INV-8** | Unstoppable Exits: `sell`, `redeem`, `redeemVoid`, `redeemBatch`, `withdrawBond` succeed during total Adapter outage | **PASS** |
| **INV-9** | Bounded Dispute & Liveness: at most 1 dispute; Arbiter 72h & Guardian 48h timeouts always unlock | **PASS** |
| **INV-10** | Vault Leaky Bucket Cap: `bucketLevel <= maxOutflowPerWindow` including across `setVaultLimits` | **PASS** |
| **INV-11** | No Admin Collateral Seizure: zero admin withdrawal path for trader collateral or user positions | **PASS** |

### Deep Fuzzing Stress Run (`FOUNDRY_INVARIANT_RUNS=1600`, `FOUNDRY_INVARIANT_DEPTH=128`)

- **Result:** **PASS** (`1 / 1` suite passed, `0` failed, `0` skipped, `0` discards)
- **Total Invariant Runs:** `1,600`
- **Total Stateful Calls:** `204,800` (`7,389` expected reverts; `96.4%` non-reverting call density)
- **Handler Coverage:** `13,795` `buy`, `13,693` `sell`, `13,654` `redeem`, `13,658` `launchPriceMarket`, `13,696` `launchTrendMarket`, `13,582` `resolveOrPropose`, `13,478` `disputeOrFinalizeOrArbitrate`, `13,563` `pauseMarket`, `13,793` `triggerTimeouts`, `13,733` `toggleAdapterFailure`, `13,673` `donateDustUsdt`, `13,572` `fundVault`, `13,682` `withdrawVault`, `13,597` `depositOrWithdrawBond`, `13,631` `warpTime`.
- **Execution Time:** `901.38s`
- **Dedicated Unit / Fuzz / Attack / Regression Suite:** `57 / 57` tests passing (`0` failed, `0` skipped), including `4 × 1,000`-run library/anti-void fuzz tests and all `16` mandatory attack simulations.

---

## 6. Real Anvil + Bun + Viem E2E Verification

Executed via `bun contract/scripts/verify-anvil-e2e.ts` against a real local `anvil --hardfork cancun` node:
1. Deployed `AdapterRegistry` and `BinaryEngine` using the real Foundry script `contract/script/DeployTestnet.s.sol`.
2. Executed 48h `AdapterRegistry` timelock (`scheduleAdapterChange` → warp 48h → `executeAdapterChange`).
3. Funded Vault and launched a 1h BTC price market via `launchPriceMarket`.
4. **Verified Viem `decodeEventLog` on assembly `log3` `MarketCreated` event** — all `MarketKey` fields (`startPrice`, `cutoffTime`, `seed`, `rulesHash`, `marketId`) decoded cleanly with zero ABI mismatch.
5. Executed `buy` → `sell` → Chainlink 2-call bracketing `resolvePriceMarketAndSweep` → `redeemBatch`, decoding `Trade`, `MarketFinalized`, `Swept`, and `Redeemed` events and verifying exact `payout * 1e12` 18-decimal USDT balance delta.

---

## 7. Pre-Mainnet External Gates (`EXT-1` — Required Before Mainnet Broadcast)

Before any manual Operator mainnet deployment (`--broadcast`), the following external checks from `docs/architecture/open-decisions.md` must be signed off:
1. **Live Chainlink BSC Mainnet BTC/USD Proxy (`0x264990fbd0A4796A3E3d8E37C4d5F87a3aCa5Ebf`)**: verify live `decimals() == 8`, `latestRoundData()` heartbeat, and `phaseId` via `cast` against a live BSC Mainnet RPC.
2. **Official Agent ID Adapter Address**: confirm production ERC-8004 / BAP-578 adapter address on BSC Mainnet before scheduling in `AdapterRegistry`.
3. **Private / MEV-Protected BSC RPC**: configure isolated Guardian worker RPC endpoint for `pause()` transactions.
4. **Governance & Guardian Multisigs**: deploy with verified Gnosis Safe addresses for `governance`, `guardian`, `keeper`, `resolver`, and `arbiter` (never EOA hot keys for `governance`).
