# Open Decisions Register (Pre-Implementation Sign-Off)

> **Purpose:** Tracks every protocol parameter, design trade-off, or operational constant that requires explicit Operator sign-off before locking `contract/` implementation and mainnet deployment. This register supersedes the unarchived V5.0 §16 checklist referenced during bootstrap.
>
> **Status Legend:** `Pending` (awaiting Operator decision) · `Approved` (locked for implementation) · `Deferred` (post-V1).

---

## Summary Table

| ID        | Topic                                                                                 | Recommended Default (Used in Specs)                                                                                                                                                                                                       | Impact if Changed                                                                                                                                                | Status    |
| --------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| **OD-1**  | Chainlink Data Feeds vs. Data Streams for 1h/4h BTC markets + live proxy verification | Use Chainlink **Data Feeds** (`AggregatorV3Interface` 2-call bracketing + `phaseId + 1` rollover) per V5.0; verify exact BSC mainnet/testnet proxy address, decimals, and heartbeat from Chainlink's official address page before deploy. | Switching to Chainlink Data Streams changes `BinaryEngine` settlement to pull-based signed report verification (higher keeper complexity, lower oracle latency). | `Pending` |
| **OD-2**  | Trend market `disputeWindow` bounds & default                                         | Key bounds `[6h, 72h]`, default `24h` (normal trend proposal); `RAPID_VOID_WINDOW = 6h` for `Paused` VOID proposals.                                                                                                                      | Shorter windows speed up capital recycling (`Active Float`) but give disputers less time to catch bad proposals.                                                 | `Pending` |
| **OD-3**  | Dynamic fee (`1% → 3%`) ramp driver                                                   | **Time-based linear ramp** from `startTime` (`100 bps`) to `cutoffTime` (`300 bps`), symmetric on buy and sell.                                                                                                                           | Alternative: price-extremity ramp or hybrid time+skew curve. Must be locked before `FeeLib.sol` and `/quote` are written.                                        | `Pending` |
| **OD-4**  | Price market exact tie rule (`endPrice == startPrice`)                                | Resolves to **`NO / DOWN`** (`a > startPrice` is `UP`; `a <= startPrice` is `DOWN`).                                                                                                                                                      | Alternative: resolve ties to `Void` (TWAP). `<=` to `DOWN` is simpler and matches standard binary "strictly above" phrasing.                                     | `Pending` |
| **OD-5**  | `MAX_POSITION_MULT_BPS` (proportional `maxPosition` cap)                              | `15_000` (`maxPosition <= 1.5 × seed`; e.g., `60 USDT` seed → `90 USDT` max position).                                                                                                                                                    | Higher multiplier allows larger whale positions per market; lower multiplier bounds single-trader price impact.                                                  | `Pending` |
| **OD-6**  | Adaptive seed depth threshold & probability bounds                                    | `DEEP_SEED_THRESHOLD = 100 USDT`. Lean seed (`< 100 USDT`): `[15%, 85%]`; Deep seed (`>= 100 USDT`): `[10%, 90%]`; hard floor `R_MIN = 5 USDT`.                                                                                           | Controls how extreme an initial trend probability vector can be without collapsing pool depth.                                                                   | `Pending` |
| **OD-7**  | Bond sizing formula & `PROPOSER_REWARD_TARGET`                                        | `bond = clamp(ceil(C × 2%), 10 USDT, 500 USDT)`; `PROPOSER_REWARD_TARGET = 2 USDT` (capped by `feeAcc`).                                                                                                                                  | Affects economic security of trend proposals and incentive for fallback proposers.                                                                               | `Pending` |
| **OD-8**  | Price market cutoff offsets & default `twapWindow`                                    | BTC 1h: cutoff `55m`, `twapWindow = 1800s` (30m). BTC 4h: cutoff `3h45m`, `twapWindow = 3600s` (60m). Trend: `twapWindow = 7200s` (2h).                                                                                                   | Shorter cutoff gap increases last-minute oracle latency arbitrage; longer `twapWindow` strengthens anti-front-run protection.                                    | `Pending` |
| **OD-9**  | `FALLBACK_PROPOSE_DELAY`                                                              | `sourceTimeout / 2` after `estimatedEndTime` (e.g., 36h on a 72h trend `sourceTimeout`).                                                                                                                                                  | Determines how quickly permissionless proposers can step in if the primary AI Resolver goes offline.                                                             | `Pending` |
| **OD-10** | Initial Vault Active Float, `maxOutflowPerWindow` & `maxSeedPerMarket`                | `vaultBalance >= 2 × Active Float` (~`2_240 USDT` for baseline schedule), `maxOutflowPerWindow = 25%` of total float, `maxSeedPerMarket = 500 USDT`.                                                                                      | Governance-adjustable after deployment via `setVaultLimits()`, but initial deploy values must be set for testnet/mainnet scripts.                                | `Pending` |
| **OD-11** | Deployment sequencing & Phase 0 Governance                                            | **Binary-First V1** (`BinaryEngine` + `AdapterRegistry` first, `MultiEngine` after fuzzing/audit); Phase 0 Operator EOA transitioning to 2-of-3 Multisig + 48h `TimelockController`.                                                      | Deploying both engines simultaneously increases initial audit scope; Binary-First reduces time-to-testnet.                                                       | `Pending` |

---

## Detailed Notes on High-Impact Decisions

### OD-1: Chainlink Data Feeds vs. Data Streams

- **Context:** Chainlink's official guidance recommends **Data Streams** for short-duration up/down prediction markets because Data Feeds update on heartbeat/deviation thresholds rather than sub-second timestamps.
- **V5.0 Trade-Off:** V5.0 deliberately uses **Data Feeds** (`AggregatorV3Interface`) with deterministic 2-call historical bracketing (`updatedAt(r) <= endTime < updatedAt(r_next)`) and a `2.5% → 1%` 2-minute opening fee plus `5m` / `15m` pre-end cutoffs to keep settlement 100% permissionless, low-gas, and free of paid off-chain Data Streams subscription dependencies.
- **Action Required:** Confirm staying on Data Feeds for V1, and copy the verified BSC Mainnet (`56`) and BSC Testnet (`97`) BTC/USD proxy addresses, decimals, and heartbeats directly from `https://docs.chain.link/data-feeds/price-feeds/addresses.md` into deployment config.

### OD-3: Dynamic Fee Driver

- **Options:**
  1. **Time-linear (`100 → 300 bps`, recommended):** Deterministic, cheap (~200 gas), zero dependency on reserve ratios, symmetric on buy/sell.
  2. **Price-skew / inventory-based:** Raises fees near `0.05` / `0.95` extremes, but adds math complexity and can penalize liquidity-restoring trades.
- **Action Required:** Confirm Option 1 (time-linear) before implementing `FeeLib.sol`.

### OD-11: Phase 0 Governance & Binary-First Rollout

- **Context:** ADR-001 notes an optional Binary-First V1 launch to narrow initial audit surface.
- **Action Required:** Confirm whether `contract/` Sprint 1 ships `BinaryEngine` + `AdapterRegistry` to BSC Testnet (`97`) before implementing `MultiEngine`, or both together.
