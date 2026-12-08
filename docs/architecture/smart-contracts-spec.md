# Smart Contracts Specification (V5.0)

> **Status:** Implementation blueprint. Contains no implementation code.
> **Scope:** `contract/` — `EngineBase` (abstract), `BinaryEngine`, `MultiEngine`, `AdapterRegistry`, and the libraries they share.
> **Companion docs:** [economics-and-amm.md](./economics-and-amm.md) (all math), [system-overview.md](./system-overview.md) (actors and lifecycle), [invariants-and-audit-matrix.md](../security/invariants-and-audit-matrix.md) (release gates), [open-decisions.md](./open-decisions.md) (values that still need sign-off, tagged `OD-n` in this document).

---

## 1. Design Principles (Non-Negotiable)

| #   | Principle                     | Consequence in code                                                                                                                                                                                                                        |
| --- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | **Dual immutable singletons** | Two deployed engines. No proxy, no `delegatecall`, no `selfdestruct`, no `CREATE`/`CREATE2` per market, no Router.                                                                                                                         |
| P2  | **Commit-to-ID**              | Static market parameters live only in the `MarketKey` calldata struct. Storage is keyed by `marketId = keccak256(abi.encode(key))`.                                                                                                        |
| P3  | **6-decimal internal units**  | All internal amounts are `units` (`1 USDT = 1e6 units`). ERC-20 boundary: `wei = units * 1e12`, exact in both directions.                                                                                                                  |
| P4  | **Single-slot bit-packing**   | Binary pool = 1 slot. Binary or multi-5 position = 1 slot. Vault + Leaky Bucket = 1 slot. Per-account balances = 1 slot.                                                                                                                   |
| P5  | **Internal ledgers**          | Vault float, bonds and optional trader balances are internal mappings. Launch, seed, resolve and sweep make **0 ERC-20 transfers**.                                                                                                        |
| P6  | **Unstoppable exits**         | `AdapterRegistry` is called **only** from `buy()`. No exit path reads any admin-controlled gate. There is no `unpause()`.                                                                                                                  |
| P7  | **Non-transferable shares**   | Shares exist only in `positions[marketId][trader]`. There are no transfer, approve or `ERC1155` hooks.                                                                                                                                     |
| P8  | **Absolute liveness**         | Every non-terminal state has a permissionless timeout path to `Final` or `Void`.                                                                                                                                                           |
| P9  | **EVM primitives**            | Solidity `^0.8.28`, `via_ir = true`, `optimizer_runs = 1_000_000`, EIP-1153 `ReentrancyGuardTransient`, Solady `FixedPointMathLib` + `SafeTransferLib`, custom errors only, `calldata` structs, `delete` on redemption (EIP-3529 refunds). |

---

## 2. Contract Topology

```mermaid
classDiagram
    class EngineBase {
        <<abstract>>
        +USDT : immutable
        +ADAPTER_REGISTRY : immutable
        vault : VaultState
        accounts : mapping address to AccountState
        resolutions : mapping marketId to Resolution
        disputes : mapping marketId to Dispute
        +deposit() +withdraw()
        +depositBond() +withdrawBond()
        +fundVault() +withdrawVault()
        +propose() +dispute() +arbitrate()
        +finalizeAndSweep() +voidIf...()
    }
    class BinaryEngine {
        +BTC_USD_FEED : immutable
        pools : mapping marketId to BinaryPool
        twap : mapping marketId to BinaryTwap
        ring : mapping marketId to uint256[32]
        positions : mapping marketId to mapping address to BinaryPosition
        +launchMarket() +launchMarketBatch()
        +buy() +sell()
        +resolveAndSweep() +batchResolveAndSweep()
        +redeem() +redeemVoid() +redeemBatch()
    }
    class MultiEngine {
        poolsA : mapping marketId to MultiPoolA
        poolsB : mapping marketId to MultiPoolB
        twapCum : mapping marketId to MultiTwapCum
        cold : mapping marketId to MultiCold
        ring : mapping marketId to uint256[64]
        positions : mapping marketId to mapping address to MultiPosition
        +launchMarket() +launchMarketBatch()
        +buy() +sell(hintCollateralOut)
        +redeem() +redeemVoid() +redeemBatch()
    }
    class AdapterRegistry {
        +isVerified(address) bool
        +scheduleAdapter() +executeAdapter()
        48h timelock
    }
    EngineBase <|-- BinaryEngine
    EngineBase <|-- MultiEngine
    BinaryEngine ..> AdapterRegistry : buy() only
    MultiEngine ..> AdapterRegistry : buy() only
    BinaryEngine ..> ChainlinkBTCUSD : launch and resolve
```

**Why `EngineBase` exists.** ADR-001 places the single-round dispute module in `MultiEngine`, but binary **trend** markets in `BinaryEngine` also need propose/dispute/arbitrate. The shared lifecycle code (ledgers, roles, resolution, timeouts) therefore lives in an abstract `EngineBase`. It is compiled into both engines and never deployed on its own, so there is still no `delegatecall`.

### Planned source layout

```text
contract/contracts/
├── EngineBase.sol              # abstract: ledgers, roles, resolution, timeouts, sweep
├── BinaryEngine.sol            # N = 2 pools, Chainlink price markets, binary trend markets
├── MultiEngine.sol             # N ∈ [3, 5] pools, hint-verified sell
├── AdapterRegistry.sol         # timelocked Agent ID adapter set
├── interfaces/                 # IBinaryEngine, IMultiEngine, IAdapterRegistry, IAgentIdAdapter
├── libraries/
│   ├── MarketKeyLib.sol        # hashing + static validation of MarketKey
│   ├── PackedPool.sol          # bit-packing helpers for pools/positions
│   ├── FpmmMath.sol            # buy, binary sell quadratic, multi sell verifier + bisection
│   ├── TwapRing.sol            # N-1 lazy ring buffer, virtual stop time
│   ├── FeeLib.sol              # dynamic + opening fee, ceilDiv
│   ├── LeakyBucket.sol         # O(1) outflow limiter
│   └── ChainlinkRoundLib.sol   # 2-call bracketing + phase rollover
└── errors/Errors.sol           # shared custom errors
```

---

## 3. Units, Scaling and Constants

| Name               | Value       | Notes                                                                           |
| ------------------ | ----------- | ------------------------------------------------------------------------------- |
| `UNIT`             | `1e6`       | 1 USDT in internal units                                                        |
| `WEI_PER_UNIT`     | `1e12`      | BSC USDT has 18 decimals. Read `decimals()` once at deploy and require `== 18`. |
| `PRICE_SCALE`      | `1e9`       | Fixed-point scale for spot prices, TWAP accumulators and frozen TWAPs           |
| `BPS`              | `10_000`    | Basis-point denominator                                                         |
| `MIN_TRADE_AMOUNT` | `1_000_000` | 1 USDT. Full exits are exempt.                                                  |
| `VOID_OUTCOME`     | `255`       | Sentinel outcome index for "propose / rule Void"                                |
| `MAX_OUTCOMES`     | `5`         | `MultiEngine` upper bound. Binary is always 2.                                  |

**Boundary conversion rules**

- Inbound: `units` is the caller argument. The engine pulls exactly `units * 1e12` wei with `SafeTransferLib.safeTransferFrom`. Callers never pass wei, so no remainder is possible.
- Outbound: payout `units * 1e12` wei via `SafeTransferLib.safeTransfer`. INV-5 requires every external transfer to be a multiple of `1e12`.
- The fee-on-transfer and rebasing behaviour of the collateral token is out of scope. Deploy-time config pins the canonical BSC USDT address (verify it at deploy; never type it from memory).

All remaining economic constants (fees, seed bounds, TWAP, timeouts, bonds) are defined once in [economics-and-amm.md §1](./economics-and-amm.md#1-locked-parameters) and referenced here by name.

---

## 4. `MarketKey` — Canonical Struct and `marketId`

```solidity
struct MarketKey {
    uint8   marketType;        // 0 PRICE_BTC_1H, 1 PRICE_BTC_4H, 2 TREND_BINARY, 3 TREND_MULTI
    uint8   outcomeCount;      // 2 in BinaryEngine; 3..5 in MultiEngine
    uint40  startTime;         // unix seconds; trading opens
    uint40  cutoffTime;        // trading closes (virtual, 0-tx)
    uint40  estimatedEndTime;  // price markets: exact Chainlink endTime; trend: earliest proposal time
    uint32  disputeWindow;     // seconds; 0 for price markets
    uint32  sourceTimeout;     // seconds after estimatedEndTime before voidIfStale / voidIfSourceTimeout
    uint32  twapWindow;        // seconds; Void settlement window
    uint48  seed;              // units of Vault collateral seeded at launch
    uint40  maxPosition;       // units; per-trader cap on netCostBasis
    uint16[5] initialProbBps;  // seeding distribution; unused slots MUST be 0; sum == 10_000
    uint256 startPrice;        // Chainlink answer at startTime (feed decimals); 0 for trend markets
    bytes32 rulesHash;         // keccak256 of canonical JSON resolution rules (pinned to IPFS)
}

// marketId = keccak256(abi.encode(key))
```

> [!NOTE]
> `initialProbBps` is **new** compared with the earlier API example. Unbalanced probability seeding cannot be reconstructed without it, and because it is part of the hash it is tamper-proof. Price markets always use `[5000, 5000, 0, 0, 0]`.

### 4.1 Static validation (`MarketKeyLib.validate`, at launch only)

| Rule                                                                                                                                                                                                                                                    | Error                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Binary engine: `marketType ∈ {0,1,2}` and `outcomeCount == 2`. Multi engine: `marketType == 3` and `outcomeCount ∈ [3,5]`.                                                                                                                              | `InvalidMarketType` / `InvalidOutcomeCount`   |
| `startTime ≤ block.timestamp < cutoffTime ≤ estimatedEndTime`                                                                                                                                                                                           | `InvalidTimestamps`                           |
| `cutoffTime − startTime ≤ MAX_MARKET_DURATION` (365 days, which keeps TWAP accumulators within their bit widths)                                                                                                                                        | `InvalidTimestamps`                           |
| Price markets: `estimatedEndTime − startTime == 1h` (type 0) or `4h` (type 1), `startTime` aligned to the period, `disputeWindow == 0`. Trend markets: `rulesHash != 0`, `startPrice == 0`, `disputeWindow ∈ [MIN_DISPUTE_WINDOW, MAX_DISPUTE_WINDOW]`. | `InvalidPriceSchedule` / `InvalidTrendParams` |
| `twapWindow ∈ [MIN_TWAP_WINDOW, MAX_TWAP_WINDOW]` and `twapWindow ≤ cutoffTime − startTime`                                                                                                                                                             | `InvalidTwapWindow`                           |
| `sourceTimeout ∈ [MIN_SOURCE_TIMEOUT, MAX_SOURCE_TIMEOUT]`                                                                                                                                                                                              | `InvalidSourceTimeout`                        |
| `seed ≥ MIN_SEED`, `seed ≤ vault.maxSeedPerMarket`, `seed ≤ type(uint40).max`                                                                                                                                                                           | `InvalidSeed`                                 |
| `maxPosition ≥ MIN_TRADE_AMOUNT` and `maxPosition ≤ seed * MAX_POSITION_MULT_BPS / BPS`                                                                                                                                                                 | `InvalidMaxPosition`                          |
| `initialProbBps`: sum `== 10_000`, unused tail `== 0`, each used entry inside the seed probability bounds, every resulting reserve `≥ R_MIN`                                                                                                            | `InvalidSeedDistribution`                     |

### 4.2 Runtime lookup (every call except launch)

Every function taking `MarketKey calldata key` computes `marketId` and loads the hot slot. If `status == None` it reverts with `MarketNotInitialized(marketId)`. Flipping any single bit of the key therefore always produces an uninitialized id (INV-7). Hashing the key costs about 1k gas for roughly 20 words, which is cheaper than one cold `SLOAD` of a stored parameter.

---

## 5. Storage Layouts (Bit-Packing Tables)

Fields are listed from the least significant bit (bit 0) upward. "Hot" slots are read or written on every trade. "Cold" slots are touched only at launch or resolution.

### 5.1 `BinaryEngine`

**`BinaryPool` — HOT, 1 slot (`pools[marketId]`)**

| Bits    | Field        | Type     | Meaning                                                    |
| ------- | ------------ | -------- | ---------------------------------------------------------- |
| 0–47    | `reserve0`   | `uint48` | Pool reserve of outcome 0 (YES / UP)                       |
| 48–95   | `reserve1`   | `uint48` | Pool reserve of outcome 1 (NO / DOWN)                      |
| 96–143  | `collateral` | `uint48` | Units backing outstanding complete sets in this market     |
| 144–191 | `feeAcc`     | `uint48` | Accrued fees not yet swept                                 |
| 192–231 | `pauseTime`  | `uint40` | 0 if never paused                                          |
| 232–239 | `status`     | `uint8`  | `MarketStatus` enum                                        |
| 240–247 | `flags`      | `uint8`  | bit0 `swept`, bit1 `rapidVoidProposal`, bits 2–7 reserved  |
| 248–255 | `outcome`    | `uint8`  | Winning outcome after `Final`; `VOID_OUTCOME` after `Void` |

**`BinaryTwap` — HOT, 1 slot (`twap[marketId]`)**

| Bits    | Field           | Type     | Meaning                                                                                 |
| ------- | --------------- | -------- | --------------------------------------------------------------------------------------- |
| 0–95    | `cum0`          | `uint96` | Running Σ P₀·Δt (`PRICE_SCALE`·s). **Overwritten with the frozen TWAP₀ on Void.**       |
| 96–127  | `lastUpdateOff` | `uint32` | Last accumulation time, as an offset from `key.startTime`                               |
| 128–159 | `lastCkptOff`   | `uint32` | Offset of the newest ring checkpoint                                                    |
| 160–167 | `ringHead`      | `uint8`  | Next write index (0–63)                                                                 |
| 168–175 | `ringCount`     | `uint8`  | Checkpoints written (saturates at 64)                                                   |
| 176–215 | `vaultShares0`  | `uint40` | Vault-owned outcome-0 shares left over from unbalanced seeding (immutable after launch) |
| 216–255 | `vaultShares1`  | `uint40` | Same for outcome 1                                                                      |

**`ring[marketId]` — `uint256[32]`.** Each slot holds 2 checkpoints. A checkpoint is 128 bits: `offset uint32 | cum0 uint96`.

**`BinaryPosition` — HOT, 1 slot (`positions[marketId][trader]`)**

| Bits    | Field          | Type                  |
| ------- | -------------- | --------------------- |
| 0–39    | `shares0`      | `uint40`              |
| 40–79   | `shares1`      | `uint40`              |
| 80–119  | `netCostBasis` | `uint40` (saturating) |
| 120–255 | reserved       | —                     |

### 5.2 `MultiEngine` (N ∈ [3, 5])

**`MultiPoolA` — HOT slot 1**

| Bits    | Field           | Type                               |
| ------- | --------------- | ---------------------------------- |
| 0–239   | `reserve[0..4]` | `5 × uint48` (unused outcomes = 0) |
| 240–247 | `status`        | `uint8`                            |
| 248–255 | `ringHead`      | `uint8`                            |

**`MultiPoolB` — HOT slot 2**

| Bits    | Field           | Type     |
| ------- | --------------- | -------- |
| 0–47    | `collateral`    | `uint48` |
| 48–95   | `feeAcc`        | `uint48` |
| 96–135  | `pauseTime`     | `uint40` |
| 136–167 | `lastUpdateOff` | `uint32` |
| 168–199 | `lastCkptOff`   | `uint32` |
| 200–207 | `ringCount`     | `uint8`  |
| 208–215 | `flags`         | `uint8`  |
| 216–223 | `outcome`       | `uint8`  |
| 224–255 | reserved        | —        |

**`MultiTwapCum` — HOT slot 3:** `cum[0..3]` as `4 × uint56` (224 bits). Only N−1 accumulators are stored; the last outcome is implied by Σ P = 1. On Void the same slot is overwritten with the frozen `twap[0..3]` as `4 × uint32`.

**`MultiCold` — COLD:** `vaultShares[0..4]` as `5 × uint48` (240 bits), written once at launch.

**`ring[marketId]` — `uint256[64]`.** One checkpoint per slot: `offset uint32 | cum[0..3] 4 × uint56`.

**`MultiPosition` — HOT, 1 slot:** `shares[0..4]` as `5 × uint40` (200 bits) plus `netCostBasis uint40` (bits 200–239).

### 5.3 Shared (`EngineBase`)

**`VaultState` — 1 slot (`vault`)**

| Bits    | Field                 | Type     | Meaning                                                 |
| ------- | --------------------- | -------- | ------------------------------------------------------- |
| 0–47    | `vaultBalance`        | `uint48` | Free Vault float available for seeding                  |
| 48–95   | `bucketLevel`         | `uint48` | Leaky Bucket fill level (units)                         |
| 96–135  | `lastLeakTime`        | `uint40` | Timestamp of the last bucket update                     |
| 136–183 | `maxOutflowPerWindow` | `uint48` | Bucket capacity per `LEAK_WINDOW` (7 days)              |
| 184–231 | `maxSeedPerMarket`    | `uint48` | Per-market seed cap (must also be ≤ `type(uint40).max`) |
| 232–255 | reserved              | —        | —                                                       |

**`AccountState` — 1 slot (`accounts[address]`)**

| Bits    | Field             | Type     | Meaning                                                              |
| ------- | ----------------- | -------- | -------------------------------------------------------------------- |
| 0–47    | `internalBalance` | `uint48` | Optional trader balance (`useInternalBalance` trades, ~35k gas path) |
| 48–95   | `bondFree`        | `uint48` | Withdrawable bond collateral                                         |
| 96–143  | `bondLocked`      | `uint48` | Bonds locked in open proposals/disputes                              |
| 144–255 | reserved          | —        | —                                                                    |

**`Resolution` — COLD, 1 slot (`resolutions[marketId]`):** `proposer address (160) | proposedOutcome uint8 | proposalTime uint40 | bond uint48` = 256 bits.

**`Dispute` — COLD, 1 slot (`disputes[marketId]`):** `disputer address (160) | disputeTime uint40 | ruling uint8` (+48 reserved).

**Roles — COLD:** `governance`, `keeper`, `guardian`, `resolver`, `arbiter` (5 addresses).

**Immutables:** `USDT`, `ADAPTER_REGISTRY`, `BTC_USD_FEED` (BinaryEngine only), `FEED_MAX_STALENESS` (BinaryEngine only).

### 5.4 Global accounting identity

The aggregates below are not stored on-chain (they would cost an extra hot write per trade). The indexer, the solvency watcher and the Foundry handlers track them:

$$
\text{USDT.balanceOf(Engine)} \ge 10^{12}\Big(\text{vaultBalance} + \sum_a(\text{internalBalance}_a + \text{bondFree}_a + \text{bondLocked}_a) + \sum_m(\text{collateral}_m + \text{feeAcc}_m)\Big)
$$

This is INV-1. A permissionless view `accountedLiabilities()` is **not** provided, because it would need unbounded iteration. Off-chain watchers rebuild the sum from events instead.

---

## 6. Market Status Machine

```solidity
enum MarketStatus { None, Active, Paused, Proposed, Disputed, Final, Void }
```

`TradingClosed` is **virtual**: `status == Active && block.timestamp >= key.cutoffTime`. No transaction is needed to close trading.

| From → To                 | Trigger                 | Caller                                          | Condition                                                                               |
| ------------------------- | ----------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------- |
| None → Active             | `launchMarket`          | Keeper                                          | Key valid; Leaky Bucket allows `seed`; price markets: Chainlink start bracketing passes |
| Active → Paused           | `pause`                 | Guardian                                        | `block.timestamp < cutoffTime` or before resolution                                     |
| Active(closed) → Final    | `resolveAndSweep`       | Anyone                                          | Price market; `block.timestamp ≥ estimatedEndTime`; valid Chainlink end bracketing      |
| Active(closed) → Proposed | `propose`               | Resolver; anyone after `FALLBACK_PROPOSE_DELAY` | Trend market; `block.timestamp ≥ estimatedEndTime`                                      |
| Paused → Proposed         | `propose(VOID_OUTCOME)` | Resolver                                        | Rapid void: dispute window = `RAPID_VOID_WINDOW` (6h)                                   |
| Paused → Proposed         | `propose(outcome)`      | Resolver                                        | Trend market after `estimatedEndTime` (normal window)                                   |
| Proposed → Final / Void   | `finalizeAndSweep`      | Anyone                                          | Dispute window elapsed with no dispute                                                  |
| Proposed → Disputed       | `dispute`               | Anyone (posts bond)                             | Inside dispute window; first dispute only                                               |
| Disputed → Final / Void   | `arbitrate`             | Arbiter                                         | Before `disputeTime + ARBITER_TIMEOUT`                                                  |
| Disputed → Void           | `voidIfArbiterTimeout`  | Anyone                                          | `block.timestamp ≥ disputeTime + ARBITER_TIMEOUT` (7d)                                  |
| Paused → Void             | `voidIfPauseExpired`    | Anyone                                          | `block.timestamp ≥ pauseTime + PAUSE_EXPIRY` (72h) and no live proposal                 |
| Active(closed) → Void     | `voidIfStale`           | Anyone                                          | Price market; `block.timestamp ≥ estimatedEndTime + sourceTimeout` and unresolved       |
| Active(closed) → Void     | `voidIfSourceTimeout`   | Anyone                                          | Trend market; no proposal by `estimatedEndTime + sourceTimeout`                         |

Terminal states `Final` and `Void` are absorbing. Sweeping happens atomically inside every transition into a terminal state.

---

## 7. External Function Specification

Notation: `K` = `MarketKey calldata key`. `nonReentrant` = EIP-1153 transient guard. Every state-changing function is `nonReentrant`.

### 7.1 Trading (both engines)

```solidity
function buy(K, uint8 outcome, uint48 amountIn, uint40 minSharesOut, uint40 deadline, bool useInternalBalance)
    external returns (uint40 sharesOut);

// BinaryEngine
function sell(K, uint8 outcome, uint40 sharesIn, uint48 minCollateralOut, uint40 deadline, bool useInternalBalance)
    external returns (uint48 collateralOut);

// MultiEngine
function sell(K, uint8 outcome, uint40 sharesIn, uint48 minCollateralOut, uint48 hintCollateralOut,
              uint40 deadline, bool useInternalBalance) external returns (uint48 collateralOut);
```

- `sharesIn == type(uint40).max` means **full exit**: sell the trader's entire balance of `outcome`. A full exit is exempt from `MIN_TRADE_AMOUNT`.
- `buy` flow (checks → effects → interactions):
  1. `block.timestamp ≤ deadline` (`DeadlineExpired`). Status `Active`, `startTime ≤ now < cutoffTime` (`TradingClosed`/`MarketNotActive`). `outcome < outcomeCount`.
  2. `amountIn ≥ MIN_TRADE_AMOUNT` (`BelowMinTradeAmount`).
  3. **`ADAPTER_REGISTRY.isVerified(msg.sender)`**, called through a gas-capped `staticcall`. A revert, a `false`, or malformed return data all lead to `NotVerifiedAgent` (fail-closed). This is the **only** registry call site in the system.
  4. `position.netCostBasis + amountIn ≤ key.maxPosition` (`MaxPositionExceeded`).
  5. Accumulate TWAP up to `now` using the pre-trade price, and write a ring checkpoint if `now − lastCkpt ≥ CHECKPOINT_INTERVAL`.
  6. Compute fee and FPMM shares ([economics §3](./economics-and-amm.md#3-fpmm-trading-math)). Require `sharesOut ≥ minSharesOut` (`SlippageExceeded`).
  7. Write the pool slot, the position slot and the TWAP slot once each.
  8. Pull collateral: `safeTransferFrom(msg.sender, this, amountIn * 1e12)`, or debit `internalBalance`.
  9. Emit `Trade`.
- `sell` flow: same checks minus the registry call and the `maxPosition` check. `minCollateralOut` applies to the **net** amount after fee. `netCostBasis` is reduced by the net proceeds with saturating subtraction.
- `MultiEngine.sell` verifies `hintCollateralOut` in O(1). If verification fails (stale, tampered or zero), it runs bounded bisection (≤ 48 iterations, the bit width of `uint48`). Both paths must return the same value (INV-5).

### 7.2 Internal balances, bonds and Vault (`EngineBase`)

```solidity
function deposit(uint48 amount) external;                    // trader internal balance (pull ERC-20)
function withdraw(uint48 amount) external;                   // exit path — no registry, no role
function depositBond(uint48 amount) external;                // resolver/disputer bond collateral
function withdrawBond(uint48 amount) external;               // exit path — only bondFree
function fundVault(uint48 amount) external;                  // anyone may add Vault float
function withdrawVault(address to, uint48 amount) external;  // governance; Leaky Bucket debit; never touches market collateral
```

### 7.3 Market lifecycle

```solidity
// BinaryEngine
function launchMarket(K, uint80 startRoundId) external;                                // keeper
function launchMarketBatch(MarketKey[] calldata keys, uint80[] calldata startRoundIds) external;
function resolveAndSweep(K, uint80 endRoundId) external;                               // anyone (price markets)
function batchResolveAndSweep(MarketKey[] calldata keys, uint80[] calldata endRoundIds) external;

// MultiEngine (trend only, no Chainlink)
function launchMarket(K) external;
function launchMarketBatch(MarketKey[] calldata keys) external;

// EngineBase (both)
function pause(K) external;                                        // guardian
function propose(K, uint8 outcome) external;                       // resolver / fallback anyone; outcome may be VOID_OUTCOME
function dispute(K) external;                                      // anyone; locks bond equal to the proposer bond
function arbitrate(K, uint8 ruling) external;                      // arbiter
function finalizeAndSweep(K) external;                             // anyone after dispute window
function voidIfStale(K) external;                                  // anyone (BinaryEngine price markets)
function voidIfSourceTimeout(K) external;                          // anyone (trend markets)
function voidIfPauseExpired(K) external;                           // anyone
function voidIfArbiterTimeout(K) external;                         // anyone
```

**Launch flow** (0 ERC-20 transfers):

1. Validate the key (§4.1). Require `pools[marketId].status == None` (`MarketAlreadyExists`).
2. Price markets: verify `startPrice` with the Chainlink start bracketing (§8.1).
3. Leaky Bucket: leak, then require `bucketLevel + seed ≤ maxOutflowPerWindow` (`OutflowLimitExceeded`). Then `bucketLevel += seed` and `vaultBalance −= seed` (`InsufficientVault`).
4. Seed the reserves and `vaultShares` from `initialProbBps` ([economics §4](./economics-and-amm.md#4-unbalanced-probability-seeding)). Set `collateral = seed`, `status = Active`, and initialize the TWAP header (`lastUpdateOff = 0`, first checkpoint at offset 0, cum 0).
5. Emit `MarketLaunched(marketId, key)` with the **full key**. The indexer and every agent rebuild calldata from this event, because the key is not in storage.

`launchMarketBatch` loops the same logic. A single failing key reverts the whole batch (atomic). The Keeper pre-simulates batches.

**Sweep (inside every transition to a terminal state)**

- Final with winner `w`: `toVault = reserve_w + vaultShares_w`.
- Void: `toVault = Σ_i floor((reserve_i + vaultShares_i) · twap_i / PRICE_SCALE)`.
- `reward = min(PROPOSER_REWARD_TARGET, feeAcc)`, paid only when a proposer exists ([economics §7](./economics-and-amm.md#7-bonds-proposer-reward-and-disputes)).
- `collateral −= toVault`, `vaultBalance += toVault + feeAcc − reward`, `feeAcc = 0`, set `flags.swept`.
- Leaky Bucket credit: `bucketLevel = bucketLevel ⊖ (toVault + feeAcc − reward)` (saturating). The bucket measures **net** Vault drawdown, so hourly seed recycling does not exhaust it ([economics §8](./economics-and-amm.md#8-vault-leaky-bucket-and-active-float)).
- Bond settlement: unlock or slash per the dispute outcome. Credits go to `bondFree` (0 transfers).
- After the sweep, `collateral` equals exactly the sum of unclaimed user entitlements, up to rounding dust that favours the pool (INV-6).

### 7.4 Redemption (exit paths — no registry, no roles)

```solidity
function redeem(K, bool toInternalBalance) external returns (uint48 payout);       // Final
function redeemVoid(K, bool toInternalBalance) external returns (uint48 payout);   // Void
function redeemBatch(MarketKey[] calldata keys, bool toInternalBalance) external returns (uint48 total);
```

- Final: `payout = shares[outcome]`. Void: `payout = Σ_i floor(shares_i · twap_i / PRICE_SCALE)`.
- `delete positions[marketId][msg.sender]` **before** the transfer (CEI plus the EIP-3529 refund). `collateral −= payout`.
- `redeemBatch` handles a mix of Final and Void keys, aggregates payouts, and makes **one** transfer. Duplicate keys pay 0 on the repeat entry and do not revert (stress test #6). Keys that are not terminal revert with `MarketNotSettled`.

### 7.5 Governance

```solidity
function setRole(bytes32 role, address account) external;                         // governance
function setVaultLimits(uint48 maxOutflowPerWindow, uint48 maxSeedPerMarket) external;  // governance
function transferGovernance(address next) external;  function acceptGovernance() external;  // 2-step
```

Engines contain **no** internal timelock. From Phase 1, `governance` is a `TimelockController` (48h) whose proposer is a 2-of-3 multisig. In Phase 0 it is the Operator EOA, and that is publicly disclosed (see [OD-11](./open-decisions.md)). Governance can never move market `collateral`, change a `MarketKey`, unpause, or block exits.

### 7.6 Views (gas-free, consumed by `/quote`)

`getPool(K)`, `getPosition(K, trader)`, `spotPrices(K) → uint256[]`, `twapPrices(K) → uint256[]` (virtual `t_stop`), `quoteBuy(K, outcome, amountIn)`, `quoteSell(K, outcome, sharesIn) → (collateralOut, feeUnits, hint)`, `currentFeeBps(K)`, `vaultState()`, `account(address)`, `resolution(K)`. Views take the key, so the API never needs a stored lookup table.

---

## 8. Chainlink BTC/USD Integration (`BinaryEngine`)

Applies the `chainlink-data-feeds-skill` safety rules. Read the **proxy** address, call `decimals()` at deploy (store it as an immutable, and never hardcode `8`), never use `answeredInRound`, and set `FEED_MAX_STALENESS` to the feed heartbeat plus a buffer.

> [!IMPORTANT]
> The BSC mainnet and testnet BTC/USD proxy addresses, heartbeat and deviation threshold are **unverified placeholders** until copied from https://docs.chain.link/data-feeds/price-feeds/addresses.md during deployment. Never commit a remembered address.

Round ids encode `proxyRoundId = (phaseId << 64) | aggregatorRoundId`.

### 8.1 Start-price snapshot (inside `launchMarket(key, startRoundId)`)

1. `(, a, , u, ) = getRoundData(startRoundId)`. Require `a > 0` and `u ≤ key.startTime` (`InvalidStartRound`).
2. Require `key.startTime − u ≤ FEED_MAX_STALENESS` (`StaleFeed`).
3. Bracketing: the next round `startRoundId + 1` must either not exist (then `startRoundId` is the latest round, checked by `latestRoundData().roundId == startRoundId`) or have `updatedAt > key.startTime`. Phase rollover is handled as in §8.2.
4. Require `uint256(a) == key.startPrice` (`StartPriceMismatch`).

The start price is therefore a deterministic function of `startTime`. Any party can re-verify it, and the Keeper cannot pick a favourable round.

### 8.2 End-price resolution (inside `resolveAndSweep(key, endRoundId)`), 2-call bracketing

Let `T = key.estimatedEndTime`.

1. Call 1: `(, a, , u, ) = getRoundData(endRoundId)`. Require `a > 0`, `u ≤ T`, and `T − u ≤ FEED_MAX_STALENESS`.
2. Call 2: `getRoundData(endRoundId + 1)` must return `updatedAt' > T` (`RoundNotBracketing`).
3. **Phase rollover:** if call 2 reverts or returns `updatedAt == 0`, the aggregator round ended its phase. Take `next = ((phaseId + 1) << 64) | 1`, where `phaseId = endRoundId >> 64`, and require `getRoundData(next).updatedAt > T`. This proves `endRoundId` was the last round of its phase before `T`. All proxy calls are wrapped in `try/catch`, because proxies revert on missing rounds.
4. Outcome: `YES/UP` iff `a > key.startPrice`. Otherwise `NO/DOWN`, including the tie case `a == startPrice` (tie rule is [OD-4](./open-decisions.md)).
5. Status becomes `Final` and the sweep runs. If no valid bracketing exists by `T + key.sourceTimeout`, anyone may call `voidIfStale`.

### 8.3 Freshness failures

| Situation                            | Behaviour                                                                                                            |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Feed stale or `answer ≤ 0` at launch | `launchMarket` reverts. The Keeper skips the slot and no market is created.                                          |
| Feed stale at `T`                    | `resolveAndSweep` reverts. Retry when a bracketing round exists. After `sourceTimeout` (default 24h): `voidIfStale`. |
| Sequencer-uptime checks              | Not applicable (BSC is an L1).                                                                                       |

---

## 9. `AdapterRegistry`

**Purpose.** Answers "is this `msg.sender` a verified agent (Agent ID)?" for `buy()` only.

```solidity
interface IAgentIdAdapter { function isAgent(address account) external view returns (bool); }

interface IAdapterRegistry {
    function isVerified(address account) external view returns (bool);
    function adapters() external view returns (address[] memory);
    function scheduleAdapterChange(address adapter, bool enable) external;   // admin
    function executeAdapterChange(address adapter, bool enable) external;    // anyone, after ADAPTER_TIMELOCK
    function cancelAdapterChange(address adapter, bool enable) external;     // admin
}
```

- `isVerified` returns `true` if **any** enabled adapter returns `true`. Each adapter call is a `staticcall` capped at `ADAPTER_CALL_GAS` (50k), and a failing adapter is treated as `false`. There are at most 8 adapters.
- Every adapter change waits `ADAPTER_TIMELOCK = 48h`, which gives agents time to react before the gate changes.
- Fail-closed: if the registry itself reverts, `buy()` reverts with `NotVerifiedAgent`. Exits are unaffected, because they never call the registry (INV-8, stress test #16).
- Engines store the registry address as an **immutable**. Replacing the registry contract means deploying new engines.

---

## 10. Custom Errors

```solidity
// Key / lifecycle
error MarketNotInitialized(bytes32 marketId);
error MarketAlreadyExists(bytes32 marketId);
error InvalidMarketType(); error InvalidOutcomeCount(); error InvalidTimestamps();
error InvalidPriceSchedule(); error InvalidTrendParams(); error InvalidTwapWindow();
error InvalidSourceTimeout(); error InvalidSeed(); error InvalidMaxPosition(); error InvalidSeedDistribution();
error MarketNotActive(uint8 status); error TradingClosed(); error TradingNotStarted();
error MarketNotSettled(bytes32 marketId); error InvalidOutcome(uint8 outcome);
// Trading
error DeadlineExpired(); error BelowMinTradeAmount(uint48 amount); error MaxPositionExceeded(uint40 newBasis, uint40 cap);
error SlippageExceeded(uint256 out, uint256 minOut); error InsufficientShares(); error InsufficientInternalBalance();
error NotVerifiedAgent(address account); error SolverNoConvergence();
// Vault / bucket / bonds
error InsufficientVault(); error OutflowLimitExceeded(uint48 requested, uint48 available);
error InsufficientBond(uint48 required, uint48 available);
// Resolution
error NotYetResolvable(); error ProposalWindowClosed(); error AlreadyProposed(); error AlreadyDisputed();
error DisputeWindowOpen(); error DisputeWindowClosed(); error TimeoutNotReached(); error NotDisputed();
// Chainlink
error InvalidStartRound(); error StartPriceMismatch(); error StaleFeed(); error RoundNotBracketing(); error InvalidAnswer();
// Access
error Unauthorized(bytes32 role); error ZeroAddress();
```

## 11. Events

```solidity
event MarketLaunched(bytes32 indexed marketId, uint8 indexed marketType, MarketKey key);
event Trade(bytes32 indexed marketId, address indexed trader, uint8 outcome, bool isBuy,
            uint48 collateral, uint40 shares, uint48 fee, uint256[] pricesAfter, bool internalBalance);
event MarketPaused(bytes32 indexed marketId, uint40 pauseTime);
event OutcomeProposed(bytes32 indexed marketId, address indexed proposer, uint8 outcome, uint48 bond, uint40 disputeDeadline);
event OutcomeDisputed(bytes32 indexed marketId, address indexed disputer, uint48 bond);
event Arbitrated(bytes32 indexed marketId, uint8 ruling);
event MarketFinalized(bytes32 indexed marketId, uint8 outcome, uint256 endPrice);   // endPrice 0 for trend
event MarketVoided(bytes32 indexed marketId, uint8 reason, uint256[] frozenTwap);   // reason enum: Proposal, Arbiter, Stale, SourceTimeout, PauseExpired, ArbiterTimeout
event Swept(bytes32 indexed marketId, uint48 toVault, uint48 fees, uint48 proposerReward);
event Redeemed(bytes32 indexed marketId, address indexed trader, uint48 payout, bool isVoid);
event Deposited(address indexed account, uint48 amount);   event Withdrawn(address indexed account, uint48 amount);
event BondDeposited(address indexed account, uint48 amount); event BondWithdrawn(address indexed account, uint48 amount);
event BondSettled(bytes32 indexed marketId, address indexed winner, address indexed loser, uint48 amount);
event VaultFunded(address indexed from, uint48 amount);    event VaultWithdrawn(address indexed to, uint48 amount);
event VaultLimitsUpdated(uint48 maxOutflowPerWindow, uint48 maxSeedPerMarket);
event RoleUpdated(bytes32 indexed role, address indexed account);
```

---

## 12. Access Control Matrix

| Function                                                                 |        Anyone        | Verified agent | Keeper | Guardian | Resolver | Arbiter | Governance | Calls `AdapterRegistry` |
| ------------------------------------------------------------------------ | :------------------: | :------------: | :----: | :------: | :------: | :-----: | :--------: | :---------------------: |
| `buy`                                                                    |                      |       ✅       |        |          |          |         |            |   **✅ (only here)**    |
| `sell`, `redeem`, `redeemVoid`, `redeemBatch`                            |          ✅          |                |        |          |          |         |            |           ❌            |
| `deposit`, `withdraw`, `depositBond`, `withdrawBond`, `fundVault`        |          ✅          |                |        |          |          |         |            |           ❌            |
| `launchMarket`, `launchMarketBatch`                                      |                      |                |   ✅   |          |          |         |            |           ❌            |
| `pause`                                                                  |                      |                |        |    ✅    |          |         |            |           ❌            |
| `propose`                                                                | after fallback delay |                |        |          |    ✅    |         |            |           ❌            |
| `dispute`                                                                |      ✅ (bond)       |                |        |          |          |         |            |           ❌            |
| `arbitrate`                                                              |                      |                |        |          |          |   ✅    |            |           ❌            |
| `resolveAndSweep`, `batchResolveAndSweep`, `finalizeAndSweep`, `voidIf*` |          ✅          |                |        |          |          |         |            |           ❌            |
| `withdrawVault`, `setVaultLimits`, `setRole`, `transferGovernance`       |                      |                |        |          |          |         |     ✅     |           ❌            |

**Powers nobody has:** moving market `collateral` or `feeAcc` outside the sweep formula, changing any `MarketKey`, unpausing, cancelling a redemption, transferring shares, upgrading code.

---

## 13. Gas Engineering Rules

1. **Single SSTORE per slot per transaction.** Load each packed slot into a stack word, mutate it in memory, and write it once.
2. **EIP-1153 reentrancy.** Use `ReentrancyGuardTransient`: `TSTORE`/`TLOAD`, about 200 gas versus about 5k for a storage guard.
3. **EIP-3529 refunds.** `delete` positions on redeem. `redeemBatch` collects one refund per market.
4. **Zero-to-nonzero avoidance.** Keep reserved bits and the vault slot nonzero across their lifecycle wherever possible (`solidity-gas-optimization` storage-01).
5. **Calldata structs.** `MarketKey calldata` is never copied to memory except for hashing (`abi.encode` → `keccak256` in assembly through `MarketKeyLib`).
6. **Custom errors only.** No revert strings.
7. **Solady.** `FixedPointMathLib.mulDiv`, `mulDivUp`, `sqrt`, and `SafeTransferLib`.
8. **Batching.** `launchMarketBatch`, `batchResolveAndSweep` and `redeemBatch` share warm storage (USDT, vault slot).

### Gas targets (`forge snapshot` regression gates)

| Operation                                 | Target                                |
| ----------------------------------------- | ------------------------------------- |
| Binary launch (create + seed + TWAP init) | ≤ 75k (≈ 45k marginal inside a batch) |
| Multi-5 launch                            | ≤ 125k (≈ 80k batch)                  |
| Binary buy/sell, direct USDT              | ≤ 70k (≈ 35k internal balance)        |
| Multi-5 sell, valid hint                  | ≤ 95k                                 |
| Close trading                             | 0 (virtual)                           |
| `resolveAndSweep`                         | ≤ 55k                                 |
| Redeem single / batch extra               | ≈ 45k / ≈ 15k per extra market        |

---

## 14. Testing Hooks Required by This Spec

- Foundry handlers keep a ghost `MarketKey[]` array and pick keys with `bound()` (see the [audit matrix](../security/invariants-and-audit-matrix.md#3-foundry-handler-architecture)).
- `MockV3Aggregator` extended with phase support (`getRoundData` reverting on missing rounds) for §8 tests.
- A `RevertingAdapterRegistry` mock for INV-8.
- A malicious ERC-20 mock with transfer callbacks for reentrancy tests.

---

## 15. Solana Anchor Implementation — Phases 1 & 2 (`program/`)

On branch `solana/full-port`, the V5.0 protocol is being ported natively to **Solana** (`program/programs/agentic_market/`, Program ID `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`) using **Anchor `1.2.2`** while preserving 100% of the mathematical and economic invariants in `SPEC-v5.md` and removing the EVM Agent ID Gate (`AdapterRegistry` / `AgentIdAdapter`).

### Architecture & Account Layout

- **Collateral & Oracle:** Native **6-decimal SPL USDC** via `anchor_spl::token_interface::transfer_checked` (no `10^12` scaling; Token-2022 unsafe extensions rejected in `initialize`, and balance deltas verified on every transfer) and **Pyth Pull Oracle (`PriceUpdateV2`)** BTC/USD reads (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, feed `0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43`).
- **Accounts (PDAs with canonical bumps & reserved expansion padding):**
  - `Config` (`seeds = ["config"]`): `authority`, `keeper`, `resolver`, `arbiter`, `usdc_mint`, `vault_token_account` (`seeds = ["vault"]`), `pyth_btc_feed_id`, internal ledgers (`vault_balance`, `bond_balance`, `total_fees_collected`, `total_market_collateral`), 7-day rolling leaky bucket (`max_outflow_per_window`, `max_seed_per_market`, `leak_used_outflow`, `leak_last_updated`), Pyth bounds (`feed_max_staleness`, `price_heartbeat_secs`, `max_conf_bps`), `paused` / `paused_at`, `bump`, `vault_bump`, `event_seq`, `_reserved: [u8; 64]`.
  - `PriceRing` (`seeds = ["price_ring", market]`): per-market circular buffer of `64` keeper-written Pyth `PriceCheckpoint` (`timestamp`, `price`, `expo`) records (`market`, `config`, `feed_id`, `head`, `count`, `last_timestamp`, `bump`, `_reserved`) created inside `create_market`.
  - `Market` (`seeds = ["market", market_id]`): Commit-to-ID SHA-256 hash (`solana_sha256_hasher::hashv` over `"agentic_market:v5:market_id"` and immutable params), `MarketKind` (`Price1h`, `Price4h`, `TrendBinary`), `MarketState`, timestamps, `seed`, `max_position`, `reserve_up/down`, `vault_shares_up/down`, `shares_outstanding_up/down`, `collateral`, `fees_collected`, `volume`, `total_net_cost_basis`, `void_pool`, `void_total_basis`, `start_price` / `start_price_expo`, `end_price`, TWAP fields (`frozen_twap_up`), resolution metadata (`proposed_outcome`, `resolved_outcome`, `proposer`, `disputer`, `arbiter`, `proposed_at`, `dispute_deadline`, `dispute_time`, `proposal_bond`, `dispute_bond`, `evidence_hash`, `counter_evidence_hash`, `is_fallback_proposal`, `is_rapid_void`, `arbitrated`, `swept`), `bump`, `_reserved: [u8; 64]`.
  - `Position` (`seeds = ["position", market, trader]`): `market`, `trader`, `shares_up`, `shares_down`, `net_cost_basis`, `bump`, `_reserved: [u8; 32]`. Non-transferable by construction and closed on redemption for rent recovery.

### Instructions & Events (Phases 1 & 2 — 15 Instructions)

1. `initialize(params: InitializeParams)` -> `ConfigInitialized` (initializes singleton `Config` and PDA-owned vault token account)
2. `fund_vault(amount: u64)` -> `VaultFunded`
3. `create_market(params: CreateMarketParams)` -> `MarketCreated` (creates `Market` and its per-market `PriceRing` PDA)
4. `buy(outcome: u8, collateral_in: u64, min_shares_out: u64)` -> `TradeExecuted` (**No Agent Gate**)
5. `sell(outcome: u8, shares_in: u64, min_collateral_out: u64)` -> `TradeExecuted` (**Unstoppable exit** — never blocked by global or per-market pause)
6. `post_price_checkpoint()` -> `PriceCheckpointPosted` (`Config.keeper` only; writes verified Pyth checkpoint into a market's `PriceRing` while `Active` or `Closed`)
7. `close_trading()` -> `TradingClosedEvent` (permissionless `Active -> Closed` once `now >= cutoff_time`)
8. `propose_outcome(outcome: u8, evidence_hash: String)` -> `OutcomeProposed` (`Config.resolver` or anyone past `end_time + 12h`; validates bracketing `PriceRing` checkpoints for price markets; locks `clamp(max(10, 1% * vol), 10, 250)` USDC bond)
9. `dispute(counter_evidence_hash: String)` -> `OutcomeDisputed` (single-round equal bond challenge before `dispute_deadline`)
10. `arbitrate(ruling_outcome: u8, refund_both_bonds: bool)` -> `MarketArbitrated` (`Config.arbiter`; 50/50 loser bond slash or mutual refund; sets `market.arbitrated = true`)
11. `finalize_and_sweep()` -> `MarketFinalized` / `MarketVoided` + `MarketSwept` (permissionless past `dispute_deadline`, post-arbitration, 7-day arbiter dead-man switch, or 72h per-market pause expiry; pays fallback `Proposer Reward` from fees only)
12. `redeem()` -> `PositionRedeemed { is_void: false }` (unstoppable `1:1` winning share payout + `Position` close)
13. `redeem_void()` -> `PositionRedeemed { is_void: true }` (unstoppable zero-fee cost-basis refund + `Position` close)
14. `pause()` -> `MarketPausedEvent` / `ProtocolPausedEvent` (when `market` is supplied: one-way per-market `MarketState::Paused`; when omitted: protocol-level `Config` pause switch)
15. `unpause()` -> `ProtocolUnpausedEvent` (clears global `Config` pause early when `market` is omitted; always rejects `ErrorCode::PauseIsOneWay` if a `Market` account is supplied)

### Pause Mechanics (Two Distinct Mechanisms)

1. **Per-market `Paused` state (`pause(Some(market))`):** One-way pause by `Config.authority` (`Market.state = MarketState::Paused`, max **72h** `PAUSE_EXPIRY`, TWAP frozen). **No unpause exists** — calling `unpause(Some(market))` always rejects with `ErrorCode::PauseIsOneWay`. Exits happen via rapid `OUTCOME_VOID` proposal (`6h` window), Trend proposal post-`end_time`, or permissionless `finalize_and_sweep` -> `Void` after 72h (`sell` remains active until `cutoff_time`).
2. **Global `Config` pause (`pause(None)` / `unpause(None)`):** Protocol-level authority switch (`Config.paused`, `Config.paused_at`) distinct from `SPEC-v5.md`'s market `Paused` state. Blocks `create_market` and `buy` only (`ProtocolPaused`), never blocks `sell`, `redeem`, `redeem_void`, or settlement, auto-expires at **72h**, and can be cleared early via `unpause(None)`.

### Market Lifecycle State Machine (`SPEC-v5.md` §3)

```mermaid
stateDiagram-v2
    [*] --> Draft: off-chain (curator)
    Draft --> VetoQueue
    VetoQueue --> Expired: veto window passes unapproved
    VetoQueue --> Active: create_market (on-chain)

    Active --> TradingClosed: cutoffTime reached (automatic or close_trading)
    Active --> Paused: authority/guardian pause(Some(market))

    Paused --> Proposed: propose_outcome (Outcome or VOID + bond)
    Paused --> Void: finalize_and_sweep (72h pause, no proposal)

    TradingClosed --> Proposed: propose_outcome (Outcome or VOID + bond)
    TradingClosed --> Void: 12h fallback VOID proposal -> finalize (SPEC: source timeout)

    Proposed --> Final: finalize_and_sweep (dispute window closes, no dispute)
    Proposed --> Disputed: dispute + equal bond (1 round only)

    Disputed --> Final: arbitrate(outcome) -> finalize_and_sweep
    Disputed --> Void: arbitrate(VOID) or 7d timeout -> finalize_and_sweep

    Final --> Redemption: redeem (1:1 winning shares)
    Void --> Redemption: redeem_void (refunded at cost basis)

    Redemption --> [*]
    Expired --> [*]
```

> **Phase 2 Implementation Notes:** In `agentic_market`, `close_trading` provides an explicit permissionless `Active -> Closed` transition after `cutoff_time` (while `buy`/`sell` enforce `cutoff_time` directly), `arbitrate` records the ruling/settles bonds and unlocks `finalize_and_sweep` from `Disputed`, and unproposed post-cutoff markets route through the `12h` permissionless fallback `propose_outcome(OUTCOME_VOID)` + dispute window rather than a separate direct `source_timeout` instruction. Each market owns an isolated `PriceRing` PDA (`PORTING-NOTES.md` §6), preserving `12h` fallback outcome proposals even across concurrent overlapping markets.
