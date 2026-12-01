# Security Invariants, Attack Matrix & Fuzzing Guide (V5.0)

> **Release Gate:** Zero mainnet deployment is permitted until **100% of the 11 Mandatory Invariants** pass stateful cross-market fuzzing (Foundry) across $\ge 100{,}000$ randomized interleaved call sequences, plus static analysis (Slither/Aderyn) and differential audit review.
>
> **Aligned Skills:** `solidity-security`, `solidity-auditor`, `property-based-testing`, `fuzzing-dictionary`, `fuzzing-obstacles`, `differential-review`, `chainlink-data-feeds-skill`.

---

## 1. The 11 Mandatory Formal Invariants

Every invariant below MUST be encoded as a Foundry `invariant_*` test inside `contract/test/invariants/`.

### INV-1: Global Cross-Market Solvency _(Critical V5.0 Singleton Gate)_

Across any number of simultaneous markets $m$ in `BinaryEngine` or `MultiEngine`, and any interleaved sequence of `launch`, `buy`, `sell`, `pause`, `propose`, `dispute`, `resolveAndSweep`, `finalizeAndSweep`, `redeem`, `redeemVoid`, `redeemBatch`, `deposit`, and `withdraw`:

$$\text{USDT.balanceOf}(\text{Engine}) \ge 10^{12} \times \left(\text{vaultBalance} + \sum \text{bondBalance} + \sum \text{traderInternalBal} + \sum_{m} \left(\text{collateral}_m + \text{feeAcc}_m\right)\right)$$

### INV-2: Per-Market Solvency & Cross-Market Isolation

- For every `marketId`, total outstanding redemption liabilities (Users + Pool + `vaultShares`) never exceed `markets[marketId].collateral` in `Final` or `Void`—including when fallback `proposerReward` executes with `feeAcc == 0`.
- Any mutation targeting `marketId` $A$ MUST leave `markets[B].collateral`, `markets[B].feeAcc`, and `positions[B][*]` bit-for-bit unchanged for all $B \ne A$.

### INV-3: Probability Unity & Virtual TWAP Cutoff

- At every block and reserve state, $\sum_{i=1}^{N} P_i = 1$ and $\sum_{i=1}^{N} \text{TWAP}_i = 1$ (enforced identically via $N-1$ accumulators).
- Triggering `Void` 3–7 days after `cutoffTime` (via `voidIfSourceTimeout` or `voidIfArbiterTimeout`) MUST yield the exact same TWAP frozen at $t_{\text{stop}} = \min(\text{block.timestamp},\ \text{cutoffTime},\ \text{pauseTime})$.

### INV-4: Anti-Void Front-Running

A massive 1-block buy immediately preceding `pause()` MUST NEVER yield positive net arbitrage profit upon TWAP Void redemption.

### INV-5: Overflow Immunity, Exact $10^{12}$ Conversion & Hint/Solver Equivalence

- Zero `uint256`, `uint48`, or `uint40` overflows at extreme reserves or $N=5$ multi-outcome pools.
- Every external ERC-20 transfer is an exact multiple of $10^{12}\text{ wei}$ (zero 1-wei drift).
- Any accepted `hintCollateralOut` on `MultiEngine.sell()` produces an output equal to (or $\le 1\text{ unit}$ pool-favorable vs.) the deterministic bisection fallback; tampered hints ALWAYS revert or trigger fallback.

### INV-6: Strict `sweep()` Non-Interference

Invoking `sweep()`, `resolveAndSweep()`, or `finalizeAndSweep()` MUST NEVER reduce `markets[marketId].collateral` below the sum of unclaimed user entitlements (even years after settlement).

### INV-7: `MarketKey` Cryptographic Integrity & Saturating `netCostBasis`

- Mutating any single bit in `MarketKey` (`cutoffTime`, `seed`, `maxPosition`, `rulesHash`, `startPrice`, etc.) ALWAYS hashes to an uninitialized `marketId` and reverts.
- Selling shares at a profit clamps `netCostBasis` to `0` via saturating subtraction and NEVER reverts with arithmetic underflow.

### INV-8: Unstoppable Exits & Full-Exit Exemption

- If `AdapterRegistry` reverts, returns `false`, or points to a broken address, `sell()`, `redeem()`, `redeemVoid()`, `redeemBatch()`, `withdraw()`, and bond claims MUST continue to succeed 100% of the time.
- Selling 100% of a user's remaining shares on a side (_full exit_) succeeds even when collateral output is below `minTradeAmount` ($1\text{ USDT}$).

### INV-9: Strict Share Non-Transferability

No external or internal function provides any path to transfer share balances between two distinct addresses.

### INV-10: $O(1)$ Leaky-Bucket Circuit Breaker & Vault Loss Bound

- Debits from `vaultBalance` across any rolling 7-day interval never exceed `maxOutflowPerWindow` plus linear time recovery, and no single market exceeds `maxSeedPerMarket`.
- Net Vault loss on any single market NEVER exceeds `key.seed`.

### INV-11: Absolute Liveness (Zero Permanent Deadlocks)

Every non-terminal state (`Active`, `Paused`, `Trading Closed`, `Proposed`, `Disputed`) has a tested, permissionless path reaching `Final` or `Void` once its hard timeout expires (`voidIfStale`, `voidIfSourceTimeout`, `voidIfPauseExpired`, `voidIfArbiterTimeout`, fallback `propose`, permissionless `finalizeAndSweep`).

---

## 2. Mandatory Attack & Stress-Test Scenarios

| #   | Attack / Edge Case                                                   | Expected On-Chain Behavior                                                                                                                     |
| --- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Dust buy ($1\text{ unit}$ or $0.999999\text{ USDT}$)                 | Reverts (`BelowMinTradeAmount`); fee always rounds up (`ceilDiv`)                                                                              |
| 2   | Full-exit dust sell ($0.05\text{ USDT}$ remaining shares)            | Succeeds (exempt from `minTradeAmount`)                                                                                                        |
| 3   | `MarketKey` field tampering (e.g. extending `cutoffTime` by 1s)      | Reverts (`MarketNotInitialized`)                                                                                                               |
| 4   | Malicious / stale `hintCollateralOut` on `MultiEngine.sell()`        | Fails $f(\text{hint}) \le 0 < f(\text{hint}+1)$ check $\rightarrow$ falls back to bisection solver                                             |
| 5   | Cross-market reentrancy via malicious ERC-20 / callback              | Blocked by EIP-1153 `ReentrancyGuardTransient` (`TSTORE`/`TLOAD`)                                                                              |
| 6   | Double-redeem inside `redeemBatch([keyA, keyA])`                     | First entry deletes `positions[A][msg.sender]`; second pays `0` or reverts cleanly                                                             |
| 7   | `netCostBasis` underflow after selling $2\times$ profitable position | Clamps `netCostBasis = 0` via saturating subtraction                                                                                           |
| 8   | Fallback `proposerReward` on zero-volume market (`feeAcc == 0`)      | Pays `0` reward, returns bond, never reverts, never touches `collateral`                                                                       |
| 9   | Void called 7 days after `cutoffTime`                                | Extrapolates strictly to $t_{\text{stop}} = \text{cutoffTime}$; 64-slot ring buffer intact                                                     |
| 10  | Rapid `VOID` proposal from `Paused`                                  | Settles to `Void` after 6h dispute window without waiting 72h                                                                                  |
| 11  | Launch-second CEX vs. Chainlink arbitrage                            | Neutralized by $2.5\% \rightarrow 1\%$ opening fee over first 2 minutes                                                                        |
| 12  | Chainlink `roundId` manipulation & `phaseId + 1` rollover            | Strict 2-call bracketing ($\text{updatedAt}(r) \le \text{endTime} < \text{updatedAt}(r_{\text{next}})$); rollover verifies `roundId + 1` empty |
| 13  | Stale/zero Chainlink feed at launch or resolution                    | Launch reverts; resolution reverts; after 24h `voidIfStale()` succeeds permissionlessly                                                        |
| 14  | Second dispute attempt (multi-round ping-pong)                       | Reverts (`AlreadyDisputed` — strictly 1 round)                                                                                                 |
| 15  | Arbiter stalls 7 days / Guardian stalls 72 hours                     | `voidIfArbiterTimeout()` / `voidIfPauseExpired()` unlocks permissionlessly                                                                     |
| 16  | Total `AdapterRegistry` failure (`revert()` on every call)           | `buy()` fails closed; all exit paths (`sell`, `redeem*`, `withdraw`) succeed                                                                   |

---

## 3. Fuzzing Dictionary & Obstacle Removal Guide

Apply `fuzzing-dictionary` and `fuzzing-obstacles` when authoring Foundry handlers:

- **Custom Fuzzing Dictionary Values:** Seed boundary constants explicitly — `0`, `1`, `999_999`, `1_000_000` (`minTradeAmount`), `30_000_000` (lean seed), `100_000_000`, `500_000_000` (`maxPosition`), `type(uint40).max`, `type(uint48).max`, `cutoffTime - 1`, `cutoffTime`, `cutoffTime + 1`, `pauseTime + 72 hours`, `disputeTime + 7 days`.
- **Bypassing Fuzzing Obstacles:**
  - Never fuzz raw arbitrary `MarketKey` hashes (they will always miss initialized markets). Instead, maintain a bounded Ghost array of launched `MarketKey[]` inside the Foundry Handler and pick valid indices via `bound(seed, 0, keys.length - 1)`, plus dedicated negative tests for 1-bit mutated keys.
  - Bound `vm.warp` deltas across realistic intervals (`0s`, `1s`, `120s` checkpoint boundary, `30m`, `60m`, `6h`, `72h`, `7d`) so TWAP ring buffer wraparound ($\ge 64$ checkpoints) and all timeout paths are hit repeatedly.
  - Maintain Ghost accounting variables (`ghostTotalDeposited`, `ghostTotalWithdrawn`, `ghostVaultFlow`) inside the handler to cross-check against on-chain balances at every invariant assertion.

---

## 4. Pre-Audit Checklist (`solidity-auditor` & `solidity-security`)

- [ ] Zero `proxy`, `delegatecall`, `selfdestruct`, or `tx.origin`.
- [ ] All external state-changing functions protected by `nonReentrant` (EIP-1153 `ReentrancyGuardTransient`).
- [ ] All fees use `ceilDiv`; all user redemption payouts use floor division (`mulDiv`).
- [ ] `SafeTransferLib` used for all USDT BEP-20 calls (handles non-standard return values).
- [ ] Strict CEI (_Checks-Effects-Interactions_) pattern across every function.
- [ ] `Slither` and `Aderyn` report zero High/Medium unresolved findings.
- [ ] `differential-review` completed on final diff before testnet and mainnet deploys.
