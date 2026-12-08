# Security Invariants, Attack Matrix & Fuzzing Guide (V5.0)

> **Release Gate:** Zero mainnet deployment is permitted until **100% of the 11 Mandatory Invariants** pass stateful cross-market fuzzing (Foundry) across `>= 100,000` randomized interleaved call sequences, plus static analysis (Slither/Aderyn) and differential audit review.
>
> **Aligned Skills:** `solidity-security`, `solidity-auditor`, `property-based-testing`, `fuzzing-dictionary`, `fuzzing-obstacles`, `differential-review`, `chainlink-data-feeds-skill`.
> **Companion docs:** [smart-contracts-spec.md](../architecture/smart-contracts-spec.md), [economics-and-amm.md](../architecture/economics-and-amm.md).

---

## 1. The 11 Mandatory Formal Invariants

Every invariant below MUST be encoded as a Foundry `invariant_*` test inside `contract/test/invariants/`.

### INV-1: Global Cross-Market Solvency _(Critical V5.0 Singleton Gate)_

Across any number of simultaneous markets $m$ in `BinaryEngine` or `MultiEngine`, and any interleaved sequence of `launch`, `buy`, `sell`, `pause`, `propose`, `dispute`, `arbitrate`, `resolveAndSweep`, `finalizeAndSweep`, `voidIf*`, `redeem`, `redeemVoid`, `redeemBatch`, `deposit`, `withdraw`, `depositBond`, `withdrawBond`, `fundVault`, and `withdrawVault`:

$$
\text{USDT.balanceOf}(\text{Engine}) \ge 10^{12} \times \left(\text{vaultBalance} + \sum_a \left(\text{internalBalance}_a + \text{bondFree}_a + \text{bondLocked}_a\right) + \sum_{m} \left(\text{collateral}_m + \text{feeAcc}_m\right)\right)
$$

### INV-2: Per-Market Solvency & Cross-Market Isolation

- Complete-set conservation holds after every operation: $\forall i,\ r_i + v_i + u_i = C_m$.
- Total outstanding redemption liabilities (Users + Pool + `vaultShares`) never exceed `markets[marketId].collateral` in `Final` or `Void`—including when fallback `proposerReward` executes with `feeAcc == 0`.
- Any mutation targeting `marketId` $A$ MUST leave `markets[B].collateral`, `markets[B].feeAcc`, `reserves[B]`, and `positions[B][*]` bit-for-bit unchanged for all $B \ne A$.

### INV-3: Probability Unity & Virtual TWAP Cutoff

- At every block and reserve state, $\sum_{i=1}^{N} P_i =$ `PRICE_SCALE` and $\sum_{i=1}^{N} \text{TWAP}_i =$ `PRICE_SCALE` (enforced identically via $N-1$ accumulators).
- Triggering `Void` 3–7 days after `cutoffTime` (via `voidIfStale`, `voidIfSourceTimeout`, `voidIfPauseExpired`, or `voidIfArbiterTimeout`) MUST yield the exact same TWAP frozen at $t_{\text{stop}} = \min(\text{block.timestamp},\ \text{cutoffTime},\ \text{pauseTime})$.

### INV-4: Anti-Void Front-Running

A massive 1-block buy immediately preceding `pause()` MUST NEVER yield positive net arbitrage profit upon TWAP Void redemption.

### INV-5: Overflow Immunity, Exact $10^{12}$ Conversion & Hint/Solver Equivalence

- Zero `uint256`, `uint96`, `uint56`, `uint48`, or `uint40` overflows at extreme reserves or $N=5$ multi-outcome pools (`(r_i + s) * ∏ r_j < 2^241 < 2^256`).
- Every external ERC-20 transfer is an exact multiple of $10^{12}\text{ wei}$ (zero 1-wei drift).
- Any accepted `hintCollateralOut` on `MultiEngine.sell()` produces an output equal to (or $\le 1\text{ unit}$ pool-favorable vs.) the deterministic bisection fallback; tampered hints ALWAYS fail verification and fall back to bisection.

### INV-6: Strict `sweep()` Non-Interference

Invoking `resolveAndSweep()`, `finalizeAndSweep()`, `arbitrate()`, or any `voidIf*()` MUST NEVER reduce `markets[marketId].collateral` below the sum of unclaimed user entitlements (even years after settlement).

### INV-7: `MarketKey` Cryptographic Integrity & Saturating `netCostBasis`

- Mutating any single bit in `MarketKey` (`cutoffTime`, `seed`, `maxPosition`, `initialProbBps`, `rulesHash`, `startPrice`, etc.) ALWAYS hashes to an uninitialized `marketId` and reverts with `MarketNotInitialized`.
- Selling shares at a profit clamps `netCostBasis` to `0` via saturating subtraction and NEVER reverts with arithmetic underflow.

### INV-8: Unstoppable Exits & Full-Exit Exemption

- If `AdapterRegistry` reverts, returns `false`, burns gas, or points to a broken address, `sell()`, `redeem()`, `redeemVoid()`, `redeemBatch()`, `withdraw()`, and `withdrawBond()` MUST continue to succeed 100% of the time.
- Selling 100% of a user's remaining shares on a side (`sharesIn == type(uint40).max`, _full exit_) succeeds even when net collateral output is below `MIN_TRADE_AMOUNT` ($1\text{ USDT}$).

### INV-9: Strict Share Non-Transferability

No external or internal function provides any path to transfer share balances between two distinct addresses.

### INV-10: $O(1)$ Leaky-Bucket Circuit Breaker & Vault Loss Bound

- Net debits from `vaultBalance` across any rolling 7-day interval never exceed `maxOutflowPerWindow` plus linear time recovery, and no single market exceeds `maxSeedPerMarket`.
- Net Vault loss on any single market NEVER exceeds `key.seed`.

### INV-11: Absolute Liveness (Zero Permanent Deadlocks)

Every non-terminal state (`Active`, `Paused`, `TradingClosed`, `Proposed`, `Disputed`) has a tested, permissionless path reaching `Final` or `Void` once its hard timeout expires (`resolveAndSweep`, `voidIfStale`, `voidIfSourceTimeout`, `voidIfPauseExpired`, `voidIfArbiterTimeout`, fallback `propose`, permissionless `finalizeAndSweep`).

---

## 2. Mandatory Attack & Stress-Test Scenarios (18 Scenarios)

| #   | Attack / Edge Case                                                                      | Expected On-Chain Behavior                                                                                             | Covered Invariants  |
| --- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------- |
| 1   | Dust buy (`1 unit` or `999_999 units`)                                                  | Reverts (`BelowMinTradeAmount`); fee always rounds up (`ceilDiv`)                                                      | INV-1, INV-5        |
| 2   | Full-exit dust sell (`50_000 units` remaining shares)                                   | Succeeds via `sharesIn == type(uint40).max` (exempt from `MIN_TRADE_AMOUNT`)                                           | INV-8               |
| 3   | `MarketKey` field tampering (extending `cutoffTime` by 1s or altering `initialProbBps`) | Reverts (`MarketNotInitialized`)                                                                                       | INV-7               |
| 4   | Malicious / stale `hintCollateralOut` on `MultiEngine.sell()` _(MultiEngine-only — deferred to V1.1; all other scenarios implemented for `BinaryEngine` V1)_ | Fails `f(hint) <= 0 < f(hint + 1)` → triggers deterministic bisection fallback | INV-5               |
| 5   | Cross-market reentrancy via malicious ERC-20 / callback                                 | Blocked by EIP-1153 `ReentrancyGuardTransient` (`TSTORE`/`TLOAD`)                                                      | INV-1, INV-2        |
| 6   | Double-redeem inside `redeemBatch([keyA, keyA])`                                        | First entry deletes `positions[A][msg.sender]`; second pays `0` cleanly                                                | INV-1, INV-2, INV-6 |
| 7   | `netCostBasis` underflow after selling `2x` profitable position                         | Clamps `netCostBasis = 0` via saturating subtraction                                                                   | INV-7               |
| 8   | Fallback `proposerReward` on zero-volume market (`feeAcc == 0`)                         | Pays `0` reward, returns bond, never reverts, never touches `collateral`                                               | INV-2, INV-6        |
| 9   | Void called 7 days after `cutoffTime`                                                   | Extrapolates strictly to `t_stop = cutoffTime`; 64-slot ring buffer intact                                             | INV-3               |
| 10  | Rapid `VOID` proposal from `Paused`                                                     | Settles to `Void` after `6h` dispute window without waiting `72h`                                                      | INV-11              |
| 11  | Launch-second CEX vs. Chainlink arbitrage                                               | Neutralized by `2.5% → 1%` opening fee over first `120s`                                                               | INV-4               |
| 12  | Chainlink `roundId` manipulation & `phaseId + 1` rollover                               | Strict 2-call bracketing (`updatedAt(r) <= endTime < updatedAt(r_next)`); rollover checks `((phaseId + 1) << 64) \| 1` | INV-11              |
| 13  | Stale/zero Chainlink feed at launch or resolution                                       | Launch reverts; resolution reverts; after `sourceTimeout` (`24h`), `voidIfStale()` succeeds permissionlessly           | INV-11              |
| 14  | Second dispute attempt (multi-round ping-pong)                                          | Reverts (`AlreadyDisputed` — strictly 1 round)                                                                         | INV-11              |
| 15  | Arbiter stalls 7 days / Guardian stalls 72 hours                                        | `voidIfArbiterTimeout()` / `voidIfPauseExpired()` unlocks permissionlessly                                             | INV-11              |
| 16  | Total `AdapterRegistry` failure (`revert()` or OOG on every call)                       | `buy()` fails closed (`NotVerifiedAgent`); all exit paths (`sell`, `redeem*`, `withdraw`, `withdrawBond`) succeed      | INV-8               |
| 17  | Unsolicited direct `USDT.transfer(Engine, 1 wei)` donation                              | Surplus stays outside accounted liabilities; INV-1 (`>=`) holds and redemptions never revert                           | INV-1, INV-5        |
| 18  | Unbalanced seed violating lean/deep bounds or `R_MIN < 5 USDT`                          | Reverts at launch (`InvalidSeedDistribution`)                                                                          | INV-2, INV-10       |

---

## 3. Invariant Traceability Matrix

| Invariant  | Primary Functions Under Test                                       | Attack Scenarios        | Foundry Test File(s)                                                                                                                                                              |
| ---------- | ------------------------------------------------------------------ | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **INV-1**  | All state-changing functions across `BinaryEngine` & `MultiEngine` | #1, #5, #6, #17         | `contract/test/invariants/BinaryEngine.invariant.t.sol`, `contract/test/security/BinaryEngineAttacks.t.sol`, `contract/test/security/BinaryEngineAuditRegressions.t.sol`          |
| **INV-2**  | `launchMarket*`, `buy`, `sell`, `redeem*`, `*Sweep`                | #5, #6, #8, #18         | `contract/test/invariants/BinaryEngine.invariant.t.sol`, `contract/test/security/BinaryEngineAttacks.t.sol`, `contract/test/unit/*.t.sol`                                         |
| **INV-3**  | `buy`, `sell`, `pause`, `voidIf*`, `twapPrices`                    | #9                      | `contract/test/invariants/BinaryEngine.invariant.t.sol`, `contract/test/security/BinaryEngineAttacks.t.sol`, `contract/test/unit/BinaryTwapLib.t.sol`                             |
| **INV-4**  | `buy` + `pause` + `redeemVoid`                                     | #11                     | `contract/test/security/BinaryEngineAuditRegressions.t.sol`, `contract/test/security/BinaryEngineAttacks.t.sol`, `contract/test/unit/FeeMathLib.t.sol`                            |
| **INV-5**  | `buy`, `sell`, `MultiEngine.sell` _(V1.1)_, `FpmmMath`             | #1, #4 _(V1.1)_, #17    | `contract/test/invariants/BinaryEngine.invariant.t.sol`, `contract/test/security/BinaryEngineAttacks.t.sol`, `contract/test/security/BinaryEngineAuditRegressions.t.sol`, `contract/test/unit/BinaryFpmmLib.t.sol` |
| **INV-6**  | `resolveAndSweep`, `finalizeAndSweep`, `arbitrate`, `voidIf*`      | #6, #8                  | `contract/test/invariants/BinaryEngine.invariant.t.sol`, `contract/test/security/BinaryEngineAttacks.t.sol`, `contract/test/unit/BinaryEngine.t.sol`                              |
| **INV-7**  | `MarketKeyLib`, `buy`, `sell`                                      | #3, #7                  | `contract/test/invariants/BinaryEngine.invariant.t.sol`, `contract/test/security/BinaryEngineAttacks.t.sol`, `contract/test/security/BinaryEngineAuditRegressions.t.sol`, `contract/test/unit/BinaryTwapLib.t.sol` |
| **INV-8**  | `sell`, `redeem*`, `withdraw`, `withdrawBond`                      | #2, #16                 | `contract/test/invariants/BinaryEngine.invariant.t.sol`, `contract/test/security/BinaryEngineAttacks.t.sol`, `contract/test/unit/AdapterRegistry.t.sol`                           |
| **INV-9**  | Contract ABI / storage audit                                       | —                       | `contract/test/invariants/BinaryEngine.invariant.t.sol`, `contract/test/unit/BinaryEngine.t.sol`                                                                                  |
| **INV-10** | `launchMarket*`, `withdrawVault`, `*Sweep`                         | #18                     | `contract/test/invariants/BinaryEngine.invariant.t.sol`, `contract/test/security/BinaryEngineAuditRegressions.t.sol`, `contract/test/unit/LeakyBucketLib.t.sol`                   |
| **INV-11** | `resolveAndSweep`, `propose`, `dispute`, `arbitrate`, `voidIf*`    | #10, #12, #13, #14, #15 | `contract/test/invariants/BinaryEngine.invariant.t.sol`, `contract/test/security/BinaryEngineAttacks.t.sol`, `contract/test/security/BinaryEngineAuditRegressions.t.sol`, `contract/test/unit/BinaryEngine.t.sol` |

_Suite breakdown: `contract/test/invariants/BinaryEngine.invariant.t.sol` (combined stateful suite), `contract/test/security/BinaryEngineAttacks.t.sol` (16 tests), `contract/test/security/BinaryEngineAuditRegressions.t.sol` (10 tests), and `contract/test/unit/*.t.sol` (unit tests)._

---

## 4. Foundry Handler Architecture (`fuzzing-dictionary` & `fuzzing-obstacles`)

When authoring `contract/test/invariants/EngineHandler.sol`:

1. **Custom Fuzzing Dictionary (`foundry.toml` / handler constants):**
   - Seed exact boundary values: `0`, `1`, `999_999`, `1_000_000` (`MIN_TRADE_AMOUNT`), `5_000_000` (`R_MIN`), `30_000_000` (lean seed), `100_000_000` (`DEEP_SEED_THRESHOLD`), `500_000_000`, `type(uint40).max`, `type(uint48).max`.
   - Time boundaries: `startTime + 1`, `startTime + 119`, `startTime + 120` (opening fee end / checkpoint boundary), `cutoffTime - 1`, `cutoffTime`, `cutoffTime + 1`, `pauseTime + 6 hours`, `pauseTime + 72 hours`, `disputeTime + 7 days`.
2. **Obstacle Removal:**
   - **Valid `MarketKey` Selection:** Never fuzz raw random `MarketKey` structs in stateful handlers (they always hash to uninitialized slots). Maintain a bounded ghost array `MarketKey[] internal activeKeys` of launched markets and pick via `bound(seed, 0, activeKeys.length - 1)`. Test 1-bit key mutations in dedicated unit/fuzz tests.
   - **Controlled Time Warping:** Bound `vm.warp` steps across `{0s, 1s, 120s, 30m, 60m, 6h, 24h, 72h, 7d}` so the 64-checkpoint ring buffer wraps repeatedly and every timeout branch is exercised.
   - **Actor Pool:** Maintain a fixed pool of 8 trader addresses (mix of verified and unverified in `MockAdapterRegistry`) plus keeper, guardian, resolver, arbiter, and governance actors.
   - **Ghost Accounting:** Track `ghostTotalCollateral`, `ghostTotalFees`, `ghostTotalInternalBal`, `ghostTotalBonds`, and `ghostVaultBalance` on every handler action to cross-check INV-1 and INV-2 on every invariant assertion.

---

## 5. Pre-Audit Checklist (`solidity-auditor` & `solidity-security`)

- [ ] Zero `proxy`, `delegatecall`, `selfdestruct`, or `tx.origin`.
- [ ] Every external state-changing function guarded by EIP-1153 `ReentrancyGuardTransient`.
- [ ] All fees use `ceilDiv`; all user outputs and redemptions use floor division (`mulDiv`).
- [ ] `SafeTransferLib` used for all USDT BEP-20 calls.
- [ ] Strict CEI (_Checks-Effects-Interactions_) pattern across every function (`delete` position before payout transfer).
- [ ] `AdapterRegistry.isVerified` appears in **exactly one call site** per Engine (`buy()`), wrapped in a gas-capped `staticcall`, fail-closed.
- [ ] Chainlink proxy address, decimals, and heartbeat verified against `https://docs.chain.link/data-feeds/price-feeds/addresses.md`; `answeredInRound` never used.
- [ ] `Slither` and `Aderyn` report zero unresolved High/Medium findings.
- [ ] `differential-review` completed on final diff before BSC Testnet (`97`) and BSC Mainnet (`56`) deployments.

---

## 6. Solana Anchor LiteSVM Test Matrix (`program/`, Phases 1–2)

All 20 Rust tests (`4` pure math unit tests + `16` LiteSVM integration suites in `program/programs/agentic_market/tests/agentic_market.rs`) run without Agent ID gates against SPL `token_interface` and mock Pyth `PriceUpdateV2` accounts:

| Test Case | Invariants & Failure Modes Verified |
| --- | --- |
| **Phase 1 Core (7 tests + 4 unit)** | FPMM $k$-invariant, `ceil` fees, opening/dynamic curves, cutoff enforcement, `PriceUpdateV2` validation, Trend `[15%, 85%]` / `[10%, 90%]` depth bounds, `min(1.5*seed, 500)` cap & sell relief, `1 USDC` min trade + `u64::MAX` full exit, leaky bucket recovery, unstoppable `sell`. |
| `test_phase2_full_lifecycle_price_and_redeem` | `close_trading`, keeper `post_price_checkpoint`, bracketing `propose_outcome`, oracle mismatch revert, `finalize_and_sweep`, `1:1` `redeem`, loser zero payout & rent close, `INV-1` solvency. |
| `test_phase2_void_path_cost_basis_refund` | `OUTCOME_VOID` proposal -> `finalize_and_sweep` -> `redeem_void` exact cost-basis refund (zero fees), `redeem` rejected on `Void` market, `INV-3` $N-1$ scalar `twap_cum_up` frozen at $t_{\text{stop}}$. |
| `test_phase2_dispute_win_lose_50_50_split` | Both proposal-upheld and dispute-upheld arbitration; exact `50/50` loser bond split (`1.5x` winner payout, `0.5x` `vault_balance`), immediate post-arbitration `finalize_and_sweep`. |
| `test_phase2_second_dispute_and_late_dispute_rejected` | Rejects self-disputes, second-round disputes (`AlreadyDisputed`), non-arbiter rulings (`Unauthorized`), and post-deadline disputes (`DisputeWindowClosed`). |
| `test_phase2_fallback_proposal_and_proposer_reward` | Rejects non-resolver before `end_time + 12h`, awards `min(fees, max(5%*fees, 2 USDC))` at/after `12h`, and handles zero-volume markets (`0` reward) without reverting or touching collateral. |
| `test_phase2_arbiter_dead_man_switch_7_days` | Rejects before `dispute_time + 7d`; settles `Void` with mutual bond refunds (zero slash) and full `redeem_void` refund at `>= 7d`. |
| `test_phase2_pause_unpause_and_72h_auto_expiry` | Distinguishes per-market one-way `Paused` (`PauseIsOneWay`, `6h` rapid `VOID`, `72h` -> `Void`) and global `Config` pause switch (`buy`/`create_market` blocked, `unpause(None)` clears, `72h` auto-expiry); `sell`/`redeem`/`redeem_void` never blocked. |
| `test_phase2_stale_pyth_checkpoint_at_resolution_reverts` | Non-keeper checkpoint rejection; rejects bracketing checkpoint older than `2 * price_heartbeat_secs` (`PythPriceStale`). |
| `test_phase2_per_market_price_ring_isolation_and_12h_fallback` | Overlapping BTC markets A & B on the same feed; 70 checkpoints (>12h) on B leave A's per-market ring untouched; rejects cross-market ring substitution and post-`Proposed` writes; resolves A's real `OUTCOME_UP` via `12h` fallback, finalizes, and redeems `1:1` USDC. |

> **Note (`INV-3` / Per-Market `PriceRing`):** On Solana Phase 2, each market owns an isolated `PriceRing` PDA (`seeds = ["price_ring", market.key()]`, 64 entries) created in `create_market` and writable only while `Active` or `Closed`, while `Market.twap_cum_up` holds the per-market $N-1$ scalar accumulator stopped at $t_{\text{stop}}$ (`PORTING-NOTES.md` §6).
