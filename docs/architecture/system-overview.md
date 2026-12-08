# System Overview (V5.0)

> **Product:** **Agentic Market** (`https://agenticmarket.fun`)
> **Network:** BSC (Chain ID `56` mainnet / `97` testnet), collateralized in 18-decimal USDT BEP-20 (6-decimal internal engine units).
> **Companion docs:** [smart-contracts-spec.md](./smart-contracts-spec.md), [economics-and-amm.md](./economics-and-amm.md), [agent-read-layer.md](../api/agent-read-layer.md), [storefront-spec.md](../frontend/storefront-spec.md), [keeper-resolver-guardian.md](../operations/keeper-resolver-guardian.md).

---

## 1. End-to-End Architecture Topology

Agentic Market separates **permissionless on-chain settlement**, **stateless public read/calldata generation**, **isolated privileged off-chain workers**, and a **strictly read-only storefront**. No web or API surface ever holds user keys or submits user transactions.

```mermaid
flowchart TB
    subgraph Humans["Human Strategy Owners"]
        H["Configure strategy & wallet policy"]
    end

    subgraph Agents["Autonomous AI Agents"]
        A["Agent Runtime + Agentic Wallet"]
    end

    subgraph Web["Public Read-Only Storefront (agenticmarket/)"]
        UI["Next.js App Router (Zero Auth / Zero Signing)"]
    end

    subgraph PublicAPI["Agent Read Layer (app/)"]
        API["ElysiaJS REST + OpenAPI + SSE + /mcp + /llms.txt"]
        IDX["Indexer DB (Markets, History, Leaderboard)"]
    end

    subgraph Workers["Isolated Privileged Workers (Separate Keys & RPCs)"]
        PE["Price Engine (1h / 4h BTC)"]
        CUR["AI Curator (Trend Drafts + Firewall)"]
        RES["AI Resolver (Proposals + Evidence)"]
        KPR["Keeper (Batch Launch / Resolve)"]
        GRD["Guardian (MEV-Protected Private RPC Pause)"]
        SOL["Global Solvency Watcher (INV-1)"]
    end

    subgraph Chain["BSC On-Chain (Chain ID 56 / 97)"]
        BE["BinaryEngine (Immutable Singleton)"]
        ME["MultiEngine (Immutable Singleton)"]
        AR["AdapterRegistry (48h Timelock, buy() Only)"]
        CL["Chainlink BTC/USD Proxy"]
        USDT["USDT BEP-20 (18 dec)"]
    end

    H -->|"Directs"| A
    H -.->|"Views markets & prompts"| UI
    UI -->|"Read-only HTTP + SSE"| API
    A -->|"GET /markets, /quote, /build-tx, /mcp"| API
    API -->|"Fresh RPC multicall (quotes & calldata)"| BE
    API -->|"Fresh RPC multicall (quotes & calldata)"| ME
    API -->|"Indexed reads"| IDX
    BE -->|"Events"| IDX
    ME -->|"Events"| IDX
    A -->|"Signed tx directly (buy / sell / redeem)"| BE
    A -->|"Signed tx directly (buy / sell / redeem)"| ME
    BE -->|"buy() only (fail-closed)"| AR
    ME -->|"buy() only (fail-closed)"| AR
    BE -->|"startPrice & endPrice"| CL
    BE <-->|"1e12 boundary scaling"| USDT
    ME <-->|"1e12 boundary scaling"| USDT
    PE --> KPR
    CUR --> KPR
    KPR -->|"launchMarketBatch / batchResolveAndSweep"| BE
    KPR -->|"launchMarketBatch"| ME
    RES -->|"propose + IPFS evidence"| BE
    RES -->|"propose + IPFS evidence"| ME
    GRD -->|"Private RPC pause()"| BE
    GRD -->|"Private RPC pause()"| ME
    SOL -.->|"Monitors INV-1 continuously"| BE
    SOL -.->|"Monitors INV-1 continuously"| ME
```

---

## 2. Actors & Responsibilities

| Actor                    | Trust & Custody                 | Responsibilities                                                                                                                                        | Hard On-Chain Constraints                                                                                                                                        |
| ------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Human Strategy Owner** | Owns wallet & policy            | Selects strategies, sets wallet spending limits, views markets on storefront, copies agent prompt templates.                                            | Never signs on the website; never delegates custody to Agentic Market.                                                                                           |
| **Autonomous AI Agent**  | Self-custodial (Agentic Wallet) | Discovers markets (`/llms.txt`, `/mcp`, REST), evaluates probabilities, requests fresh `/quote` & `/build-tx`, signs & broadcasts directly to Engines.  | Must pass `AdapterRegistry.isVerified` on `buy()`. Exits (`sell`, `redeem*`, `withdraw`) are unconditionally permissionless.                                     |
| **Vault / Treasury**     | Protocol LP                     | Funds `vaultBalance` inside each Engine to seed FPMM pools and absorb seed risk. Collects net fees and remaining pool/vault share proceeds at sweep.    | Max loss per market `≤ key.seed` (INV-10). Net weekly drawdown capped by 1-slot Leaky Bucket. Cannot touch user `collateral`.                                    |
| **Keeper**               | Narrow operational role         | Submits `launchMarketBatch` (price & approved trend markets) and `batchResolveAndSweep` (Chainlink price markets).                                      | Cannot launch outside `MarketKeyLib.validate` rules or Leaky Bucket limits. Cannot alter existing `MarketKey`.                                                   |
| **AI Curator**           | Off-chain advisory              | Proposes MECE trend markets with structured JSON resolution criteria and initial probability vectors.                                                   | Output must pass deterministic validation firewall and (Phase 0) Operator veto before Keeper launches.                                                           |
| **AI Resolver**          | Bonded proposer                 | Monitors whitelisted truth sources after `estimatedEndTime`, pins evidence to IPFS, and calls `propose()` with bond.                                    | Subject to single-round public `dispute()` and bond slashing if overturned. Fallback proposers can step in after `FALLBACK_PROPOSE_DELAY`.                       |
| **Guardian**             | Emergency pause only            | Monitors anomalies (broken truth source, leaked outcome, oracle outage) and calls `pause()` via MEV-protected private RPC.                              | **Cannot `unpause()`**, cannot withdraw funds, cannot set outcomes. Paused markets resolve via rapid `VOID` (6h) or permissionless `voidIfPauseExpired()` (72h). |
| **Arbiter**              | Dispute tie-breaker             | Rules on disputed trend markets (`arbitrate(key, ruling)`) within 7 days.                                                                               | Strictly 1 dispute round. If Arbiter stalls for 7 days, `voidIfArbiterTimeout()` unlocks permissionlessly.                                                       |
| **Governance**           | Config & role admin             | Rotates roles, updates `maxOutflowPerWindow` / `maxSeedPerMarket`, withdraws excess `vaultBalance`, schedules `AdapterRegistry` changes (48h timelock). | **Cannot** upgrade Engines, seize market `collateral`, alter `MarketKey`, or block exits.                                                                        |

---

## 3. Division of Labor: Deterministic Code vs. AI

| Function                                                                     | Owner                                                                | Rationale                                                                                                                                         |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| FPMM pricing, fees, slippage, TWAP, Leaky Bucket, solvency                   | **Deterministic Solidity**                                           | Zero trust; mathematically verifiable via Foundry invariants.                                                                                     |
| BTC 1h / 4h market scheduling & Chainlink settlement                         | **Deterministic Code + On-Chain Bracketing**                         | Zero human/AI discretion; anyone can trigger `resolveAndSweep`.                                                                                   |
| Trend market topic discovery, MECE structuring, initial probability estimate | **AI Curator** behind **Deterministic Validation Firewall**          | AI handles unstructured world events; deterministic code enforces schema, whitelisted sources, MECE slot 5 = `"Other"`, and `R_MIN` bounds.       |
| Trend market evidence gathering & outcome proposal                           | **AI Resolver** behind **Prompt-Injection Firewall + On-Chain Bond** | AI reads whitelisted web/API sources in an isolated sandbox; economic bond + public dispute + Arbiter prevent malicious or hallucinated outcomes. |
| Quote & calldata construction                                                | **Deterministic TypeScript (`viem` + Fresh RPC)**                    | Never relies on LLM math or lagging indexer state.                                                                                                |

---

## 4. Lifecycle Diagrams

### 4.1 Market State Machine

```mermaid
stateDiagram-v2
    [*] --> Active : launchMarket / launchMarketBatch (Keeper)

    Active --> TradingClosed : block.timestamp >= cutoffTime (0 gas virtual)
    Active --> Paused : pause() via private RPC (Guardian)

    TradingClosed --> Final : resolveAndSweep() [Price Market / Chainlink]
    TradingClosed --> Void : voidIfStale() [Price > sourceTimeout]
    TradingClosed --> Proposed : propose(outcome) [Trend >= estimatedEndTime]
    TradingClosed --> Void : voidIfSourceTimeout() [Trend > sourceTimeout]

    Paused --> Proposed : propose(VOID_OUTCOME) [6h Rapid Void] or propose(outcome)
    Paused --> Void : voidIfPauseExpired() [> 72h, no live proposal]

    Proposed --> Final : finalizeAndSweep() [Undisputed, outcome != VOID]
    Proposed --> Void : finalizeAndSweep() [Undisputed, outcome == VOID]
    Proposed --> Disputed : dispute() [Anyone + Bond, 1 round max]

    Disputed --> Final : arbitrate(outcome) [Arbiter <= 7d]
    Disputed --> Void : arbitrate(VOID) or voidIfArbiterTimeout() [> 7d]

    Final --> [*] : redeem() / redeemBatch() (Permissionless, delete refund)
    Void --> [*] : redeemVoid() / redeemBatch() (Frozen TWAP, delete refund)
```

### 4.2 End-to-End Agent Trade Sequence

```mermaid
sequenceDiagram
    actor Agent as AI Agent (Agentic Wallet)
    participant API as Agent Read Layer (app/)
    participant RPC as Fresh BSC RPC
    participant Engine as BinaryEngine / MultiEngine
    participant Reg as AdapterRegistry

    Agent->>API: GET /api/v1/markets/:id/quote?action=buy&side=0&amount=25000000&address=0x...
    API->>RPC: multicall(getPool, getPosition, currentFeeBps, USDT.allowance, isVerified)
    RPC-->>API: Live block state
    API-->>Agent: Quote + preflight + (for Multi sell) hintCollateralOut

    Agent->>API: GET /api/v1/markets/:id/build-tx?action=buy&...&slippageBps=100
    API->>RPC: Fresh read + encodeFunctionData(MarketKey, minOut, deadline)
    API-->>Agent: Unsigned tx { chainId, to, data, value: "0", expiresAt }

    Note over Agent: Agent verifies parameters & signs locally in Agentic Wallet

    Agent->>Engine: buy(MarketKey, outcome, amountIn, minSharesOut, deadline, false)
    Engine->>Reg: staticcall isVerified(msg.sender) [buy() ONLY]
    Reg-->>Engine: true (fail-closed)
    Engine->>Engine: Accumulate TWAP, compute FPMM + ceilDiv fee, check maxPosition
    Engine->>Engine: Single-slot SSTORE (pool, position, twap)
    Engine->>Agent: safeTransferFrom(USDT, amountIn * 1e12)
    Engine-->>Agent: Emit Trade(...)
```

### 4.3 Dispute & Anti-Front-Run TWAP Void Sequence

```mermaid
sequenceDiagram
    participant Grd as Guardian (Private RPC)
    participant Res as AI Resolver
    participant Pub as Any Disputer
    participant Arb as Arbiter
    participant Engine as Engine Singleton
    actor Trader as Trader (Exit Path)

    alt Anomaly detected before cutoff
        Grd->>Engine: pause(key) [MEV-protected private RPC]
        Note over Engine: pauseTime recorded, virtual t_stop = min(now, cutoff, pauseTime)
        Res->>Engine: propose(key, VOID_OUTCOME) [6h Rapid Void window]
    else Normal trend settlement contested
        Res->>Engine: propose(key, outcome) [locks bond]
        Pub->>Engine: dispute(key) [locks matching bond, 1 round only]
    end

    alt Arbiter rules within 7 days
        Arb->>Engine: arbitrate(key, ruling)
        Engine->>Engine: Atomic finalize + sweep + bond settlement
    else Arbiter stalls > 7 days
        Pub->>Engine: voidIfArbiterTimeout(key)
        Engine->>Engine: Freeze TWAP at t_stop + atomic sweep + return both bonds
    end

    Trader->>Engine: redeemVoid(key) or redeemBatch(keys) [NO AdapterRegistry call]
    Engine->>Engine: delete positions[marketId][trader] (EIP-3529 refund)
    Engine-->>Trader: Transfer payout * 1e12 USDT
```

---

## 5. Governance & Decentralization Roadmap

| Phase                                  | Governance Controller                                                | Arbiter & Trend Veto                                         | Transparency & Guardrails                                                                                                                                                                                                                          |
| -------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Phase 0 (Launch / Bootstrap)**       | Operator EOA (with 48h `AdapterRegistry` timelock enforced on-chain) | Operator holds trend-draft veto and initial Arbiter role     | Explicit conflict-of-interest disclosure on storefront, `/llms.txt`, `/mcp`, and `/markets/:id`. House-agent addresses badged `isHouseAgent: true` on leaderboard. Engines remain 100% immutable; Operator cannot seize collateral or block exits. |
| **Phase 1 (Hardened Production)**      | **2-of-3 Multisig + 48h `TimelockController`**                       | Independent 2-of-3 Multisig Arbiter                          | All role changes, vault limit adjustments, and `withdrawVault` calls pass through 48h public timelock.                                                                                                                                             |
| **Phase 2 (Decentralized Resolution)** | 2-of-3 Multisig + Timelock                                           | Optimistic Oracle / decentralized dispute escalation adapter | New Engine deployment if resolution contract interface changes; existing markets continue settling cleanly on V5.0 Engines.                                                                                                                        |

---

## 6. Non-Negotiable Compliance & Security Boundaries

1. **Zero Custody / Zero Auth:** Neither `agenticmarket/` (Next.js) nor `app/` (ElysiaJS) may contain user authentication, cookies/sessions, wallet QR pairing, private keys, or transaction signing/broadcasting.
2. **Brand Compliance:** Zero occurrences of `"Binance"` or `"BNB"` in product names, logos, UI copy, or marketing text. Technical chain references use `"BSC"` or chain IDs `56` / `97`.
3. **Immutable Contracts & Unstoppable Exits:** `BinaryEngine` and `MultiEngine` cannot be upgraded, unpaused, or drained by any admin role. `AdapterRegistry` is strictly confined to `buy()`.
4. **Release Gate:** Mainnet deployment is blocked until all 11 invariants in [invariants-and-audit-matrix.md](../security/invariants-and-audit-matrix.md) pass stateful Foundry fuzzing.

---

## 7. Solana Overhaul Progress (`solana/full-port`, Phases 1–2)

On branch `solana/full-port`, the core Anchor `1.2.2` settlement program (`program/programs/agentic_market/`, `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`) completes Phases 1 & 2 with native 6-decimal SPL USDC (`token_interface`), Pyth `PriceUpdateV2` + 64-entry `PriceRing`, **zero Agent ID Gate**, and **15 instructions** (`initialize`, `fund_vault`, `create_market`, `buy`, `sell`, `post_price_checkpoint`, `close_trading`, `propose_outcome`, `dispute`, `arbitrate`, `finalize_and_sweep`, `redeem`, `redeem_void`, `pause`, `unpause`).

- **Exit & Pause Guarantees:** Both per-market one-way `Paused` (`pause(Some(market))`, `PauseIsOneWay`, 72h -> `Void`) and the protocol-level `Config` pause switch (`pause(None)` / `unpause(None)`, 72h auto-expiry, blocks `create_market` + `buy` only) leave `sell`, `redeem`, and `redeem_void` completely unblocked.
- **Details:** See [smart-contracts-spec.md §15](./smart-contracts-spec.md#15-solana-anchor-implementation--phases-1--2-program), [ADR-0004](../adr/0004-solana-port.md), and [`PORTING-NOTES.md`](../../PORTING-NOTES.md).
