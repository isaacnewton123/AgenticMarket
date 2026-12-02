# ADR-0003: Network Deployment Registry & Mainnet Gate Policy

- **Status:** Accepted
- **Date:** 2026-12-02
- **Deciders:** Hanif (Operator / Lead Architect)
- **Related:** [ADR-0001](./0001-v5-architecture-and-toolchain.md) · [ADR-0002](./0002-monorepo-layout-and-engineering-conventions.md) · [BSC Testnet Runbook](../guides/testnet-deployment.md) · [Open Decisions](../architecture/open-decisions.md)

---

## 1. Context

Agentic Market's `BinaryEngine` and `AdapterRegistry` are **100% immutable** (no upgrade proxy, no admin collateral sweep, no `unpause()`). Because every deployed contract address is permanent once broadcast, we maintain a single version-controlled deployment registry separating ephemeral local Anvil runs (`31337`), BSC Testnet (`97`) deployments, and the gated BSC Mainnet (`56`) release.

---

## 2. Deployment Policy Decisions

1. **Mainnet Broadcast Hard-Block:** `contract/script/DeployTestnet.s.sol` reverts with `MainnetBroadcastBlocked()` whenever `block.chainid == 56`, and `.agents/hooks/guardrails.mjs` prevents AI coding agents from executing mainnet broadcasts.
2. **Testnet (`97`) Readiness:** Operators deploy via `DeployTestnet.s.sol` (with either verified testnet feeds or `DEPLOY_MOCKS=true`) following [docs/guides/testnet-deployment.md](../guides/testnet-deployment.md), and immediately record the broadcast block and verified BscScan addresses below.
3. **Mainnet (`56`) Lock:** Mainnet deployment requires a dedicated mainnet script/review plus full sign-off on `OD-1` (Chainlink proxy/heartbeat) and `EXT-1` (official Agent ID adapter, MEV-protected Guardian private RPC, hardware/multisig role keys).

---

## 3. Canonical Network Deployment Registry

### 3.1 Local Anvil (`chainId = 31337`) — Ephemeral Deterministic Stack

Spawned fresh on demand by `bun run dev:local` (`scripts/dev-local.ts`, `anvil --hardfork cancun --chain-id 31337`). Addresses are deterministic per session nonce and printed on startup.

| Contract / Surface | Source | Notes |
| --- | --- | --- |
| `MockUSDT18` | `contract/test/mocks/MockUSDT18.sol` | 18-decimal BEP-20 USDT mock (`1e12` scaling to 6-dec internal units) |
| `MockChainlinkFeed` | `contract/test/mocks/MockChainlinkFeed.sol` | 8-decimal BTC/USD mock feed seeded for 1h/4h windows |
| `MockAgentIdAdapter` | `contract/test/mocks/MockAgentIdAdapter.sol` | Authorizes 4 local test agents (`agentAlpha`, `agentBeta`, `agentGamma`, `houseAgent`) |
| `AdapterRegistry` | `contract/src/AdapterRegistry.sol` | Deployed via `DeployTestnet.s.sol`; 48h timelock completed via Anvil time warp |
| `BinaryEngine` | `contract/src/BinaryEngine.sol` | Deployed via `DeployTestnet.s.sol`; funded with `5,000 USDT` Vault, 4 live + 1 settled markets |
| `MultiEngine` | _Scheduled for V1.1_ | Returns structured HTTP `501 MULTI_ENGINE_NOT_DEPLOYED` in `app/` |

---

### 3.2 BSC Testnet (`chainId = 97`) — Ready for Operator Broadcast

> **Status:** `Pending Operator Broadcast` — populate every `TBD` row immediately after running [docs/guides/testnet-deployment.md](../guides/testnet-deployment.md).

| Field / Contract | Address / Value | Verification / Notes |
| --- | --- | --- |
| **Deployment Block** | `TBD` | Set as `INDEXER_START_BLOCK` in `app/.env` |
| **Deploy Commit SHA** | `TBD` | Exact `git rev-parse HEAD` broadcast to chain `97` |
| **`USDT` (Collateral)** | `TBD` | Real testnet USDT or `MockUSDT18` (`DEPLOY_MOCKS=true`) |
| **`BTC/USD` Chainlink Feed** | `TBD` | Real BSC Testnet proxy or `MockChainlinkFeed` (`8` decimals) |
| **Agent ID Adapter** | `TBD` | Testnet adapter or `MockAgentIdAdapter` |
| **`AdapterRegistry`** | `TBD` | BscScan Testnet verified (`2,380 B` runtime) |
| **`BinaryEngine` (V5.0)** | `TBD` | BscScan Testnet verified (`24,072 B` runtime) |
| **`MultiEngine` (V1.1)** | _Not deployed in V1_ | Scheduled for V1.1 |
| **Governance (`GOV`)** | `TBD` | Phase 0 Operator / Testnet Safe |
| **Keeper (`KEEPER`)** | `TBD` | Isolated `workers/ --mode=keeper` EOA |
| **Guardian (`GUARDIAN`)** | `TBD` | Isolated `workers/ --mode=guardian` EOA (private RPC) |
| **Resolver (`RESOLVER`)** | `TBD` | Isolated `workers/ --mode=curator` / Resolver EOA |
| **Arbiter (`ARBITER`)** | `TBD` | Phase 0 Dispute Arbiter |
| **Initial `INV-1` Check** | `Pending` | Verified via `cd workers && bun run src/index.ts --mode=watcher --once` |

---

### 3.3 BSC Mainnet (`chainId = 56`) — Locked Pending `EXT-1` Sign-Off

> **Status:** `LOCKED` — Do NOT broadcast until all `EXT-1` and `OD-1` pre-mainnet gates are verified and approved by the Operator.

| Field / Contract | Address / Value | Status / Gate |
| --- | --- | --- |
| **`USDT` (BEP-20 Mainnet)** | `0x55d398326f99059fF775485246999027B3197955` | Canonical BSC USDT (`18` decimals) — re-verify prior to broadcast |
| **`BTC/USD` Chainlink Proxy** | `0x264990fbd0A4796A3E3d8E37C4d5F87a3aCa5Ebf` | `OD-1`: verify live `decimals()`, `latestRoundData()`, and heartbeat via `cast` |
| **Official Agent ID Adapter** | `contract/src/AgentIdAdapter.sol` (`0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`) | `EXT-1 VERIFIED` (SPACE ID `.ai` ERC-721); installed at construction via `DeployMainnet.s.sol` — pending mainnet-fork test & operator broadcast |
| **`AdapterRegistry`** | `LOCKED — Pending EXT-1` | Requires `48h` timelock governance & verified source |
| **`BinaryEngine` (V5.0)** | `LOCKED — Pending EXT-1` | Requires release-tag deep invariant run (`>= 100,000` calls) |
| **`MultiEngine` (V1.1)** | `Deferred to V1.1` | Planned post-V1 |
| **Guardian MEV Private RPC** | `LOCKED — Pending EXT-1` | Primary + fallback private BSC RPC mandatory |
| **Governance Transition (`OD-11`)** | `2-of-3 Multisig + 48h Timelock` | Triggered at `$100k` TVL/volume or `60 days` post-launch |
