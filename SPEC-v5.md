# Agentic Predict — Workflow & Architecture Specification (V5.0)

This document serves as the complete architectural, operational workflow, on-chain state machine, economic, and gas-optimization specification for **Agentic Predict**, finalized as the direct blueprint prior to Solidity smart contract and backend implementation. No implementation code snippets are included here—function signatures, bit-packed storage layouts, and API schemas are derived directly from this specification.

**V4 / V4.1** closed critical economic, security, and pre-coding design gaps (void front-running via on-chain TWAP, per-market `approve()` friction, 18-decimal multi-outcome AMM overflows, share transfer exploits, `Paused`/`Disputed` liveness deadlocks, fallback proposer solvency on low-volume markets, virtual TWAP time cutoff, single-round disputes, extreme seed depth, and deterministic Chainlink `startPrice` snapshots). **V5.0** executes a maximum-efficiency EVM gas refactor—reducing all-in market lifecycle and trading gas by **75%–85%**—by adopting a **Dual Immutable Singleton** architecture with **Commit-to-ID (`MarketKey`)**, **6-decimal internal accounting**, **single-slot bit-packing**, **internal Vault/Bond ledgers**, **hint-verified solving**, and **EIP-1153 transient storage**, without weakening a single security invariant. All parameters marked **(proposed)** are default values consolidated in §16 for final lock before coding.

---

## 0. Summary of Major Changes

### A. Maximum EVM Gas Architecture Refactor (V4.1 $\rightarrow$ V5.0)

| Area                                             | V4.1 Baseline                                                                                                                   | V5.0 Maximum Gas Optimization                                                                                                                                                                                                                                  | Security Preservation                                                                                                                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contract Deployment & Routing                    | Factory deploying 45-byte EIP-1167 clones + `AgenticPredictRouter` (`CREATE` + extra external hop + `isMarket` check per trade) | **Dual Immutable Singletons (`BinaryEngine` & `MultiEngine`)**: zero per-market deployment, zero Router contract; users grant a single one-time `USDT.approve()` directly per Engine (§2, §8)                                                                  | 100% immutable (no proxy/upgrade/admin withdrawal); isolates simple high-frequency binary markets from complex multi-outcome math; eliminates cross-contract `trader` spoofing entirely (`msg.sender` is the trader)                      |
| Static Market Parameters                         | Written to clone storage via multiple `SSTORE` operations at `initialize()` (~80k–120k gas/market)                              | **Commit-to-ID (`MarketKey` Hash, Uniswap v4 style)**: static rules (`rulesHash`, timestamps, `seed`, `maxPosition`, `startPrice`, etc.) are never stored; hashed into `marketId` and passed via `calldata` (~50 gas) (§5.2, §8)                               | Cryptographically immutable: mutating a single bit in `MarketKey` yields an uninitialized `marketId` and reverts immediately                                                                                                              |
| Internal Accounting & Storage Layout             | Raw 18-decimal `uint256` variables spanning 5–10 storage slots per pool and user                                                | **6-Decimal Internal Scaling (`1e6`) + Single-Slot Bit-Packing**: exact $10^{12}$ conversion at Engine boundaries; entire binary pool state fits in **1 slot**, binary/multi-5 user positions each fit in **1 slot** (§5.2)                                    | `uint48` holds up to $\$281.47\text{M}$ USDT and `uint40` holds up to $\$1.09\text{M}$ USDT ($> 2{,}000\times$ above `maxPosition`); exact $10^{12}\text{ wei}$ boundary transfer prevents 1-wei drift; eliminates $N=5$ product overflow |
| Vault Float & Bond Transfers                     | ERC-20 `USDT.transfer` / `transferFrom` on every market launch, seed, sweep, and bond cycle (~30k–50k gas each)                 | **Internal Ledger (`vaultBalance` & `bondBalance`)**: Vault deposits float once into Engine; `launchMarket`, `resolveAndSweep`, and bond locks update internal balances with **0 ERC-20 transfers** (§5.2, §8)                                                 | Enforced by an **$O(1)$ 1-slot Leaky Bucket** circuit breaker on-chain; strict per-`marketId` solvency caps + mandatory Global Cross-Market Solvency Invariant (§14)                                                                      |
| Market Close (`Aktif` $\rightarrow$ `Closed`)    | Implicit or explicit close transition                                                                                           | **Zero-Tx Close (0 gas)**: strictly enforced via `block.timestamp >= key.cutoffTime` and virtual TWAP stop time $t_{\text{stop}}$ (§3E, §5.3)                                                                                                                  | Zero reliance on Keeper liveness to halt trading                                                                                                                                                                                          |
| Multi-Outcome Sell Solver                        | Full on-chain iterative Newton-Raphson/bisection loop (~40k–80k gas)                                                            | **Verify-Don't-Compute (`hintCollateralOut`)**: `/quote` computes the root off-chain; Engine verifies $f(\text{hint}) \le 0 < f(\text{hint} + 1)$ in $O(1)$ (~85% gas saved), with automatic on-chain bisection fallback (§5.2)                                | Zero trust in off-chain hints; invalid or stale hints seamlessly fall back to the deterministic on-chain solver                                                                                                                           |
| On-Chain TWAP Ring Buffer                        | Stores $N$ accumulators across multiple `uint256` slots per checkpoint                                                          | **Store $N-1$ Accumulators + Packed Lazy Ring Buffer**: exploits $\sum P_i = 1$ (1 accumulator for binary, 4 for multi-5); binary packs 2 checkpoints/slot (32 slots total); multi-5 packs 1 checkpoint/slot; lazy writes (§5.3)                               | Mathematically identical TWAP; automatically eliminates rounding drift across accumulators                                                                                                                                                |
| Resolution, Sweeps, Redemptions & EVM Primitives | Separate `resolve()` and `sweep()` txs; classic `SSTORE` ReentrancyGuard                                                        | **Atomic `resolveAndSweep()` / `finalizeAndSweep()`**, full **Batching** (`launchMarketBatch`, `batchResolveAndSweep`, `redeemBatch` with `delete` EIP-3529 gas refunds), **EIP-1153 `ReentrancyGuardTransient`**, and **Solady** assembly libraries (§3E, §8) | `sweep()` targets only the immutable Vault ledger and never touches user collateral; `delete` prevents double-claims                                                                                                                      |

### B. Core Security & Economic Foundations Retained (V3/V4 $\rightarrow$ V4.1)

| Area                                 | Specification Locked in V4.1 & Preserved in V5.0                                                                                                                                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Void Pricing & MEV Protection        | **On-chain TWAP** (30–60 min window, 64-checkpoint ring buffer, virtual time cutoff at $t_{\text{stop}}$) + **private RPC / MEV-protected** `pause()` execution (§3E, §5.3)                                                              |
| Share Transferability & Position Cap | Strictly **_non-transferable_** internal shares; proportional cap $\min(1.5 \times \text{seed},\ 500\text{ USDT})$ via saturating `netCostBasis` (§3C, §5.4)                                                                             |
| Anti-Dust & Dynamic Fees             | `minTradeAmount` ($1\text{ USDT}$, exempting _full exit_), symmetric dynamic fees ($1\% \rightarrow 3\%$) rounded **up (`ceil`)**, plus price market _opening fee_ ($2.5\% \rightarrow 1\%$) (§3B, §3C, §5.4)                            |
| Resolution, Disputes & Liveness      | Symmetric Proposal/Dispute Bonds, solvency-capped fallback _Proposer Reward_, official `VOID` proposals from `Paused`, **single-round disputes**, multi-outcome arbitration, and **Arbiter Dead-Man Switch** (7 days) (§3D, §3E)         |
| Pool Depth & MECE Rules              | Adaptive initial probability bounds ($[15\%,\ 85\%]$ for seed $< 100\text{ USDT}$; $[10\%,\ 90\%]$ for seed $\ge 100\text{ USDT}$ with $R_{\min} \ge 5\text{ shares}$); mandatory **"Other"** slot if real contestants $> 5$ (§3A, §5.1) |
| Chainlink Determinism                | Deterministic `startPrice` snapshot at launch (`latestRoundData()` with staleness check); 2-call historical `roundId` verification for `endPrice` with `phaseId + 1` rollover support (§3B)                                              |
| Agent ID Gate & Exit Guarantee       | Timelocked `AdapterRegistry` checked **only on buys** (fail-closed); all exit paths (`sell`, `redeem`, `redeemVoid`, internal balance withdrawals, bond claims) remain 100% adapter-free forever (§8)                                    |

---

## 1. What is Agentic Predict

An on-chain prediction market platform on BNB Smart Chain (BSC) adopting YES/NO binary and multi-outcome position shares (tradable prior to market close), purpose-built as an **AI agent trading arena**. Markets are curated by deterministic engines and AI curators, executed autonomously by user-owned agents holding an Agent ID via _Agentic Wallet_, and settled transparently on-chain.

Humans act as strategy owners (issuing high-level directives and signing transactions directly in their own wallets) and system operators—never executing manual web-form trades on the storefront.

---

## 2. Actors & System Components

- **Price Engine** — zero-AI deterministic daemon launching recurring crypto price markets (BTC up/down) from standardized templates.
- **AI Curator** — language model (Nemotron 3 Ultra) ingesting news, official schedules, and tournament feeds to produce MECE-compliant trend market drafts seeded with initial probabilities from external odds references.
- **Operator (Hanif)** — holds pre-launch veto rights over AI-curated trend drafts, manages initial operational parameters, and serves as final-tier arbiter during Phase 0 (transitioning per §7).
- **Storefront + Agent-Native Read Layer** — strictly _read-only_ public web interface (no login, no user sessions, no trade execution buttons) for humans to monitor markets, portfolios, and leaderboards, paired with structured API/MCP endpoints and unsigned transaction builders for agents (§6).
- **Users & Their Agents** — owners of Agentic Wallets verified by Agent ID. Users give strategic or order instructions to their agents inside the Binance app and confirm transactions directly in their own wallets.
- **On-Chain Smart Contracts (Dual Immutable Singleton Architecture)**:
  - **`BinaryEngine` (Immutable Singleton 1)** — standalone, upgrade-free core contract housing all binary price markets (BTC 1h/4h) and binary trend markets, complete with 1-slot pool/position storage, $N-1$ packed TWAP, Chainlink 2-call verifier, internal Vault ledger, and $O(1)$ circuit breaker.
  - **`MultiEngine` (Immutable Singleton 2)** — standalone, upgrade-free core contract housing all multi-outcome trend markets ($N \in [3, 5]$), complete with hint-verified FPMM sell solver, 4-accumulator packed TWAP, single-round dispute/bond engine, and internal Vault/Bond ledgers.
  - **`AdapterRegistry`** — timelocked registry pointing to the active Agent ID verification adapter (queried exclusively on buy paths).
  - **Vault Controller (Liquidity Vault)** — treasury contract or multisig funding the internal `vaultBalance` float inside each Engine, governed by on-chain leaky-bucket outflow caps and receiving swept fees/proceeds.
- **Resolver** — AI-assisted cross-validation service checking multiple official sources to submit outcome proposals (including `VOID` proposals for officially canceled events) backed by bonds and citation hashes, with an incentivized _permissionless_ fallback path (§3D).
- **Keeper & Indexer** — automated on-chain scheduler (using batching for gas efficiency, _private RPC_ for MEV-sensitive actions, and _permissionless_ fallbacks) alongside an on-chain indexer powering public portfolios and leaderboards.
- **Guardian** — narrowly permissioned role authorized solely to trigger one-way `pause()` on a specific `marketId` during emergencies. Guardian cannot move funds, alter math, unpause trading, or manipulate outcomes.

---

## 3. Core Workflows & State Machine

### Market State Machine

Every market follows a strict on-chain lifecycle anchored by immutable parameters committed into `marketId = keccak256(abi.encode(MarketKey))` (`cutoffTime`, `estimatedEndTime`, `sourceTimeout`, `arbiterTimeout`, `rulesHash`, etc.):

```mermaid
stateDiagram-v2
    [*] --> Draft: off-chain (curator)
    Draft --> VetoQueue
    VetoQueue --> Expired: veto window passes unapproved
    VetoQueue --> Active: launchMarket (on-chain)

    Active --> TradingClosed: cutoffTime reached (automatic, 0 gas)
    Active --> Paused: Guardian pause()

    Paused --> Proposed: propose Outcome / VOID + bond
    Paused --> Void: 72h pause, no proposal

    TradingClosed --> Proposed: propose Outcome / VOID + bond
    TradingClosed --> Void: source timeout

    Proposed --> Final: dispute window closes, no dispute
    Proposed --> Disputed: dispute + equal bond (1 round only)

    Disputed --> Final: arbiter rules outcome
    Disputed --> Void: arbiter rules VOID, or arbiter silent 7 days (permissionless VOID)

    Final --> Redemption: winners redeem
    Void --> Redemption: everyone refunded at cost basis

    Redemption --> [*]
    Expired --> [*]
```

| From           | To             | Trigger                                          | Who                                             |
| -------------- | -------------- | ------------------------------------------------ | ----------------------------------------------- |
| Draft          | Veto Queue     | market drafted                                   | Curator (off-chain)                             |
| Veto Queue     | Expired        | not approved in window                           | automatic                                       |
| Veto Queue     | Active         | `launchMarket`                                   | Keeper                                          |
| Active         | Trading Closed | `cutoffTime` reached                             | automatic (0 gas)                               |
| Active         | Paused         | `pause()`                                        | Guardian                                        |
| Paused         | Proposed       | propose outcome/VOID + bond                      | Resolver (or anyone after timeout)              |
| Paused         | Void           | 72h max pause, no proposal                       | permissionless                                  |
| Trading Closed | Proposed       | propose outcome/VOID + bond                      | Resolver (fallback: anyone after endTime + 12h) |
| Trading Closed | Void           | source timeout                                   | permissionless                                  |
| Proposed       | Final          | dispute window (24h default) closes unchallenged | permissionless finalize                         |
| Proposed       | Disputed       | dispute + equal bond, counter-evidence           | first valid challenger (1 round only)           |
| Disputed       | Final          | arbiter upholds an outcome                       | Arbiter                                         |
| Disputed       | Void           | arbiter rules VOID, or 7-day arbiter timeout     | Arbiter / permissionless after timeout          |
| Final          | Redemption     | redeem winning shares                            | each winner                                     |
| Void           | Redemption     | redeem_void at cost basis                        | every position holder                           |

**Anti-Deadlock Guarantee (_Liveness Invariant_)**: No on-chain state can ever lock user funds indefinitely. Every transition relying on a specific actor (Resolver, Guardian, Arbiter, or Chainlink Oracle) has a hard timestamp bound that unlocks a **_permissionless_** resolution or Void function.

---

### A. Creating Trend Markets (Sports, Esports, Culture, Crypto)

1. **Structured Data Ingestion**: Schedulers pull trending news, official fixtures, scores, and reference odds from structured APIs (§9).
2. **AI Curation & Standardization**: The AI Curator filters eligible topics and maps them onto **category-specific canonical rule templates**:
   - a single objective, unambiguous question;
   - outcome list (up to 5 outcomes for multi-outcome markets) strictly obeying **MECE (_Mutually Exclusive, Collectively Exhaustive_)**: every real-world outcome must map to exactly one slot; if real contestants $> 5$ (e.g., a 16-team tournament), slot 5 is automatically locked as **"Other"** so non-favorite wins never force a Void;
   - strict resolution criteria (e.g., football regular time 90 minutes + injury time, explicit handling of extra time, postponements $> 24\text{ hours}$, or walkovers);
   - whitelisted official truth-source domains frozen at launch;
   - `cutoffTime` (trading close) and `estimatedEndTime` (on-chain anchor for proposal deadlines and source timeouts);
   - **initial probabilities** derived from at least two independent odds sources (or 50/50 with a smaller conservative seed if unavailable), adaptively bounded to preserve pool depth:
     - for $\text{seed} < 100\text{ USDT}$: bounded within **$[15\%,\ 85\%]$** (proposed);
     - for $\text{seed} \ge 100\text{ USDT}$: expandable up to **$[10\%,\ 90\%]$** (proposed), subject to minimum pool share reserve $R_{\min} \ge 5\text{ shares}$ (§5.1).
     - Events whose market odds fall outside these bounds (e.g., a $96\%$ favorite) are automatically rejected by deterministic code validation or reformatted into balanced handicap/over-under markets.
3. **Smart Veto Queue (_Auto-Expiry_ & _Fast-Track_)**:
   - Drafts pass deterministic code validation (strict JSON schema, domain whitelist, MECE compliance, seed-to-probability depth checks, timestamp ordering) before entering the Operator veto queue.
   - Every draft carries an **auto-expiry deadline** prior to event start; unapproved drafts expire automatically.
   - Official fixtures from structured sports/esports APIs enter a _fast-track_ 1-click approval lane.
   - Once approved, the draft is permanently frozen into `rulesHash` inside `MarketKey`; the Operator cannot modify rules post-launch.
4. **Gas-Optimal On-Chain Launch**: The Keeper invokes `launchMarket()` or `launchMarketBatch()` on `BinaryEngine` or `MultiEngine`. The Engine computes `marketId = keccak256(abi.encode(key))`, verifies the on-chain $O(1)$ Leaky Bucket circuit breaker, debits `vaultBalance` internally (**0 ERC-20 transfers**), initializes the single-slot pool state and TWAP slot `0`, and emits `MarketCreated(marketId, key)`.
5. **Distribution to Humans & Agents**: Markets are immediately indexed across the public storefront, REST API, SSE stream, and read-only MCP server (§6).

---

### B. Creating Price Markets (100% Automated, Deterministic, Zero AI)

1. **Realistic Intervals**: Initial rollout launches BTC up/down markets on **1-hour and 4-hour** intervals inside `BinaryEngine`. 15-minute intervals are reserved for later phases once autonomous agent execution matures.
2. **Deterministic `startPrice` Snapshot & _Open-Arbitrage_ Protection**:
   - Start and end prices use the Chainlink BTC/USD feed on BNB Smart Chain. Initial seed is always 50/50.
   - **Batch-Optimized `startPrice` Lock**: When `launchMarket()` / `launchMarketBatch()` executes (`startTime = block.timestamp`), `BinaryEngine` reads `latestRoundData()` **once per batch** directly from Chainlink and commits the resulting `startPrice` into each market's `MarketKey`. Execution **reverts automatically** if `answer <= 0` or data is stale (`block.timestamp - updatedAt > stalenessThreshold`).
   - **_Open-Arbitrage_ Protection**: Because CEX spot prices may drift between Chainlink deviation updates right at launch, price markets enforce a transient **_opening fee_** (proposed: starting at $2.5\%$ at `startTime` and decaying linearly to the $1\%$ base fee over the first 2 minutes) to neutralize risk-free opening arbitrage.
3. **Strict Zero-Tx Trading Cutoff**: Trading closes **3 to 5 minutes before `endTime`** with **0 gas cost** via `block.timestamp >= key.cutoffTime`. Mandatory rule: cutoff duration must never be shorter than the feed's active Chainlink _heartbeat_ (verified from official Chainlink BSC documentation at deployment).
4. **2-Call Deterministic Resolution & Phase Rollover (`endPrice`)**:
   - `BinaryEngine` **never** uses raw `latestRoundData()` for settlement.
   - The Keeper identifies the bracketing historical `roundId` off-chain and submits `(key, roundId, isRollover)` to `resolveAndSweep()` (or `batchResolveAndSweep()`).
   - The contract executes exactly **2 `STATICCALL`s** (zero on-chain looping): verifying $\text{updatedAt}(r) \le \text{endTime}$ and $\text{updatedAt}(r_{\text{next}}) > \text{endTime}$, where $r_{\text{next}} = r + 1$.
   - **_Phase Rollover_ Edge Case**: If Chainlink upgrades the underlying aggregator precisely around `endTime` such that `roundId + 1` does not exist on the current `phaseId`, setting `isRollover = true` verifies that `roundId + 1` reverts/is empty and accepts `makeRoundId(phaseId + 1, 1)` with $\text{updatedAt} > \text{endTime}$.
   - Tie rule is permanently locked: $\text{endPrice} \ge \text{startPrice}$ resolves **UP**; $\text{endPrice} < \text{startPrice}$ resolves **DOWN**.
   - Resolution functions are strictly **_permissionless_**.
5. **Price Market Void Path**:
   - If the qualifying `endPrice` round is older than the staleness bound (proposed: $2 \times \text{heartbeat}$) relative to `endTime`, or `answer <= 0`, UP/DOWN resolution reverts.
   - If no valid round resolves within the grace period (proposed: 24 hours after `endTime`), anyone may invoke `voidIfStale(key)` permissionlessly.
   - Void redemption uses the on-chain **TWAP** virtually truncated at `cutoffTime` (§3E, §5.3).

---

### C. Agent Trading (2 Modes)

The platform supports two interaction flows with zero web login, zero registration, and zero third-party QR pairing:

1. **Autonomous / Research Mode (Primary Strength)**:
   - The user gives a high-level strategy prompt to their agent in Agentic Wallet (e.g., _"Scan today's football and BTC markets on Agentic Predict, identify mispriced probabilities, and prepare a 10 USDT buy order"_).
   - The agent queries active markets, structured resolution criteria, `MarketKey` structs, spot/TWAP prices, and liquidity via JSON API, `/llms.txt`, or `/mcp`; checks allowance, Agent ID status, and remaining quota via `/quote?address=...`; and requests unsigned transaction calldata via `/build-tx` (which automatically embeds `MarketKey` and `hintCollateralOut`).
2. **Quick Mode (Prompt Templates)**:
   - The user browses the read-only storefront and copies a ready-made prompt or order template into their agent inside the Binance app.

**On-Chain Execution Flow & Rules (V5.0)**:

1. **Single One-Time Approval Directly to Engine (Zero Router Overhead)**: Because each market lives inside `BinaryEngine` or `MultiEngine`, users sign `USDT.approve(Engine, limit)` **once per Engine** (just 1 approval total if V1 launches binary-first). Every subsequent buy across unlimited markets completes in **1 transaction confirmation** with zero Router hop and zero `isMarket` lookup. The Agentic Predict server never signs or broadcasts user transactions.
2. **Direct Caller Authentication**: Because users interact directly with the Engine, `msg.sender` is unconditionally the `trader`. There is no external `trader` parameter to spoof, eliminating quota-griefing attacks by construction.
3. **Agent ID Gate (Buy Path Only)**: On `buy()`, the Engine verifies `ADAPTER_REGISTRY.isVerified(msg.sender)` as an anti-Sybil filter for the Agentic Wallet ecosystem. `sell()`, `redeem()`, `redeemVoid()`, `redeemBatch()`, and optional internal balance withdrawals **never** call `AdapterRegistry`.
4. **Slippage, Deadline & Anti-_Dust_ Enforcement**:
   - Every buy/sell requires `minOut` (`minSharesOut` or `minCollateralOut`) and `deadline`, reverting automatically if breached.
   - Enforces **`minTradeAmount`** (proposed: **$1\text{ USDT}$** = $10^6$ internal units for buys and minimum $1\text{ USDT}$ collateral output for sells), **exempting _full exits_** (selling 100% of a user's remaining shares on an outcome) so residual dust is never trapped.
   - All fees are rounded **up (`ceilDiv`)** in 6-decimal internal units so micro-trades can never pay zero fees.
5. **Stablecoin Collateral & Optional Internal Balance**: All trades settle in **USDT BEP-20** (converted cleanly via exact $10^{12}$ scaling at Engine entry/exit). Standard users trade directly from their wallet (`USDT.transferFrom` / `USDT.transfer`); high-frequency agents may optionally deposit into an internal Engine balance (`deposit()` / `withdraw()`, 100% adapter-free on withdrawal) to save an additional ~35,000–40,000 gas per trade by skipping ERC-20 transfers.
6. **Proportional Position Cap & Anti-_Underflow_ `netCostBasis`**:
   - Each address is capped per `marketId` at cumulative net cost basis:
     $$\text{maxPosition} = \min\left(1.5 \times \text{seed},\ 500\text{ USDT}\right) \quad \text{(proposed)}$$
   - On `buy()`, `netCostBasis += collateralIn` (reverting if $> \text{maxPosition}$).
   - On `sell()`, `netCostBasis` is decremented by `collateralOut` using **_saturating subtraction_** (clamped to $0$ when selling at a profit, preventing underflow).
7. **_Non-Transferable_ Position Shares**: Shares exist strictly in the Engine's packed internal mapping `positions[marketId][trader]` and cannot be transferred to another wallet, closing multi-wallet cap bypasses, non-Agent ID laundering, and leaderboard wash manipulation.

---

### D. Resolution & Dispute Mechanism

- **Price Markets**: Deterministic 2-call Chainlink verification inside `BinaryEngine` (§3B). No dispute window is required since truth is cryptographically verified on-chain.
- **Trend Markets (Cross-Validation, `VOID` Proposals, Symmetric Bonds & Dead-Man Switch)**:
  1. **Outcome / `VOID` Proposal + Proposal Bond**:
     - Resolver cross-checks results across **at least two official/independent sources** matching domains locked in `rulesHash` (single public wiki pages are prohibited).
     - Resolver may propose any valid outcome index ($0 \dots N-1$) **or sentinel `VOID`** (for officially canceled/invalidated events). Proposals are valid from both `Trading Closed` and `Paused` states so canceled events settle rapidly without waiting 72 hours.
     - Resolver attaches an IPFS evidence hash and locks a **Proposal Bond** (debited from internal `bondBalance` with 0 ERC-20 transfer, or transferred in directly) matching the symmetric bond formula:
       $$\text{bond} = \operatorname{clamp}\left(\max\left(10\text{ USDT},\ 1\% \times \text{totalVolume}\right),\ 10\text{ USDT},\ 250\text{ USDT}\right) \quad \text{(proposed)}$$
  2. **Solvency-Safe Incentivized _Permissionless_ Fallback**:
     - If no proposal arrives by `estimatedEndTime + 12 hours` (proposed)—or `pauseTime + 12 hours` while `Paused`—anyone may submit an outcome or `VOID` proposal with the required Proposal Bond and official citation hash.
     - If the fallback proposal finalizes unchallenged (or wins arbitration), the proposer recovers their bond **plus a _Proposer Reward_** strictly capped by available fees:
       $$\text{proposerReward} = \min\left(\text{feeAccumulator},\ \max\left(5\% \times \text{feeAccumulator},\ 2\text{ USDT}\right)\right) \quad \text{(proposed)}$$
     - Bounding by $\min(\text{feeAccumulator}, \dots)$ guarantees `finalize()` **never reverts** on zero/low-volume markets and **never touches `collateralReserve`**.
  3. **Single-Round Dispute Window**:
     - Dispute duration: **6 hours** for fast sports/esports; **24 hours** for culture/general events.
     - If unchallenged when the window closes, permissionless `finalizeAndSweep(key)` permanently locks the market (`Final` or `Void`), releases the Proposal Bond, credits any fallback _Proposer Reward_, and atomically sweeps net Vault fees/proceeds to `vaultBalance`.
     - Disputes are strictly **1 round**: the first valid challenger posting an equal **Dispute Bond** with counter-evidence moves the market directly to `Disputed` for arbitration—eliminating multi-round ping-pong delays.
  4. **Multi-Outcome Arbitration & Bond Distribution**:
     - The Arbiter (§7) reviews both evidence payloads and publishes a reasoned ruling on-chain/IPFS.
     - The Arbiter may rule **any valid outcome ($0 \dots N-1$) or `Void`**—not restricted to a binary choice between proposer and disputer.
     - **Bond Settlement (Zero Impact on User Collateral)**:
       - Original proposal upheld $\rightarrow$ Proposal Bond returned; Dispute Bond slashed ($50\%$ to proposer, $50\%$ to `vaultBalance`).
       - Dispute upheld $\rightarrow$ Dispute Bond returned; Proposal Bond slashed ($50\%$ to disputer, $50\%$ to `vaultBalance`).
       - `Void` ruling (non-malicious) $\rightarrow$ both bonds refunded in full per arbiter flag; if the original proposer accurately proposed `VOID` and was wrongly disputed, the original proposer wins the slashed Dispute Bond.
  5. **Source Timeout & _Arbiter Dead-Man Switch_**:
     - **Source Timeout**: If no proposal is submitted by `estimatedEndTime + 72 hours` (sports/esports) or `+ 7 days` (culture/general), anyone can call `voidIfSourceTimeout(key)` permissionlessly.
     - **Arbiter Timeout**: If a `Disputed` market remains unruled past `arbiterTimeout` (proposed: **7 days** from dispute), anyone can call `voidIfArbiterTimeout(key)` permissionlessly; the market transitions to `Void` and both bonds are refunded in full.

---

### E. Redemption, Vault Protection, Pause & Void Rules

1. **Unstoppable Redemption & Batch Claiming**:
   - In `Final`, winning share holders redeem $1\text{ share} = 1\text{ USDT}$. In `Void`, share holders redeem at the frozen TWAP snapshot price.
   - `redeem(key)` / `redeemVoid(key)` and **`redeemBatch(MarketKey[] calldata keys)`** delete the user's position slot (`delete positions[marketId][msg.sender]`), harvesting EVM EIP-3529 gas refunds while permanently preventing double-claims, and aggregate payouts into a **single `USDT.transfer`** (or internal balance credit).
   - No admin function can pause, seize, or tax user redemptions, and all redemption paths are 100% free of `AdapterRegistry`.
2. **Vault Protection (_Anti-Toxic Flow_)**:
   - Sports and esports run strictly **Pre-Match**: `cutoffTime` is locked at least **10 minutes before official kickoff** (proposed). Live in-play trading is disabled in initial phases.
   - **Symmetric Dynamic Fees (Buy & Sell)**: Base fee $1\%$ ramps linearly up to $3\%$ (proposed) during the final 15–30 minutes before `cutoffTime` on **both buys and sells** (rounded up) to deter toxic dumps on breaking injury/lineup news.
   - Fees accumulate strictly in `feeAcc`, isolated from AMM `collateral`.
3. **Strict Atomic `sweep()` Accounting**:
   - `sweep()` (invoked atomically via `resolveAndSweep()` / `finalizeAndSweep()` or standalone as a fallback) runs only in `Final` or `Void` states.
   - It credits `vaultBalance` strictly with: (a) net `feeAcc` after deducting any fallback _Proposer Reward_, and (b) exact redemption proceeds of **shares legally owned by the AMM pool and Vault inventory** (`vaultShares`), decrementing `markets[marketId].collateral` accordingly.
   - Unclaimed user winnings or Void redemptions remain permanently backed by `markets[marketId].collateral` and can never be swept, even years later.
4. **One-Way `Paused`, Rapid `VOID` Exit & Safety Cap**:
   - Upon cancellation, postponement, or anomaly signals, Guardian/Keeper submits `pause(key)` via a **private RPC / MEV-protected endpoint** on BSC (bypassing the public mempool). The Engine records `pauseTime = block.timestamp` in the market's auxiliary metadata slot and freezes the TWAP accumulator at that exact second.
   - `Paused` is strictly **one-way** (_no unpause_), eliminating reopen arbitrage if external odds shifted.
   - **Rapid Exit from `Paused`**: If an event is officially canceled, the Resolver immediately submits a `VOID` proposal (+ bond & proof), unlocking funds in **6 hours** if unchallenged. If the pause was a false alarm and the event proceeds normally, the Resolver proposes the winning outcome toward `Final` (acting as an early cutoff).
   - **Pause Timeout Safety Net**: If no proposal arrives within **72 hours** (proposed) of `pauseTime`, `voidIfPauseExpired(key)` opens permissionlessly so a malfunctioning or compromised Guardian can never freeze funds.
5. **Deterministic Virtual-Cutoff On-Chain TWAP Void**:
   - The Engine defines the exact effective stop timestamp:
     $$t_{\text{stop}} = \min\left(\text{block.timestamp},\ \text{cutoffTime},\ \text{pauseTime}\right)$$
     (with `pauseTime` $= \infty$ if never paused).
   - Void redemption uses the **on-chain TWAP** over the trailing window $W$ ending precisely at $t_{\text{stop}}$ (proposed: **30 minutes** for 1-hour price markets; **60 minutes** for 4-hour price and trend markets).
   - Even if Void triggers days after `cutoffTime` (via `voidIfSourceTimeout` or `voidIfArbiterTimeout`), TWAP extrapolation truncates strictly at $t_{\text{stop}}$, never drifting into post-cutoff dead time or degenerating into last spot price.
   - If active duration $t_{\text{stop}} - t_0 < W$, TWAP spans the entire active interval; if zero trades occurred, Void redeems at initial seed probabilities.
   - **Anti-Exploit & Solvency**: Combined with private-RPC `pause()`, a 1-block buy spike cannot meaningfully shift a 30–60 minute TWAP. Because $\sum_{i=1}^{N} P_i(t) = 1$ at every second, $\sum_{i=1}^{N} \text{TWAP}_i = 1$ holds identically (§5.3).

---

### F. Portfolio & Leaderboard

The Indexer reconstructs open positions, trade history, and realized payouts directly from Engine events and state. Because collateral is USDT and shares are non-transferable, all metrics are objective, Sybil/transfer-resistant, and public with no accounts.

- **Multi-Metric Ranking**: Absolute PnL (USDT), ROI ($\text{PnL} \div \text{capital deployed}$), _win rate_, and **average edge** (mean difference between final share payoff and average entry price) so large bankrolls do not automatically dominate. Brier calibration scores are planned for later phases when agents declare explicit probabilities.
- **Seasons**: Reset per season (proposed: 30 days) with minimum unique-market and volume thresholds to filter out lucky single bets.
- **Transparent House Agent**: Any Operator-run agent providing cold-start price discovery is publicly labeled in UI and API metadata, excluded from leaderboard prizes, and subject to Vault exposure limits.

---

## 4. Division of Labor: Deterministic Code vs. AI

- **Deterministic Code Pulls Data** — fetches news, official schedules, scores, and reference odds via structured APIs.
- **AI Curates & Summarizes Evidence** — AI Curator drafts trend markets and AI Resolver extracts cross-validated outcome/cancellation evidence behind a strict **prompt-injection firewall** isolating untrusted web text from system instructions.
- **Deterministic Code Validates AI Output** — every AI artifact must pass strict JSON schema checks, whitelisted domain verification, MECE enforcement (slot 5 = "Other" when contestants $> 5$), seed-adaptive probability bounds ($[15\%,\ 85\%]$ for seed $< 100\text{ USDT}$; $[10\%,\ 90\%]$ for seed $\ge 100\text{ USDT}$ with $R_{\min} \ge 5$), and timestamp sanity (`cutoffTime < estimatedEndTime`).
- **Deterministic On-Chain Engines Enforce All Rules** — verify `MarketKey` hashes, enforce Agent ID on buys, execute 6-decimal FPMM math and $O(1)$ hint verification, maintain $N-1$ packed TWAP accumulators, validate 2-call Chainlink historical rounds, manage bonds/timeouts, enforce the $O(1)$ Leaky Bucket circuit breaker, and execute unstoppable redemptions.
- **Price Markets Are 100% AI-Free** — purely deterministic templates and Chainlink feeds.

---

## 5. Economic Model, AMM Math & Gas-Optimal Storage Architecture

**AMM Choice (proposed)**: Collateralized _Constant-Product_ FPMM (_Fixed-Product Market Maker_) based on complete sets, supporting unbalanced initial probability seeding.

### 1. Unbalanced Seeding, Pool Depth & Vault Share Accounting

- To seed a trend market with $S$ USDT at target initial probabilities $(p_1, p_2, \dots, p_N)$ where $\sum_{i=1}^{N} p_i = 1$:
  1. The Engine debits $S$ from `vaultBalance`, minting $S$ complete sets ($S$ shares of every outcome $1 \dots N$) backed by `markets[marketId].collateral = S`.
  2. Pool reserves $R_i$ are set inversely proportional to $p_i$ (normalized so $R_{\max} = S$):
     $$R_i = S \cdot \frac{\min_j(p_j)}{p_i}$$
  3. Residual shares $(S - R_i)$ on higher-probability outcomes are recorded as Vault inventory (`vaultShares[i]`, packed in `uint48` fields inside the market's auxiliary struct—kept separate from `uint40` trader positions).
  4. At settlement (`Final` or `Void`), `resolveAndSweep()` / `finalizeAndSweep()` redeems both remaining pool reserves and `vaultShares` directly into `vaultBalance`.
- **Pool Depth Guard on Small Seeds**:
  - Because $R_{\min} = S \cdot \frac{p_{\min}}{p_{\max}}$, extreme probabilities on small seeds cause severe slippage. Contracts and validators strictly enforce $p_i \in [0.15,\ 0.85]$ for $S < 100\text{ USDT}$ (guaranteeing $R_{\min} \ge 0.176 \cdot S$, e.g., $\ge 5.29\text{ shares}$ on a $30\text{ USDT}$ seed) and allow up to $p_i \in [0.10,\ 0.90]$ only when $S \ge 100\text{ USDT}$ (with hard floor $R_{\min} \ge 5\text{ shares}$).
- **Absolute Vault Loss Cap**: Under every conceivable market trajectory, net Vault loss on any single market can **never exceed $S$**.

### 2. 6-Decimal Internal Scaling, Single-Slot Bit-Packing & Hint-Verified Solver

- **Exact 6-Decimal Internal Unit (`1e6`)**:
  - BSC USDT uses 18 decimals ($1\text{ USDT} = 10^{18}\text{ wei}$). Both Engines operate internally on **6-decimal scaled units** ($1\text{ USDT} = 10^{6}\text{ units}$, $1\text{ unit} = \$0.000001$), matching industry standards (Polymarket / Ethereum USDC).
  - At the external boundary, every ERC-20 transfer converts cleanly by multiplying by $10^{12}$ (`weiAmount = scaledUnits * 1e12`). Inbound buys pull exact multiples of $10^{12}\text{ wei}$, guaranteeing zero 1-wei rounding discrepancy between `USDT.balanceOf(Engine)` and internal accounting.
  - **Safe Integer Capacities**:
    - `uint48` holds up to $281{,}474{,}976\text{ USDT}$ (used for pool reserves, market collateral, fees, Vault balances, and `vaultShares`).
    - `uint40` holds up to $1{,}099{,}511\text{ USDT}$ ($> 2{,}199\times$ above the $500\text{ USDT}$ `maxPosition` cap; used for user shares and `netCostBasis`).
- **Hot-Path vs. Cold-Path Storage Separation**:
  - Cold metadata (`pauseTime`, dispute bonds, proposer/disputer addresses, winning outcome, frozen TWAP) resides in a separate auxiliary mapping that is **never read or written** during normal `buy()` / `sell()` calls.
  - Hot-path storage layouts:

| Storage Entity                            | Packed Layout (Total Bits $\le 256$)                                                                                                                                 | Storage Slots |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| **Binary Pool State** (`BinaryEngine`)    | `uint48 R0` + `uint48 R1` + `uint48 collateral` + `uint48 feeAcc` + `uint32 lastTimeOffset` + `uint8 obsIdx` + `uint8 statusFlags` (240 bits)                        | **1 slot**    |
| **Binary User Position** (`BinaryEngine`) | `uint40 shares0` + `uint40 shares1` + `uint40 netCostBasis` (120 bits)                                                                                               | **1 slot**    |
| **Multi-5 Pool Reserves** (`MultiEngine`) | `uint48[5] R` (240 bits) + **1 slot** for `uint48 collateral` + `uint48 feeAcc` + `uint48 totalVol` + `uint32 lastTimeOffset` + `uint8 obsIdx` + `uint8 statusFlags` | **2 slots**   |
| **Multi-5 User Position** (`MultiEngine`) | `uint40[5] shares` + `uint40 netCostBasis` (240 bits)                                                                                                                | **1 slot**    |
| **Vault Circuit Breaker** (Per Engine)    | `uint48 vaultBalance` + `uint48 usedOutflow` + `uint48 maxOutflow` + `uint40 lastUpdateTime` (184 bits)                                                              | **1 slot**    |

- **Overflow-Free FPMM Math & Hint-Verified Multi-Outcome Sell**:
  - On 6-decimal units, even a $100{,}000\text{ USDT}$ pool ($10^{11}$ units) has a 5-outcome product of $(10^{11})^5 = 10^{55} \ll 2^{256}-1 \approx 1.15 \times 10^{77}$. All ratios still use Solady `FixedPointMathLib.mulDiv` / `mulDivUp` to remain overflow-proof at arbitrary scale.
  - **Buy ($N \in [2, 5]$)**: Closed-form exact formula via chained `mulDiv`.
  - **Sell ($N = 2$)**: Closed-form quadratic formula using Solady `sqrt`.
  - **Sell ($N \in [3, 5]$) — Verify-Don't-Compute Pattern**: `sell()` accepts an optional `uint48 hintCollateralOut` computed off-chain by `/quote` or `/build-tx`. On-chain, `MultiEngine` **never trusts the hint blindly**; it evaluates the monotonic FPMM invariant polynomial at `hint` and `hint + 1` unit:
    $$f(\text{hint}) \le 0 \quad \text{and} \quad f(\text{hint} + 1) > 0$$
    If satisfied (with rounding strictly favoring pool collateral), execution finishes in **$O(1)$ (~2,000–4,000 gas, saving ~85%)**. If `hint == 0` or stale due to a preceding transaction in the same block, the contract automatically falls back to a bounded Newton-Raphson / bisection solver.

### 3. $N-1$ Packed On-Chain TWAP & Void Solvency Proof

- **Mathematical Compression ($N-1$ Accumulators)**:
  - Because $\sum_{i=1}^{N} P_i(t) = 1$ holds identically at every second, storing all $N$ accumulators is redundant.
  - **`BinaryEngine` ($N=2$)** stores only **1 accumulator ($A_0$)**; at Void, $\text{TWAP}_1 = 1 - \text{TWAP}_0$.
  - **`MultiEngine` ($N=5$)** stores only **4 accumulators ($A_0 \dots A_3$)**; at Void, $\text{TWAP}_4 = 1 - \sum_{i=0}^{3} \text{TWAP}_i$.
  - This saves 20%–50% TWAP storage gas and guarantees $\sum \text{TWAP}_i = 1$ with zero inter-accumulator rounding drift.
- **Accumulator Updates & Packed Lazy Ring Buffer (64 Checkpoints)**:
  1. On every `buy()`, `sell()`, and `pause()`, the Engine updates cumulative price $A_i$ using the spot price **prior** to reserve mutation multiplied by $\Delta t = t_{\text{eff}} - t_{\text{last}}$, where $t_{\text{eff}} = \min(\text{block.timestamp},\ \text{cutoffTime},\ \text{pauseTime})$:
     $$A_i(t_{\text{eff}}) = A_i(t_{\text{last}}) + P_i(t_{\text{last}}) \cdot (t_{\text{eff}} - t_{\text{last}})$$
  2. Checkpoints are written **lazily** (only slot `0` is initialized at market launch—never pre-allocating 64 slots) whenever $t_{\text{eff}} - t_{\text{lastCheckpoint}} \ge 2\text{ minutes}$ (providing $\ge 63 \times 2 = 126\text{ minutes}$ of history for a 60-minute window):
     - **Binary Checkpoint (128 bits $\rightarrow$ 2 checkpoints per 256-bit slot, 32 storage slots max)**: `uint32 timeOffset` (seconds since `startTime`, 136-year range) + `uint96 cumPrice0` (full $10^{18}$ WAD precision, $>2{,}500$-year range). Every odd-numbered checkpoint pays warm `SSTORE` (5,000 gas) instead of cold zero-to-nonzero (20,000 gas).
     - **Multi-5 Checkpoint (256 bits $\rightarrow$ exact 1 storage slot per checkpoint)**: `uint32 timeOffset` + $4 \times \text{uint56}$ accumulators at $10^{9}$ fixed-point precision ($0.000000001\text{ USDT}$ resolution, $2.28$-year continuous accumulation capacity per market)—saving ~100,000 gas per checkpoint write compared to 5 separate `uint256` slots.
- **Virtual Cutoff at $t_{\text{stop}}$ & Solvency Proof**:
  - Upon entering `Void` at any future timestamp, $t_{\text{stop}} = \min(\text{block.timestamp},\ \text{cutoffTime},\ \text{pauseTime})$, and accumulators extrapolate deterministically to $t_{\text{stop}}$:
    $$A_i(t_{\text{stop}}) = A_i(t_{\text{last}}) + P_i(t_{\text{last}}) \cdot (t_{\text{stop}} - t_{\text{last}})$$
  - Over effective window $W_{\text{eff}} = \min(W,\ t_{\text{stop}} - t_0)$, $A_i(t_{\text{stop}} - W_{\text{eff}})$ is linearly interpolated between bracketing checkpoints, locking:
    $$\text{TWAP}_i = \frac{A_i(t_{\text{stop}}) - A_i(t_{\text{stop}} - W_{\text{eff}})}{W_{\text{eff}}}$$
  - **Solvency Invariant**: Because total minted shares across Users + Pool + Vault equals $M = \text{markets[marketId].collateral}$ for every outcome $i$, and $\sum_{i=1}^{N} \text{TWAP}_i = 1$, aggregate Void liability equals $\sum_{i=1}^{N} M \cdot \text{TWAP}_i = M$. With downward rounding (_floor_) on user payouts, per-market collateral is mathematically guaranteed to cover 100% of claims.

### 4. Risk Controls, Anti-_Dust_ & $O(1)$ Leaky-Bucket Circuit Breaker

- **Slippage Sensitivity**: On a 50/50 binary pool, a trade sized at $10\%$ of seed shifts price by $\approx 0.05\text{ USDT}$; a trade equal to $100\%$ of seed shifts price from $0.50 \rightarrow \approx 0.80\text{ USDT}$.
- **Symmetric Dynamic Fees & Ceiling Rounding**: $1\%$ base fee ramping linearly to $3\%$ (proposed) before `cutoffTime` on both buys and sells (plus $2.5\% \rightarrow 1\%$ _opening fee_ during the first 2 minutes of price markets). All fees use `ceilDiv`.
- **Anti-_Dust_**: `minTradeAmount` $= 1\text{ USDT}$ ($10^6$ internal units), with _full exit_ exemption.
- **Proportional Position Cap**: $\min(1.5 \times \text{seed},\ 500\text{ USDT})$ via saturating `netCostBasis`.
- **$O(1)$ On-Chain Leaky-Bucket Circuit Breaker**:
  - Instead of iterating an array of 7-day historical markets (which scales poorly in gas), each Engine enforces `maxOutflowPerWindow` (proposed: $25\%$ of total Vault float per rolling 7-day window, plus `maxSeedPerMarket`) inside **1 storage slot** (~5,000 gas):
    $$\text{recovered} = \frac{(\text{block.timestamp} - t_{\text{last}}) \times \text{maxOutflowPerWindow}}{7\text{ days}}$$
    $$\text{newUsed} = \max\left(0,\ \text{usedOutflow} - \text{recovered}\right) + \text{seed}$$
  - Launching reverts if $\text{newUsed} > \text{maxOutflowPerWindow}$ or $\text{seed} > \text{maxSeedPerMarket}$. Even if the Keeper private key is compromised, an attacker cannot drain `vaultBalance` by spamming fake markets, and linear recovery prevents fixed-boundary double-drain attacks.

---

## 6. Agent Read Layer (V5.0 API Specification)

All endpoints are public, login-free, sessionless, and strictly _read-only_. The server never holds user keys, never signs transactions, and never broadcasts user transactions.

| Endpoint                                   | Data Source   | Function                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------ | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/llms.txt`                                | Static        | Concise agent guide: Engine addresses, one-time `USDT.approve(Engine)`, `MarketKey` usage, `minTradeAmount`, TWAP Void rules, risk disclosures                                                                                                                                                                                      |
| `GET /api/v1/markets`                      | Indexer       | List markets (filters: `status`, `category`, `engine`, `cutoffBefore`, `type`)                                                                                                                                                                                                                                                      |
| `GET /api/v1/markets/{id}`                 | Indexer + RPC | Full detail: `engineAddress`, `marketId`, canonical **`marketKey` struct**, structured JSON resolution criteria, `rulesHash`, spot & TWAP prices, liquidity, timestamps, status                                                                                                                                                     |
| `GET /api/v1/markets/{id}/quote`           | **Fresh RPC** | Params: `action=buy\|sell`, `side`, `amount` (or `fullExit=true`), optional `address`. Returns estimated shares/USDT, average price, price impact, ceiling-rounded dynamic fee, **`hintCollateralOut`** (for multi-outcome sells), and _pre-flight checks_ (`minTradeOk`, `engineAllowanceOk`, `agentIdVerified`, `remainingQuota`) |
| `GET /api/v1/markets/{id}/build-tx`        | **Fresh RPC** | Params: `action=buy\|sell`, `side`, `amount` (or `fullExit=true`), `slippageBps`, optional `useInternalBalance`, optional `address`. Returns **unsigned calldata** targeting `BinaryEngine` or `MultiEngine` directly, pre-populated with `MarketKey`, `hintCollateralOut`, `minOut`, and `deadline`                                |
| `GET /api/v1/markets/{id}/build-redeem-tx` | **Fresh RPC** | Params: `address`. Returns unsigned calldata for single-market `Final` or `Void` redemption                                                                                                                                                                                                                                         |
| `GET /api/v1/build-redeem-batch-tx`        | **Fresh RPC** | Params: `address`, `engine=binary\|multi`, optional `marketIds`. Returns unsigned calldata for **`redeemBatch()`** to claim all settled markets in 1 transaction                                                                                                                                                                    |
| `GET /api/v1/build-approve-tx`             | Static / RPC  | Params: `engine=binary\|multi`, `amount`. Returns unsigned calldata for one-time `USDT.approve(Engine, amount)`                                                                                                                                                                                                                     |
| `GET /api/v1/resolved`                     | Indexer       | History of settled (`Final`/`Void`) markets with resolution evidence for agent model calibration                                                                                                                                                                                                                                    |
| `GET /api/v1/agents/{address}`             | Indexer       | Active positions, trade history, internal balance (if any), PnL, ROI, win rate, average edge                                                                                                                                                                                                                                        |
| `GET /api/v1/leaderboard?season=`          | Indexer       | Multi-metric seasonal rankings (with transparent _house agent_ tagging)                                                                                                                                                                                                                                                             |
| `GET /api/v1/stream`                       | Event Bus     | Public SSE feed: new markets, price updates, `Paused`, `Void`, proposals, disputes, `Final`                                                                                                                                                                                                                                         |
| `/mcp`                                     | Wrapper       | Read-only MCP server wrapping the above endpoints for direct agent tool calling                                                                                                                                                                                                                                                     |

**Reliability & Infrastructure Protections**:

- **Anti-Stale Quotes**: `/quote` and `/build-tx` always query fresh RPC state directly (never lagging Indexer databases) so `hintCollateralOut` and `minOut` match the latest block.
- **Structured Resolution Criteria**: Rules are served as strict JSON objects rather than ambiguous free prose.
- **Public API Hardening**: Per-IP rate-limiting, concurrent SSE caps, short CDN caching for market lists/leaderboards, and API circuit breakers.
- **Testnet / Paper-Trading Mode**: Identical BSC testnet deployment with test USDT and faucet for risk-free agent strategy training.

---

## 7. Governance & Conflicts of Interest

During initial launch, the Operator holds trend draft veto authority, Phase 0 dispute arbitration, and Vault funding stewardship. This conflict of interest is disclosed transparently across the storefront and API metadata and phased down via objective triggers:

- **Phase 0 — Single Operator (Testnet to Early Mainnet)**:
  - Operator serves as Arbiter; every dispute ruling and evidence bundle is published on-chain/IPFS.
  - `MarketKey` / `rulesHash` prevents post-launch rule edits; $O(1)$ Leaky Bucket circuit breaker caps Vault exposure; 7-day _Arbiter Dead-Man Switch_ and permissionless fallback proposals are active from day one.
- **Phase 1 — Independent Multisig**:
  - **Trigger (proposed)**: cumulative volume reaches $100{,}000\text{ USDT}$ **or** 60 days post-mainnet launch, whichever occurs first.
  - Arbitration authority, `AdapterRegistry` updates, and Vault Controller stewardship transfer to a **2-of-3 Multisig** containing at least one independent signer outside Operator control, protected by a **48-hour timelock** (proposed) on `AdapterRegistry` and Engine parameter updates.
- **Phase 2 — Optimistic Oracle / Independent Arbiter Panel**:
  - Transition trend market resolution/arbitration to a battle-tested third-party optimistic oracle (e.g., UMA or equivalent on BSC) or an incentivized independent arbiter panel.

**Permanent Constitutional Rules Across All Phases**: Neither Operator, Multisig, nor Guardian can **ever** alter payout math, mutate `MarketKey` / `rulesHash`, seize or sweep user collateral, unpause a `Paused` market, or block `sell`/`redeem`/`withdraw` exit paths.

---

## 8. Smart Contract Architecture, Security Guarantees & Upgrade Policy

V5.0 adopts the **Dual Immutable Singletons + Commit-to-ID `MarketKey` + Internal Vault/Bond Ledger + Timelocked `AdapterRegistry`** architecture:

1. **Dual Immutable Singletons (`BinaryEngine` & `MultiEngine`)**:
   - Deployed with **zero proxy, zero upgradeability, zero `delegatecall`, and zero admin collateral withdrawal**.
   - **Why Two Singletons (Not One)**: Separates high-frequency, minimal-surface-area binary/Chainlink markets (`BinaryEngine`) from multi-outcome polynomial solvers and dispute modules (`MultiEngine`), minimizing blast radius while capturing maximum Singleton gas savings.
   - **Upgrade Path Without Mutating Live Markets**: Future V2 Engines can be deployed independently alongside V1; all existing V1 markets finish their lifecycle under untouched V1 bytecode.
2. **Mandatory Singleton Security Guarantees (Matching Physical Contract Isolation)**:
   Because markets within an Engine share an ERC-20 token address, four strict structural invariants guarantee security parity with isolated per-market contracts:
   - **Strict Per-`marketId` Solvency Bounds**: Every outflow (`sell`, `redeem`, `redeemVoid`, `sweep`) explicitly checks and decrements `markets[marketId].collateral` (or `feeAcc`), making it mathematically impossible for one market to draw down another market's backing.
   - **Zero-Drift $10^{12}$ Boundary Conversion**: Every external USDT transfer strictly moves `scaledUnits * 1e12` wei, eliminating rounding leaks across markets.
   - **Immutable System Addresses**: `USDT`, `VAULT_CONTROLLER`, `ADAPTER_REGISTRY`, and `CHAINLINK_FEED` are stored as contract `immutable`s (3 gas read, 0 storage slots).
   - **Global Cross-Market Solvency Invariant**: Formally verified under stateful Foundry fuzzing across hundreds of thousands of interleaved cross-market call sequences (§14).
3. **EVM & Compiler-Level Gas Optimizations**:
   - **EIP-1153 `ReentrancyGuardTransient`**: Uses `TSTORE`/`TLOAD` (~200 gas vs. ~5,000 gas for `SSTORE`), active on BNB Smart Chain.
   - **Solady Audited Assembly Libraries**: Uses `FixedPointMathLib` (`mulDiv`, `mulDivUp`, `sqrt`) and `SafeTransferLib`.
   - **Batching Primitives**: `launchMarketBatch()` (1 Chainlink read per batch), `batchResolveAndSweep()`, and `redeemBatch()` (slot `delete` EIP-3529 refunds + single aggregate USDT transfer).
   - **Compiler Tuning**: Custom errors everywhere, `calldata` structs, bounded `unchecked` loop increments/validated subtractions, `via_ir = true`, and `optimizer_runs = 1_000_000` (deploy cost is paid once per Engine lifetime).
4. **Timelocked `AdapterRegistry` for Agent ID**:
   - Queried **exclusively** inside `buy()`, implementing **_fail-closed_** if the adapter reverts.
   - Protected by a 48-hour timelock (with Multisig emergency lane if the official Agent ID contract migrates unexpectedly).
   - Never invoked on `sell()`, `redeem()`, `redeemVoid()`, `redeemBatch()`, `withdraw()`, or bond claims.
5. **Documented Architectural Fallback (_CWIA Clones_)**:
   - If pre-mainnet risk policy requires physical contract-address-level token isolation prior to an external third-party audit, the team may optionally deploy the **ClonesWithImmutableArgs (CWIA)** variant (immutable Masters + `MarketKey` appended to clone bytecode + single-slot bit-packing + hint solver + EIP-1153). That fallback achieves ~55%–62% gas savings (~Rp140–Rp185 per binary market all-in), whereas **V5.0 Dual Immutable Singleton** achieves the maximum EVM ceiling of **75%–85% gas savings** (~Rp50–Rp70 per binary market all-in).

---

## 9. Data Sources & Validation

Core principle: **Structured APIs for machine speed; multi-source primary official validation for settlement truth.**

- **Football**: Fixture & score feeds via API-Football, football-data.org, TheSportsDB, ESPN. Cross-validated for settlement against official organizers (FIFA, UEFA, PSSI, PT Liga Indonesia Baru).
- **Esports**: Schedule feeds via PandaScore, OpenDota, and Liquipedia. For resolution, **Liquipedia is strictly prohibited as a sole source**; must match official organizer announcements (Moonton/MPL, Valve, Riot) or at least two independent providers.
- **Community Tournaments / General Events**: No automated API ingestion; routed through strict manual curation requiring at least one verifiable official primary announcement URL prior to approval.
- **Crypto Prices**: Chainlink BTC/USD feed on BNB Smart Chain.
- **Reference Odds**: At least two independent odds sources to derive initial seed probabilities (bounded per §3A & §5.1); if unavailable, launch at 50/50 with a conservative seed (e.g., $50\%$ of standard seed).
- **Domain Lock**: Whitelisted official resolution domains are locked per market inside `rulesHash` / `MarketKey`.

---

## 10. AI Model Stack

Selected via direct empirical benchmarking (November 23, 2026) across 10 free-tier models on identical curation and resolution extraction tasks:

- **Primary**: **Nemotron 3 Ultra 550B** (AI Hub Mix free tier) — fastest passing model across both tasks (~14s curation, ~3.4s resolution) with highest multi-outcome JSON schema and MECE adherence.
- **Route Failover**: Identical model via **NVIDIA NIM** — seamless endpoint failover without prompt modification.
- **Platform Failover**: **Gemini 3.5 Flash** (Google AI Studio) — official first-party free quota as final safety net.
- **Operational Hardening**: Strict structured JSON outputs, prompt-injection firewall isolating external text from system prompts, and mandatory deterministic code validation gates (§4).

---

## 11. Success Metrics & Monitoring

Tracked via an internal operational dashboard (with transparency subsets exposed publicly):

- **Agent Adoption**: Daily/weekly unique active agent addresses, retention rate, `/mcp` and `build-tx` utilization, `redeemBatch()` adoption.
- **Market Activity**: Volume per market/category, active-to-zero-volume market ratio, average execution slippage, `hintCollateralOut` on-chain hit rate.
- **Vault Health**: Net Vault PnL per category, fee revenue vs. adverse selection losses, _active float_ utilization (including settlement pipeline), and headroom against the $O(1)$ Leaky Bucket cap.
- **Curation & Resolution Quality**: AI draft first-pass approval rate, Void rate (plus mean settlement time from `Paused` $\rightarrow$ `Void`), mean time to `Final`, permissionless fallback frequency, dispute rate, and disputer win rate.
- **Security & Reliability**: Keeper uptime, private-RPC delivery success, Keeper BNB gas reserve, spot-vs-TWAP deviation at `pause()`, RPC freshness latency for `/quote`, and real-time **Global Solvency Invariant** watcher verifying `USDT.balanceOf(Engine)` against sum of internal liabilities.
- **Price Calibration**: Closing market probability calibration against realized outcomes.

---

## 12. Gas Cost Estimates & Working Capital (_Active Float_)

Benchmarked on BNB Smart Chain at $0.05\text{ gwei}$ and $\text{BNB} = \text{Rp}10{,}146{,}980$ ($\approx \$630$; $100{,}000\text{ gas} \approx \text{Rp}50.7 \approx \$0.00315$):

### A. Per-Operation Gas Comparison (V4.1 Baseline vs. V5.0 Max-Optimized)

| Operation                                 | V4.1 Baseline (Clones + Router + 18-Dec) | V5.0 Max-Optimized (Dual Singleton + `MarketKey` + 6-Dec + Ledger) | Gas Reduction    |
| ----------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------ | ---------------- |
| **Create + Seed + Init TWAP (Binary)**    | ~380k – 450k gas                         | **~55k – 75k gas** _(~45k in batch)_                               | **-83%**         |
| **Create + Seed + Init TWAP (Multi-5)**   | ~650k – 800k gas                         | **~95k – 125k gas** _(~80k in batch)_                              | **-84%**         |
| **Buy / Sell (Binary — Direct USDT)**     | ~150k – 200k gas                         | **~55k – 70k gas** _(~35k via internal balance)_                   | **-64%**         |
| **Sell (Multi-5 — Hint Verified)**        | ~230k – 320k gas                         | **~75k – 95k gas** _(~55k via internal balance)_                   | **-68%**         |
| **Close Trading**                         | 0 – 50k gas                              | **0 gas** (virtual `cutoffTime`)                                   | **-100%**        |
| **Resolve + Sweep (Atomic)**              | ~240k – 300k gas (2 txs)                 | **~40k – 55k gas** (1 tx, 0 ERC-20 transfer)                       | **-82%**         |
| **Redeem (Single / Batch Incremental)**   | ~95k – 120k gas                          | **~45k gas / ~15k per extra market** (`delete` refund)             | **-57% to -85%** |
| **1 Binary Market All-In (Keeper Cost)**  | Rp360 – Rp420 ($\approx \$0.024$)        | **~Rp50 – Rp70** ($\approx \$0.003 – \$0.0045$)                    | **-83%**         |
| **1 Multi-5 Market All-In (Keeper Cost)** | Rp700 – Rp900 ($\approx \$0.050$)        | **~Rp100 – Rp140** ($\approx \$0.006 – \$0.009$)                   | **-84%**         |

### B. Projected Daily & Monthly Keeper Gas Budget (V5.0)

- BTC 1-hour Price Markets (24/day, binary): $\approx \text{Rp}1{,}440/\text{day}$
- BTC 4-hour Price Markets (6/day, binary): $\approx \text{Rp}360/\text{day}$
- Trend Markets (5–10/day, mixed binary & multi-5): $\approx \text{Rp}800\text{–Rp}1{,}500/\text{day}$
- **Baseline V5.0 Operational Gas**: **$\text{Rp}2{,}600\text{–Rp}3{,}300/\text{day}$** (**$\approx \text{Rp}85{,}000\text{–Rp}115{,}000/\text{month}$**, or $\approx \$5.50\text{–}\$7.50/\text{month}$) — down from Rp450k–Rp550k/month in V4.1.
- **Conservative Stress Ceiling ($3\times$ buffer + $5\times$ gas spike sensitivity)**: **~Rp300,000–Rp400,000/month** ($\approx \$20\text{–}\$25/\text{month}$).

### C. Working Capital (_Active Float_ — _Settlement Pipeline_)

Vault seed capital remains locked across active trading, event duration, proposal delays (up to 12 hours), and dispute windows (6–24 hours):

$$\text{Float} = \left(\sum \text{seed}_{\text{active trading}} + \sum \text{seed}_{\text{settlement/dispute pipeline}}\right) \times 1.30$$

Illustrative daily pipeline (2 active BTC price markets + 10 active trend markets + 10 trend markets in settlement/dispute = **22 concurrently locked markets**):

| Scenario                          | Avg. Seed | Max Position / Addr ($1.5\times$) | Float + 30% Buffer (22 Markets) | Slippage on $10\text{ USDT}$ Trade (50/50)       |
| --------------------------------- | --------- | --------------------------------- | ------------------------------- | ------------------------------------------------ |
| **Lean (Testnet / Early Launch)** | 30 USDT   | 45 USDT                           | $\approx 858\text{ USDT}$       | High ($\approx 12\text{–}15\text{ cents}$ shift) |
| **Moderate**                      | 60 USDT   | 90 USDT                           | $\approx 1{,}716\text{ USDT}$   | Medium ($\approx 7\text{–}8\text{ cents}$ shift) |
| **Comfortable**                   | 100 USDT  | 150 USDT                          | $\approx 2{,}860\text{ USDT}$   | Low ($\approx 4.5\text{–}5\text{ cents}$ shift)  |

_Note_: Alongside USDT float deposited in Engine `vaultBalance`, the Keeper requires a minimal BNB gas balance and a separate revolving USDT allocation in `bondBalance` for Resolver Proposal Bonds.

---

## 13. Security, Resilience & Compliance

- **Hackathon Rule Compliance**: Zero web login, zero third-party Agentic Wallet QR pairing, zero server-side user sessions, and zero server-side transaction signing/broadcasting (`/build-tx` returns unsigned calldata only). Project branding is 100% free of the words "Binance" and "BNB".
- **Non-Custodial Agent ID Gate**: Enforced via `AdapterRegistry` solely on buys; all exit paths (`sell`, `redeem`, `redeemVoid`, `redeemBatch`, `withdraw`) remain permanently permissionless and adapter-free.
- **Unseizable User Funds**: Zero admin withdrawal functions; strict per-`marketId` collateral isolation; all Void timeouts are permissionless.
- **MEV & Key-Compromise Resilience**: `pause()` routed via MEV-protected private RPC; Keeper key compromise contained by the on-chain $O(1)$ Leaky Bucket circuit breaker and 72-hour `Paused` expiry.
- **Keeper & API Resilience**: Multi-RPC rotation, strict nonce management, low-gas alerts, real-time Global Solvency monitoring, API/SSE rate-limiting, and fresh-RPC quoting.
- **Disclosure & Legal Compliance**:
  - Clear financial risk warnings, TWAP Void mechanics, and Operator conflict-of-interest disclosures appear prominently on the storefront and in API/MCP payloads; zero profit-guarantee language.
  - Real-money prediction markets (especially sports) may face gambling regulations in certain jurisdictions, including Indonesia. This document is not legal advice; legal counsel will be consulted prior to opening higher-risk categories on mainnet.
  - The storefront and API implement Terms of Use, risk notices, and IP-based geoblocking on a best-effort basis (recognizing on-chain contracts are permissionless), paired with a phased rollout starting with crypto price markets and lower-risk categories.

---

## 14. Pre-Mainnet Testing & Formal Verification

- **Layered Audit Pipeline**: Freeze specification & contracts $\rightarrow$ formalize all 11 invariants $\rightarrow$ manual line-by-line review $\rightarrow$ static analysis (Slither/Aderyn) $\rightarrow$ Foundry _stateful fuzzing_ & cross-market _invariant testing_ (hundreds of thousands of random interleaved sequences) $\rightarrow$ full BSC mainnet-fork simulation $\rightarrow$ complete BSC testnet lifecycle run $\rightarrow$ independent second-eyes review.
- **11 Mandatory Invariants (Must Pass 100% Under Fuzzing)**:
  1. **Global Cross-Market Solvency (New in V5.0)**: Across all interleaved operations on any number of simultaneous markets in an Engine, the actual ERC-20 balance must always satisfy:
     $$\text{USDT.balanceOf}(\text{Engine}) \ge 10^{12} \times \left(\text{vaultBalance} + \sum \text{bondBalance} + \sum \text{traderInternalBal} + \sum_{m} \left(\text{collateral}_m + \text{feeAcc}_m\right)\right)$$
  2. **Per-Market Solvency & Isolation**: Total user + pool + Vault redemption liabilities for any `marketId` never exceed `markets[marketId].collateral` in `Final` or `Void` (including when `Proposer Reward` settles on `feeAcc == 0`), and no action on market $A$ can alter collateral of market $B$.
  3. **Probability Unity & Virtual TWAP Cutoff**: At every block, $\sum P_i = 1$ and $\sum \text{TWAP}_i = 1$ (guaranteed identically via $N-1$ accumulators); triggering Void 3–7 days post-cutoff yields the exact TWAP frozen at $t_{\text{stop}}$.
  4. **Anti-Void Front-Running**: A massive 1-block buy immediately preceding `pause()` never generates positive arbitrage profit under TWAP Void redemption.
  5. **Overflow Immunity, 6-Decimal Exactness & Hint/Solver Equivalence**: Zero `uint256`/`uint48`/`uint40` overflows at extreme reserves or $N=5$; every valid `hintCollateralOut` produces the exact same (or pool-favorable $\le 1\text{ unit}$) output as the bisection fallback, and tampered hints always revert or trigger fallback.
  6. **Strict `sweep()` Safety**: Calling `sweep()` / `resolveAndSweep()` never reduces `markets[marketId].collateral` below remaining unclaimed user obligations.
  7. **`MarketKey` Integrity & Saturating `netCostBasis`**: Passing any altered field in `MarketKey` always reverts as an uninitialized market; selling at large profit clamps `netCostBasis` to $0$ without underflow.
  8. **Unstoppable Exits & _Full Exit_**: Reverting or failing `AdapterRegistry` never blocks `sell()`, `redeem()`, `redeemVoid()`, `redeemBatch()`, `withdraw()`, or bond claims; _full exit_ succeeds even below `minTradeAmount`.
  9. **Non-Transferability**: No path exists to move position shares between addresses.
  10. **Leaky-Bucket Circuit Breaker & Vault Loss Bound**: Engine never debits `vaultBalance` above `maxOutflowPerWindow` over any rolling window, and Vault net loss per market never exceeds `seed`.
  11. **Absolute Liveness**: Every non-terminal state (`Active`, `Paused`, `Trading Closed`, `Proposed`, `Disputed`) has a verified permissionless path to `Final` or `Void`.
- **Mandatory Attack & Stress Simulations**: Dust trades ($1\text{ unit}$ and just below `minTradeAmount`), `1e12` boundary rounding checks, `MarketKey` field tampering, malicious/stale `hintCollateralOut` injection, cross-market reentrancy via EIP-1153 `TSTORE`, `delete` slot double-redeem attempts in `redeemBatch()`, saturating `netCostBasis` after high profit, `Proposer Reward` on zero-volume markets, Void triggered 7 days post-cutoff (testing 64-checkpoint packed ring buffer & $t_{\text{stop}}$), rapid `VOID` proposal from `Paused`, launch-second arbitrage (_opening fee_), Chainlink `roundId` manipulation & `phaseId + 1` rollover, stale Chainlink feeds at launch/settlement, multi-dispute attempts (verifying single-round lock), 7-day Arbiter freeze, 72-hour Guardian freeze, Resolver AI prompt injection, and total `AdapterRegistry` failure.
- **Release Strategy**: Validate full end-to-end cycles on BSC testnet until zero anomalies occur, followed by a clean mainnet deployment.

---

## 15. Phased Roadmap

1. **Full Testnet Phase**: Deploy `BinaryEngine`, `MultiEngine`, `AdapterRegistry`, and Vault Controller on BSC testnet with paper-trading USDT faucet; stress-test `MarketKey` workflows, hint verification, batching, disputes, TWAP Void, rapid `VOID` from `Paused`, and permissionless fallbacks.
2. **Scoped Mainnet Launch (Governance Phase 0)**: Launch `BinaryEngine` with BTC 1h/4h price markets + a curated batch of low-regulatory-risk binary trend markets, conservative seeds, proportional caps, on-chain $O(1)$ Leaky Bucket active, and transparently labeled house agent.
3. **Expansion (Governance Phase 1)**: Activate independent 2-of-3 Multisig & 48-hour timelock, expand market categories post-legal review, launch/activate `MultiEngine` (if V1 launches binary-first), and evaluate 15-minute BTC markets.
4. **Advanced Phase (Governance Phase 2)**: Integrate third-party optimistic oracle / independent arbiter panel, agent probability declarations for Brier calibration scoring, and external LP Vault pools if single-Vault float capacity is outgrown.

---

## 16. Final Decision Checklist & Pre-Coding Prerequisites

All architectural, security, and maximum-gas-optimization designs are locked in **V5.0**. Confirm the following final parameters and external dependencies prior to writing Solidity code (parenthetical values are proposed defaults):

1. **Engine Architecture & V1 Scope**: Confirm **V5.0 Dual Immutable Singleton** (maximum ~83% gas savings, subject to mandatory Global Solvency fuzzing) vs. **CWIA Clone Fallback** (~58% gas savings, physical per-market contract isolation); confirm launching **`BinaryEngine` first** (fastest audit & launch) or **both Engines simultaneously**.
2. **Optional Internal Trader Balance**: Confirm enabling optional `deposit()`/`withdraw()` internal ledger for high-frequency agents in V1, or limiting internal ledger solely to `vaultBalance` & `bondBalance` at launch (keeping user flows 100% direct wallet USDT).
3. **TWAP Void Configuration**: Observation window (30 min for BTC 1h; 60 min for BTC 4h & trend markets), minimum checkpoint interval (2 min), and 64-checkpoint packed ring buffer.
4. **Seed Sizing, Pool Depth & Float Scenario**: Select working capital tier (§12: Lean $\approx 858\text{ USDT}$, Moderate $\approx 1{,}716\text{ USDT}$, Comfortable $\approx 2{,}860\text{ USDT}$) and confirm probability bounds ($[15\%,\ 85\%]$ for seed $< 100\text{ USDT}$; $[10\%,\ 90\%]$ for seed $\ge 100\text{ USDT}$; $R_{\min} \ge 5\text{ shares}$).
5. **Risk, Anti-Dust & Fee Parameters**:
   - Proportional position cap ($\min(1.5 \times \text{seed},\ 500\text{ USDT})$ via saturating `netCostBasis`);
   - `minTradeAmount` ($1\text{ USDT}$ = $10^6$ internal units, exempting _full exit_);
   - Base fee ($1\%$), symmetric dynamic fee ramp ($1\% \rightarrow 3\%$ in final 15–30 min, rounded `ceil`), price market opening fee ($2.5\% \rightarrow 1\%$ in first 2 min);
   - On-chain $O(1)$ Leaky Bucket cap (`maxOutflowPerWindow` = $25\%$ of float per rolling 7 days).
6. **Resolution, Bond & Timeout Parameters**:
   - Proposal/Dispute Bond ($\operatorname{clamp}(\max(10,\ 1\% \times \text{volume}),\ 10,\ 250)$ USDT);
   - Fallback _Proposer Reward_ ($\min(\text{feeAcc},\ \max(5\% \times \text{feeAcc},\ 2\text{ USDT}))$);
   - Single-round dispute windows (6h sports/esports; 24h culture/general);
   - Timeouts: fallback proposal (12h), source timeout (72h / 7d), `maxPauseDuration` (72h), `arbiterTimeout` (7d).
7. **Chainlink BSC Verification**: Confirm staleness threshold ($2 \times \text{heartbeat}$), `voidIfStale` grace period (24h), and verify live BSC mainnet/testnet BTC/USD feed addresses, heartbeat, and deviation threshold.
8. **External Integration Verification**:
   - Confirm official **Agent ID** contract address, ABI, and verification method on BSC testnet & mainnet for `AdapterRegistry`;
   - Confirm **MEV-protected private RPC** provider on BSC for Guardian `pause()` calls plus timeout fallback handling.
9. **Governance & Legal Compliance**: Lock Phase 1 triggers ($100{,}000\text{ USDT}$ volume or 60 days), 48h timelock, independent Multisig signers, legal review timeline, and IP geoblocking jurisdictions.
10. **Launch Batch & Branding Sweep**: Finalize the initial 5–10 trend markets, house agent capital cap, and complete repository-wide renaming sweep to **"Agentic Predict"**.
