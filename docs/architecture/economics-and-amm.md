# Economics & AMM Specification (V5.0)

> **Scope:** Every formula the contracts, the `/quote` endpoint and the Foundry reference models must implement identically.
> **Units:** All amounts are internal **units** (`1 USDT = 1e6`). Prices and TWAPs use `PRICE_SCALE = 1e9`. Fees use basis points (`BPS = 10_000`).
> **Rounding rule:** Every rounding favours the pool or the protocol. Fees use `ceilDiv`. User outputs and redemption payouts round down. Pool reserves after a trade round up.
> Values tagged `OD-n` are recommended defaults awaiting sign-off in [open-decisions.md](./open-decisions.md).

---

## 1. Locked Parameters

| Group          | Constant                                                           | Value                                                                              | Status                         |
| -------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------ |
| Trade limits   | `MIN_TRADE_AMOUNT`                                                 | 1 USDT (`1_000_000`)                                                               | Locked                         |
|                | Full-exit exemption                                                | Selling 100% of one outcome balance ignores `MIN_TRADE_AMOUNT`                     | Locked                         |
|                | `MAX_POSITION_MULT_BPS`                                            | `15_000` (maxPosition ≤ 1.5 × seed)                                                | OD-5                           |
| Fees           | `FEE_MIN_BPS` → `FEE_MAX_BPS`                                      | 100 → 300 (1% → 3%), same rate for buys and sells                                  | Locked range; ramp driver OD-3 |
|                | Opening fee (price markets)                                        | 250 → 100 bps linear decay over `OPENING_FEE_DURATION = 120 s`                     | Locked                         |
| Seeding        | `MIN_SEED`                                                         | 30 USDT (lean price-market seed)                                                   | Locked                         |
|                | Probability bounds, lean seed (< `DEEP_SEED_THRESHOLD`)            | each used outcome ∈ [15%, 85%]                                                     | OD-6                           |
|                | Probability bounds, deep seed (≥ `DEEP_SEED_THRESHOLD` = 100 USDT) | each used outcome ∈ [10%, 90%]                                                     | OD-6                           |
|                | `R_MIN`                                                            | every post-seed reserve ≥ 5 USDT (`5_000_000`)                                     | Locked                         |
| TWAP           | `CHECKPOINT_INTERVAL`                                              | 120 s                                                                              | Locked                         |
|                | `RING_SIZE`                                                        | 64 checkpoints (binary 2/slot = 32 slots; multi 1/slot = 64 slots)                 | Locked                         |
|                | `twapWindow` bounds                                                | [600 s, 7_200 s]. Defaults: 1h market 1_800, 4h market 3_600, trend 7_200          | Locked bounds; defaults OD-8   |
| Timeouts       | `PAUSE_EXPIRY`                                                     | 72 h                                                                               | Locked                         |
|                | `ARBITER_TIMEOUT`                                                  | 7 days                                                                             | Locked                         |
|                | `RAPID_VOID_WINDOW`                                                | 6 h (VOID proposal on a `Paused` market)                                           | Locked                         |
|                | `disputeWindow` (trend)                                            | key field ∈ [6 h, 72 h], default 24 h                                              | OD-2                           |
|                | `sourceTimeout`                                                    | key field ∈ [12 h, 7 d]. Price default 24 h, trend default 72 h                    | Locked bounds                  |
|                | `FALLBACK_PROPOSE_DELAY`                                           | `sourceTimeout / 2` after `estimatedEndTime`                                       | OD-9                           |
|                | `MAX_MARKET_DURATION`                                              | 365 days                                                                           | Locked (bit-width bound)       |
| Bonds          | `BOND_BPS`, `BOND_FLOOR`, `BOND_CAP`                               | 1% (`100 bps`), 10 USDT, 250 USDT                                                  | OD-7                           |
|                | `PROPOSER_REWARD_TARGET`                                           | 2 USDT (trend), 0 (price)                                                          | OD-7                           |
| Vault          | `LEAK_WINDOW`                                                      | 7 days                                                                             | Locked                         |
|                | `maxOutflowPerWindow`                                              | governance-set; recommended 25% of Active Float                                    | OD-10                          |
|                | `maxSeedPerMarket`                                                 | governance-set; must be ≤ `type(uint40).max`                                       | Locked bound                   |
| Price schedule | 1h market                                                          | start on the hour; `cutoff = start + 55 min`; `end = start + 60 min`               | OD-8                           |
|                | 4h market                                                          | start at 00/04/08/12/16/20 UTC; `cutoff = start + 3 h 45 min`; `end = start + 4 h` | OD-8                           |

---

## 2. Notation

- `N` = number of outcomes (2 in `BinaryEngine`, 3–5 in `MultiEngine`). Outcome `i` has pool reserve `rᵢ`.
- `k = ∏ rᵢ` is the FPMM invariant. A trade with zero fee keeps `∏ rᵢ` constant, and rounding can only increase it.
- `C` = market `collateral`, `F` = `feeAcc`, `vᵢ` = `vaultShares[i]`, `uᵢ` = Σ of all traders' shares of outcome `i`.

**Complete-set conservation (holds after every operation, enforced by INV-2):**

$$
\forall i:\quad r_i + v_i + u_i = C
$$

Each unit of collateral mints exactly one share of **every** outcome, and redeeming burns one of every outcome. This identity is the basis of both settlement-solvency proofs (§6).

**Spot price** (FPMM marginal price):

$$
P_i = \frac{\prod_{j \ne i} r_j}{\sum_{m=1}^{N} \prod_{j \ne m} r_j}\qquad\text{binary: } P_0 = \frac{r_1}{r_0 + r_1}
$$

Implementation computes `Pᵢ = mulDiv(∏_{j≠i} r_j, PRICE_SCALE, Σ_m ∏_{j≠m} r_j)` for `i < N−1` (each product of at most 4 × 48-bit values fits in 192 bits). The last price is `P_{N−1} = PRICE_SCALE − Σ_{i<N−1} Pᵢ`, so prices sum to exactly `PRICE_SCALE`.

---

## 3. FPMM Trading Math

### 3.1 Fee

```text
feeBps = max(dynamicFeeBps(t), openingFeeBps(t))           // §5
fee    = ceilDiv(amount * feeBps, BPS)
```

### 3.2 Buy (N ∈ [2, 5]), collateral in → shares out

Input `a` (gross units, `a ≥ MIN_TRADE_AMOUNT`):

1. `fee = ceilDiv(a · feeBps, BPS)`, `x = a − fee`.
2. Mint `x` complete sets into the pool: `r_j ← r_j + x` for every `j`.
3. Restore the invariant by removing outcome `i`:

$$
r_i' = \left\lceil r_i \prod_{j \ne i} \frac{r_j}{r_j + x} \right\rceil \qquad \text{shares}_{out} = r_i + x - r_i'
$$

Implementation: `newR = r_i; for j ≠ i: newR = mulDivUp(newR, r_j, r_j + x)`. Rounding up each factor keeps `r_i'` at or above the exact value, so the pool never loses to rounding and no 240-bit product is needed.
4. State: `C += x`, `F += fee`, reserves updated, `position.shares[i] += sharesOut`, `netCostBasis += a`.
5. Require `sharesOut ≥ minSharesOut` and `netCostBasis_new ≤ key.maxPosition`.

Conservation check: for `i`, `r_i' + u_i' = (r_i + x − out) + (u_i + out) = r_i + u_i + x`. For `j ≠ i`, `r_j + x`. Both sides gain `x`, matching `C += x`. ✓

### 3.3 Binary sell, shares in → collateral out (closed-form quadratic)

The trader returns `s` shares of outcome `i`. The pool burns `c` complete sets. The other outcome is `j`. The invariant requires:

$$
(r_i + s - c)(r_j - c) = r_i r_j \;\Longrightarrow\; c^2 - (r_i + r_j + s)\,c + s\,r_j = 0
$$

$$
c = \left\lfloor \frac{B - \lceil\sqrt{B^2 - 4 s r_j}\,\rceil}{2} \right\rfloor,\qquad B = r_i + r_j + s
$$

- Taking the smaller root keeps `c < r_j`. Rounding the square root **up** rounds `c` **down** (pool-favourable).
- Post-condition assertion: `(r_i + s − c)(r_j − c) ≥ r_i r_j`. If it fails, decrement `c` by 1, at most once.
- `fee = ceilDiv(c · feeBps, BPS)`, `net = c − fee`. Require `net ≥ minCollateralOut`, and require `net ≥ MIN_TRADE_AMOUNT` unless this is a full exit.
- State: `r_i ← r_i + s − c`, `r_j ← r_j − c`, `C −= c`, `F += fee`, `shares[i] −= s`, `netCostBasis ← netCostBasis ⊖ net` (saturating at 0).

### 3.4 Multi-outcome sell: Verify-Don't-Compute

For `N ≥ 3` there is no closed form. Define the monotone function, increasing in `c` on `[0, min_{j≠i} r_j)`:

$$
f(c) = k - (r_i + s - c)\prod_{j \ne i}(r_j - c)
$$

The correct gross output is the **largest** `c` with `f(c) ≤ 0`, i.e. the largest burn that keeps the invariant at or above `k`.

**On-chain verification (O(1), ~85% cheaper than solving):**

```text
accept hint h  iff  h > 0  and  f(h) ≤ 0  and  ( h + 1 ≥ min_{j≠i} r_j  or  f(h + 1) > 0 )
```

- Products: `(r_i + s) < 2^49` times four factors `< 2^48` gives `< 2^241`, which fits in `uint256`. This is the overflow headroom that 6-decimal scaling buys (INV-5).
- If the hint is rejected (stale after another trade, tampered, or zero), run **bounded bisection** on `[0, min(s, min_{j≠i} r_j − 1)]` for at most 48 iterations (the `uint48` bit width). Bisection returns the same largest `c`, so a bad hint can cost the trader gas but never value. If bisection does not converge, revert with `SolverNoConvergence` (unreachable in practice; covered by fuzzing).
- Fee, slippage, minimum-trade and state updates are the same as §3.3, with every `j ≠ i` reduced by `c`.

**Off-chain hint generation (`/quote`):** Newton–Raphson on `f` from the fresh-RPC reserves, followed by an integer search to the exact boundary, so the hint passes the on-chain check at the quoted block.

### 3.5 Position limits and cost basis

- `netCostBasis` (uint40) = Σ gross buys − Σ net sell proceeds, with saturating subtraction. Redemptions delete the whole slot.
- Buys require `netCostBasis + a ≤ key.maxPosition`. Sells, redemptions and full exits are never limited.
- `maxPosition` is **proportional to seed**: the Keeper/Curator sets `maxPosition ≤ seed × MAX_POSITION_MULT_BPS / BPS` (for example seed 60 USDT → maxPosition 90 USDT). This bounds how far one trader can push a pool relative to the Vault's exposure.
- Selling at a profit drives `netCostBasis` to 0 rather than underflowing (INV-7, stress test #7). That trader then has fresh buy headroom. This is accepted by design: the cap limits **capital at risk**, not lifetime volume.

---

## 4. Unbalanced Probability Seeding

Given `seed S` and the target distribution `pᵢ = initialProbBps[i] / BPS` from the `MarketKey`:

1. Mint `S` complete sets, so `C = S` and each outcome has `S` shares.
2. Because an FPMM price is proportional to `1/rᵢ`, the pool keeps

$$
r_i = \left\lfloor S \cdot \frac{p_{\min}}{p_i} \right\rfloor \quad (p_{\min} = \min_j p_j)
$$

The least likely outcome keeps all `S` shares in the pool.
3. The rest become Vault-owned shares: `vᵢ = S − rᵢ`. Conservation `rᵢ + vᵢ = S = C` holds with `uᵢ = 0`.
4. Resulting spot price: `Pᵢ = (1/rᵢ)/Σ(1/r_j) = pᵢ` (up to floor rounding).

**Depth validation (at launch):**

- Every used `pᵢ` must lie inside the lean or deep bound (§1), depending on `S`.
- `min_i rᵢ ≥ R_MIN` (5 USDT).

Worked examples:

| Market       | S   | p               | Reserves r       | vaultShares v | Valid?                   |
| ------------ | --- | --------------- | ---------------- | ------------- | ------------------------ |
| BTC 1h       | 30  | (50%, 50%)      | (30, 30)         | (0, 0)        | ✅                       |
| Binary trend | 30  | (85%, 15%)      | (5.29, 30)       | (24.71, 0)    | ✅ (5.29 ≥ R_MIN)        |
| Binary trend | 30  | (90%, 10%)      | —                | —             | ❌ lean bound is 85%     |
| Multi-3      | 100 | (80%, 10%, 10%) | (12.5, 100, 100) | (87.5, 0, 0)  | ✅ (deep bounds)         |
| Multi-3      | 30  | (80%, 10%, 10%) | —                | —             | ❌ lean bound is 15% min |

Bounds and `R_MIN` together scale with depth: a lean 30 USDT seed sits just above `R_MIN` at the 85% edge, while extreme distributions need a deeper seed.

**Vault P&L for one market** (settled at sweep):

- Final with winner `w`: Vault receives `r_w + v_w + F − reward`. Its maximum loss is `S`, which happens when `r_w + v_w = 0` and `F = reward`. INV-10 requires `loss ≤ key.seed`.
- Void: Vault receives `Σᵢ floor((rᵢ + vᵢ)·TWAPᵢ) + F − reward`.

---

## 5. Dynamic and Opening Fees

**Dynamic fee (OD-3 recommended form):** linear in elapsed trading time, identical for buys and sells ("symmetric"), so buy/sell round trips cannot exploit fee asymmetry:

$$
\text{dynamicFeeBps}(t) = 100 + \left\lfloor 200 \cdot \frac{\min(t, t_c) - t_s}{t_c - t_s} \right\rfloor
$$

where `t_s = startTime` and `t_c = cutoffTime`. The rationale is that informational edge against the Vault grows as resolution nears, so late flow pays more toward the LP.

**Opening fee (price markets only)** neutralises launch-second arbitrage between centralized-exchange spot and the Chainlink `startPrice` (stress test #11):

$$
\text{openingFeeBps}(t) = \begin{cases} 250 - \left\lfloor 150 \cdot \frac{t - t_s}{120} \right\rfloor & t - t_s < 120\text{ s} \cr 0 & \text{otherwise}\end{cases}
$$

Effective rate: `max(dynamicFeeBps, openingFeeBps)`. All fee amounts use `ceilDiv`, so a 1-unit trade can never be fee-free (stress test #1).

---

## 6. N−1 Packed TWAP and Void Settlement

### 6.1 Accumulation (lazy, on every trade)

Before applying a trade at time `t` (stored as offset `t − startTime`):

$$
\text{cum}_i \mathrel{+}= P_i^{\text{pre}} \cdot (t - t_{\text{last}})\quad \text{for } i < N-1;\qquad t_{\text{last}} \leftarrow t
$$

- Only `N − 1` accumulators are stored (binary: 1 `uint96`; multi: 4 `uint56`). Bit-width check: `PRICE_SCALE · MAX_MARKET_DURATION = 1e9 × 31.536e6 ≈ 3.2e16 < 2^56 ≈ 7.2e16`. ✓
- Checkpoint rule: if `t − lastCkpt ≥ CHECKPOINT_INTERVAL`, write `(offset, cum[0..N−2])` at `ringHead`, advance `ringHead mod 64`, and increment `ringCount` (saturating at 64). The launch writes checkpoint `(0, 0)`.
- Since checkpoints are at least 120 s apart, 64 checkpoints always span at least `63 × 120 = 7_560 s > MAX_TWAP_WINDOW (7_200 s)`. The checkpoint needed for any legal window is therefore never overwritten.

### 6.2 Virtual stop time

$$
t_{\text{stop}} = \min(\text{block.timestamp},\ \text{cutoffTime},\ \text{pauseTime} \text{ if paused})
$$

No trade can happen after `t_stop`, so `t_last ≤ t_stop` always holds. The cumulative value at `t_stop` is then exact:

$$
\text{cum}_i(t_{\text{stop}}) = \text{cum}_i + P_i^{\text{current}} \cdot (t_{\text{stop}} - t_{\text{last}})
$$

Calling `voidIf*` 3 or 7 days after cutoff yields the **same** TWAP as calling it at cutoff (INV-3, stress test #9).

### 6.3 Window lookup

1. `t_target = t_stop − twapWindow`.
2. Binary-search the ring for the newest checkpoint with `offset ≤ t_target`. If `t_target < 0` (young market), use checkpoint `(0, 0)`.
3. `W_eff = t_stop − ckpt.offset ≥ twapWindow`. If `W_eff == 0` (paused in the launch second), the TWAP equals `initialProbBps` scaled to `PRICE_SCALE`.

$$
\text{TWAP}_i = \left\lfloor \frac{\text{cum}_i(t_{\text{stop}}) - \text{ckpt.cum}_i}{W_{\text{eff}}} \right\rfloor \ (i < N-1),\qquad \text{TWAP}_{N-1} = P_{\text{scale}} - \sum_{i<N-1}\text{TWAP}_i
$$

where $P_{\text{scale}} =$ `PRICE_SCALE`. The effective window can extend past `twapWindow` by idle periods with no checkpoint. During those periods the price was constant, and a longer window only increases manipulation resistance.

On transition to `Void`, the TWAPs are computed once and **frozen**: the accumulator slot is overwritten (binary `twap0 uint32`; multi `4 × uint32`).

### 6.4 Void payout and formal solvency proof

Trader payout: `payout = Σᵢ ⌊ sharesᵢ · TWAPᵢ / PRICE_SCALE ⌋`. Vault sweep: `Σᵢ ⌊(rᵢ + vᵢ)·TWAPᵢ / PRICE_SCALE⌋`.

**Theorem (Void solvency).** Total Void payouts never exceed `C`.

**Proof.** By conservation, for every `i` the total claims on outcome `i` are `rᵢ + vᵢ + uᵢ = C`. The exact (unrounded) total value is

$$
\sum_i (r_i + v_i + u_i)\frac{\text{TWAP}_i}{P_{\text{scale}}} = C \cdot \frac{\sum_i \text{TWAP}_i}{P_{\text{scale}}} = C
$$

because `Σ TWAPᵢ = PRICE_SCALE` exactly (§6.3). Every individual payout is a floor of its exact share. A sum of floors is at most the floor of the sum, so the total paid is ≤ `C`. The difference is rounding dust (< N units per claimant) that stays in `collateral` permanently. ∎

**Anti-front-running (INV-4).** A trader who moves spot price by `ΔP` one block (≈3 s) before `pause()` shifts the TWAP by at most `ΔP · 3 / twapWindow` (≈ 0.17% of `ΔP` for a 30-min window). They paid the spot price plus fees on entry and redeem at ≈ the pre-attack TWAP, so their expected profit is negative. Guardian `pause()` goes through private RPC (see [operations](../operations/keeper-resolver-guardian.md)), so the pause cannot be seen in the public mempool and front-run.

### 6.5 Final settlement solvency

On `Final(w)`: traders redeem `u_w` in total, and the Vault takes `r_w + v_w`. Sum = `C`. ✓ Fees `F` are tracked separately from `C` and are never used for redemptions.

---

## 7. Bonds, Proposer Reward and Disputes

Applies to trend markets. Price markets resolve permissionlessly from Chainlink with no bond.

**Bond size** (snapshotted into `Resolution.bond` at proposal; amended 2026-12-02 to match implemented `BinaryEngine._computeBond`):

$$
\text{bond} = \text{clamp}\big(\max(\lfloor C \cdot B_{\text{bps}} / \text{BPS} \rfloor,\ F),\ B_{\text{floor}},\ B_{\text{cap}}\big)
$$

where $B_{\text{bps}} =$ `BOND_BPS`, $B_{\text{floor}} =$ `BOND_FLOOR`, and $B_{\text{cap}} =$ `BOND_CAP`.

- The proposer locks `bond` from `bondFree` into `bondLocked`. The disputer locks the **same** amount. If their `bondFree` is short, the shortfall is pulled via ERC-20.
- Exactly one dispute round. A second `dispute` reverts with `AlreadyDisputed` (stress test #14).

**Solvency-capped proposer reward (fallback-safe):**

$$
\text{reward} = \min(R_{\text{target}},\ F)
$$

where $R_{\text{target}} =$ `PROPOSER_REWARD_TARGET`. The reward is paid **only from `feeAcc`**, never from `collateral`. On a zero-volume market (`F = 0`) it pays 0, returns the bond and does not revert (stress test #8, INV-2). The same rule covers fallback proposers who step in after `FALLBACK_PROPOSE_DELAY`.

**Bond settlement:**

| Path                                   | Proposer                        | Disputer                        | Reward      |
| -------------------------------------- | ------------------------------- | ------------------------------- | ----------- |
| Undisputed → finalize                  | bond unlocked                   | —                               | to proposer |
| Disputed, `ruling == proposedOutcome`  | bond unlocked + disputer's bond | loses bond                      | to proposer |
| Disputed, `ruling ≠ proposedOutcome`   | loses bond                      | bond unlocked + proposer's bond | to disputer |
| Disputed, arbiter timeout (7 d) → Void | bond unlocked                   | bond unlocked                   | none        |

All bond credits land in `bondFree` (0 transfers). Withdrawals go through `withdrawBond`, which is an exit path with no registry and no role check.

---

## 8. Vault, Leaky Bucket and Active Float

### 8.1 O(1) Leaky Bucket (1 slot)

On every Vault debit (`launchMarket` seed, `withdrawVault`) and credit (sweep return):

$$
L \leftarrow L \ominus \left\lfloor \frac{M \cdot (t - t_{\text{leak}})}{W_{\text{leak}}} \right\rfloor,\quad t_{\text{leak}} \leftarrow t
$$

- Debit `d`: require `L + d ≤ M`, then `L += d`.
- Credit `c` (sweep): `L ← L ⊖ c`.

where `L = bucketLevel`, `M = maxOutflowPerWindow`, $W_{\text{leak}} =$ `LEAK_WINDOW`, and `⊖` is saturating subtraction.

**Why net, not gross.** Hourly price markets recycle the same 30 USDT about 168 times a week. Counting gross debits would cap launches at `M / seed` per week, while counting net drawdown caps what the breaker exists to cap: Vault depletion through losses or withdrawals. INV-10 is stated on net debits.

### 8.2 Active Float working-capital model

$$
\text{Float}_{\text{active}} = \sum_{\text{type } t} \text{seed}_t \cdot \left\lceil \frac{\text{lifetime}_t}{\text{cadence}_t} \right\rceil
$$

Lifetime runs from launch to sweep.

| Type                         | Seed | Cadence | Lifetime    | Concurrent | Float          |
| ---------------------------- | ---- | ------- | ----------- | ---------- | -------------- |
| BTC 1h                       | 30   | 1 h     | ≈ 1 h 5 min | 2          | 60             |
| BTC 4h                       | 30   | 4 h     | ≈ 4 h 5 min | 2          | 60             |
| Trend (e.g. 10 live markets) | 100  | —       | days        | 10         | 1_000          |
| **Total**                    |      |         |             |            | **1_120 USDT** |

Recommendations (OD-10): `vaultBalance ≥ 2 × Float_active`, `maxSeedPerMarket` = largest planned trend seed, and `maxOutflowPerWindow ≈ 25%` of total float. Worst-case loss per market is bounded by its seed, so worst-case weekly loss is bounded by `M`.

### 8.3 Gas economics

Keeper cost per market ≈ `(launch_gas + resolve_gas) × gasPrice × nativeTokenPrice`. At the V5.0 reference of 0.05 gwei and the batch targets (~45k launch + ~45k resolve), one binary price market costs ≈ 90k gas ≈ 4.5 × 10⁻⁶ native token. See the gas target table in [smart-contracts-spec.md §13](./smart-contracts-spec.md#13-gas-engineering-rules). The ADR-001 baseline of ~Rp50–70 per binary market comes from these targets.

---

## 9. Reference Test Vectors (to be generated)

The Foundry suite must include a pure-Solidity reference model and a TypeScript model (used by `/quote`) that agree bit-for-bit on:

1. Buy and sell round trips at `(r0, r1) = (30e6, 30e6)` with 1, 10 and 45 USDT.
2. Multi-5 sells with valid, stale (+1 / −1) and zero hints.
3. TWAP freeze at `t_stop` with pause at `startTime`, `startTime + 1`, `cutoffTime − 1`, and void calls 7 days later.
4. Seeding edge cases from §4.

These vectors live in `contract/test/vectors/*.json` and are consumed by both `forge test` and `bun test` in `app/`.

---

## 10. Solana Phase 2 Settlement & Bond Accounting (`program/`)

On branch `solana/full-port`, `agentic_market` (`Anchor 1.2.2`, native 6-decimal SPL USDC, Pyth Pull Oracle) mirrors the V5.0 settlement economics cleanly while replacing EVM Chainlink calls and internal `bondFree` balances with SPL token CPIs and `PriceRing` checkpoints:

- **`PriceRing` Oracle Ring Buffer:** `Config.keeper` calls `post_price_checkpoint` (~120s cadence) storing `(timestamp, price, expo)` in a 64-entry circular PDA (`seeds = ["price_ring", feed_id]`). `propose_outcome` on `Price1h`/`Price4h` locates adjacent checkpoints bracketing `market.end_time` (`prev.timestamp <= end_time < next.timestamp`), enforces `end_time - prev.timestamp <= 2 * price_heartbeat_secs`, and enforces `prev.price >= start_price ? UP : DOWN`.
- **Bonds & Arbiter Slashing:** Both Proposal and Dispute bonds compute identically as `clamp(max(10 USDC, 1% * total_volume), 10, 250)` USDC via `transfer_checked` into the PDA vault (`Config.bond_balance`). In `arbitrate`, unless `refund_both_bonds = true`, the loser bond splits `50%` to the winner and `50%` to `Config.vault_balance`.
- **Fallback Reward & Cost-Basis Void:** Past `end_time + 12h` (or `pause_time + 12h` for paused `VOID`), any signer may propose and earn `min(fees_collected, max(5% * fees_collected, 2 USDC))` on `finalize_and_sweep` (paying `0` cleanly when `fees_collected == 0`). `redeem` pays `Final` winners `1:1` and `redeem_void` refunds `Position.net_cost_basis` with zero fees (`void_pool = min(total_net_cost_basis, collateral + net_fees)`).
- **Liveness Timeouts:** `finalize_and_sweep` unlocks permissionless `Void` (refunding both bonds cleanly) at `dispute_time + 7 days` (Arbiter dead-man switch) and at `pause_time + 72h` (per-market pause expiry), while `Config::is_globally_paused(now)` auto-expires global pause after `72h`.
