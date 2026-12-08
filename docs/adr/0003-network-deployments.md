# ADR-0003: Network Deployment Registry & Mainnet Gate Policy

> **Historical EVM Archive:** Records legacy BSC (`97` / `56`) and Anvil (`31337`) deployment policies prior to the Solana overhaul ([ADR-0004](./0004-solana-port.md)). Current Solana Devnet addresses and deployment runbook live in [`docs/DEVNET.md`](../DEVNET.md).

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

### 3.2 BSC Testnet (`chainId = 97`) — Deployed & Active

> **Status:** `Deployed & Active on BSC Testnet (97)` — deployed with `DEPLOY_MOCKS=true` via [`DeployTestnet.s.sol`](../../contract/script/DeployTestnet.s.sol) and verified end-to-end via [`docs/guides/testnet-deployment.md`](../guides/testnet-deployment.md).

| Field / Contract | Address / Value | Verification / Notes |
| --- | --- | --- |
| **Deployer Address** | `0xc7e1Af93dE975a008D5B1d117c026044D8766D7e` | Foundry encrypted keystore `deployer` |
| **Deployment Block Range** | `146354163` – `146354165` | Set `INDEXER_START_BLOCK=146354163` in `app/.env` |
| **Deploy Base Commit SHA** | `28ebb74ea5d540e7fb60c45de7091b6a4ecf0b56` | Exact `origin/main` commit broadcast to chain `97` |
| **`MockUSDT18` (Collateral)** | `0xcf7C3DDF3e7b907E40BD0282C519ACe5971a3Dde` | `18`-decimal mock USDT (`1e12` scaling); unverified on BscScan (no `BSCSCAN_API_KEY`) |
| **`MockChainlinkFeed` (`BTC/USD`)** | `0x3a29689aB3034eB67f344238a76542Ac10b3Eb55` | `8`-decimal mock feed seeded at `$95,000.00` (`setRound`) |
| **`MockAgentIdAdapter`** | `0x4842d699A0aFb181735A35ab8ecbC343109EC523` | Registered in `AdapterRegistry` at construction (zero 48h wait) |
| **`AdapterRegistry`** | `0x48402f99568e5bbd6087F8513106b1CdFC644978` | `2,380 B` runtime (`initialAdapters = [MockAgentIdAdapter]`) |
| **`BinaryEngine` (V5.0)** | `0xE81494E0B9Bd50f07Cc7eba0a14d3cEe209c5092` | `24,076 B` runtime (`feedMaxStaleness = 7200`, `maxOutflow = 2500 USDT`, `maxSeed = 500 USDT`) |
| **`MultiEngine` (V1.1)** | _Not deployed in V1_ | Scheduled for V1.1 |
| **Governance (`GOV`)** | `0xc7e1Af93dE975a008D5B1d117c026044D8766D7e` | Testnet operator EOA |
| **Keeper (`KEEPER`)** | `0xc7e1Af93dE975a008D5B1d117c026044D8766D7e` | Testnet operator EOA (`workers/ --mode=keeper`) |
| **Guardian (`GUARDIAN`)** | `0xc7e1Af93dE975a008D5B1d117c026044D8766D7e` | Testnet operator EOA |
| **Resolver (`RESOLVER`)** | `0xc7e1Af93dE975a008D5B1d117c026044D8766D7e` | Testnet operator EOA |
| **Arbiter (`ARBITER`)** | `0xc7e1Af93dE975a008D5B1d117c026044D8766D7e` | Testnet operator EOA |
| **Initial `INV-1` Check** | `solvencyOk = true`, `exactScalingOk = true` | Verified via `agenticmarket-watcher` at block `146357606` (`alertCount = 0`, `vaultBalanceUnits = 4970000000`, `leakyBucketUtilizationPct = 1.2`) |
| **Public Endpoints** | `api.agenticmarket.fun` · `agenticmarket.fun` · `docs.agenticmarket.fun` | VPS Docker (`127.0.0.1:3101` + `cloudflared` tunnel) + Cloudflare Workers (`agenticmarket`, `agenticmarket-docs`) |

#### BSC Testnet (`97`) Deployment Transactions (`6,944,838` gas · `0.006944838 tBNB` at `1 gwei`)

| Action | Contract / Call | Transaction Hash |
| --- | --- | --- |
| Deploy `MockUSDT18` | `0xcf7C3DDF3e7b907E40BD0282C519ACe5971a3Dde` | [`0x6e63f38d2f3cb598df96b9b155a3dbc143d0471d128603500ff87760fc215b5f`](https://testnet.bscscan.com/tx/0x6e63f38d2f3cb598df96b9b155a3dbc143d0471d128603500ff87760fc215b5f) |
| Deploy `MockChainlinkFeed` | `0x3a29689aB3034eB67f344238a76542Ac10b3Eb55` | [`0x4ff6f26b0e545a61bf110066c31856e416554ae5af9dda39bdf5736773c17cf0`](https://testnet.bscscan.com/tx/0x4ff6f26b0e545a61bf110066c31856e416554ae5af9dda39bdf5736773c17cf0) |
| Seed `MockChainlinkFeed.setRound` | `$95,000.00` round `(1, 1)` | [`0xbd100fd7c1a08020d4f1247cde870e9c58e239107bf46473504074f8b4bfbabc`](https://testnet.bscscan.com/tx/0xbd100fd7c1a08020d4f1247cde870e9c58e239107bf46473504074f8b4bfbabc) |
| Deploy `MockAgentIdAdapter` | `0x4842d699A0aFb181735A35ab8ecbC343109EC523` | [`0xed99668bfa822f5aad40a517867f861119662864cc93812f31d61b5332c37ede`](https://testnet.bscscan.com/tx/0xed99668bfa822f5aad40a517867f861119662864cc93812f31d61b5332c37ede) |
| Deploy `AdapterRegistry` | `0x48402f99568e5bbd6087F8513106b1CdFC644978` | [`0xf318cd6c400cfe0b6d5487203c9998041fcac1aad2cc0eb1248d30fb3db52ee1`](https://testnet.bscscan.com/tx/0xf318cd6c400cfe0b6d5487203c9998041fcac1aad2cc0eb1248d30fb3db52ee1) |
| Deploy `BinaryEngine` | `0xE81494E0B9Bd50f07Cc7eba0a14d3cEe209c5092` | [`0xd0b61f86fe13e9a1e9b50a10424ebd25c1b3512d0fb50e0504883f2d404f073c`](https://testnet.bscscan.com/tx/0xd0b61f86fe13e9a1e9b50a10424ebd25c1b3512d0fb50e0504883f2d404f073c) |

#### BSC Testnet (`97`) End-to-End Smoke Cycle (`marketId = 0x141dc923671ba4768f1cf66d1de656820f0035401fa405f7c8e3f8712e966e50`)

| Step | Action / Outcome | Transaction Hash |
| --- | --- | --- |
| 1 | `MockAgentIdAdapter.setVerified(deployer, true)` | [`0xeeb9455643e3cabeb5c92205b08be320e41f5f0866a0f1b02dd18818c58c0384`](https://testnet.bscscan.com/tx/0xeeb9455643e3cabeb5c92205b08be320e41f5f0866a0f1b02dd18818c58c0384) |
| 2 | `MockUSDT18.mint(deployer, 10000e18)` | [`0x121a1176cb83d53c227e00c9b50953c863488e6a2b3748ab8f6f9386e73986d4`](https://testnet.bscscan.com/tx/0x121a1176cb83d53c227e00c9b50953c863488e6a2b3748ab8f6f9386e73986d4) |
| 3 | `MockUSDT18.approve(BinaryEngine, 5000e18)` | [`0xb1fe31ffeb2a18c99f62b933508d9194a62058fb9c93ce8eb3f3d89e5f1feaa5`](https://testnet.bscscan.com/tx/0xb1fe31ffeb2a18c99f62b933508d9194a62058fb9c93ce8eb3f3d89e5f1feaa5) |
| 4 | `BinaryEngine.fundVault(5000000000)` (`5,000 USDT`) | [`0x1b7ba2e33a110f454c90bc9b2813806925b0cbf42337fb7e68abc2f334c0c0cb`](https://testnet.bscscan.com/tx/0x1b7ba2e33a110f454c90bc9b2813806925b0cbf42337fb7e68abc2f334c0c0cb) |
| 5 | Keeper launched `BTC/USD 1H >= $95,000.00 at 18:00 UTC?` | [`0xf04c5d57181036dd2330eff5f20fdeadec1939b6fee530e121d9c4aa82e93288`](https://testnet.bscscan.com/tx/0xf04c5d57181036dd2330eff5f20fdeadec1939b6fee530e121d9c4aa82e93288) |
| 6 | API `build-approve-tx` (`25 USDT` allowance) | [`0x327b6d96f8672acf24d70351df261699c05955a1c86905fb45978d7aab535275`](https://testnet.bscscan.com/tx/0x327b6d96f8672acf24d70351df261699c05955a1c86905fb45978d7aab535275) |
| 7 | API `build-tx` buy `25 USDT` UP (`shares0 = 38311643`, `netCostBasis = 25000000`) | [`0xea558b4e499f1bd087f58b255595ea3b9bfc273ba127b4612dd646d7aa267856`](https://testnet.bscscan.com/tx/0xea558b4e499f1bd087f58b255595ea3b9bfc273ba127b4612dd646d7aa267856) |
| 8 | API `build-tx` sell half (`19155821` shares -> final `shares0 = 19155822`, `netCostBasis = 11456561`) | [`0x8aa528870a03c9171fdc29fde958ff22ad1cf8eaf79869183968e6547563fb23`](https://testnet.bscscan.com/tx/0x8aa528870a03c9171fdc29fde958ff22ad1cf8eaf79869183968e6547563fb23) |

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
