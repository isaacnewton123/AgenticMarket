# BSC Testnet (`97`) Operator Deployment Runbook

> **Scope:** Repeatable dry-run, broadcast, BscScan verification, Vault funding, and live solvency verification for **Agentic Market V5.0 (`AdapterRegistry` + `BinaryEngine`)** on **BSC Testnet (`chainId = 97`)**.
> **Safety Mandate:** `DeployTestnet.s.sol` hard-reverts with `MainnetBroadcastBlocked()` if `block.chainid == 56`. AI coding agents may run dry-run simulations only; the human Operator executes live broadcasts manually.
> **Companion docs:** [ADR-0003 Network Deployments](../adr/0003-network-deployments.md), [Open Decisions](../architecture/open-decisions.md), [V1 Audit Report](../security/audit-report-v1-binary-engine.md), [Keeper & Ops Spec](../operations/keeper-resolver-guardian.md).

---

## 1. Prerequisites

1. **Toolchain:**
   - [Foundry](https://book.getfoundry.sh/) (`forge`, `cast`, `anvil`)
   - [Bun](https://bun.sh/) (`>= 1.2`)
2. **Testnet Gas (`tBNB`):**
   - Fund the deployer EOA (and separate Keeper / Guardian / Resolver wallets if testing full role separation) with BSC Testnet `tBNB` from an official BSC Testnet faucet (`>= 0.2 tBNB` recommended for deploy + seed + smoke txs).
3. **RPC & Verification Keys:**
   - Dedicated BSC Testnet RPC URL (e.g., NodeReal, QuickNode, Ankr, or `https://bsc-testnet-rpc.publicnode.com` — configure `BSC_TESTNET_RPC_URL` in your shell session; never commit RPC keys).
   - BscScan API Key (`BSCSCAN_API_KEY`) for `--verify`.
4. **Role Addresses (Least-Privilege Separation):**
   - `GOVERNANCE_ADDRESS` — Operator EOA (Phase 0) or Testnet Safe multisig
   - `KEEPER_ADDRESS` — Dedicated Price Engine / Keeper EOA
   - `GUARDIAN_ADDRESS` — Dedicated MEV-protected `pause()` EOA
   - `RESOLVER_ADDRESS` — Dedicated AI Resolver proposal EOA
   - `ARBITER_ADDRESS` — Operator / Dispute Arbiter address
5. **Feed & Collateral Mode:**
   - **Self-contained testnet mocks (`DEPLOY_MOCKS=true`):** Deploys `MockUSDT18`, `MockChainlinkFeed(8)`, and `MockAgentIdAdapter` automatically and registers the mock adapter in `AdapterRegistry` at construction (zero 48h wait on testnet).
   - **Real testnet feeds (`DEPLOY_MOCKS=false`):** Pass verified `USDT_ADDRESS` and `BTC_USD_FEED_ADDRESS` (first inspect decimals and heartbeat via `cast` below).

```bash
# Optional: verify a live BSC Testnet Chainlink BTC/USD proxy before deploying with DEPLOY_MOCKS=false
cast call "$BTC_USD_FEED_ADDRESS" "decimals()(uint8)" --rpc-url "$BSC_TESTNET_RPC_URL"
cast call "$BTC_USD_FEED_ADDRESS" "latestRoundData()(uint80,int256,uint256,uint256,uint80)" --rpc-url "$BSC_TESTNET_RPC_URL"
```

---

## 2. Step-by-Step Deployment: Dry-Run → Broadcast + Verify

Always run a dry-run simulation **before** adding `--broadcast`. Prefer a Foundry encrypted keystore (`cast wallet import deployer --interactive` + `--account deployer`) over passing raw `--private-key` in shell history.

### 2.1 Local Dry-Run Simulation (Zero Broadcast)

**Unix / macOS / Git Bash:**

```bash
cd contract
forge fmt --check
forge build --sizes

# Pure local dry-run (automatically uses mocks on chainId 31337)
forge script script/DeployTestnet.s.sol:DeployTestnet

# Forked dry-run against live BSC Testnet (97) state without broadcasting
export DEPLOY_MOCKS=true
export GOVERNANCE_ADDRESS="0x<YOUR_GOVERNANCE_ADDRESS>"
export KEEPER_ADDRESS="0x<YOUR_KEEPER_ADDRESS>"
export GUARDIAN_ADDRESS="0x<YOUR_GUARDIAN_ADDRESS>"
export RESOLVER_ADDRESS="0x<YOUR_RESOLVER_ADDRESS>"
export ARBITER_ADDRESS="0x<YOUR_ARBITER_ADDRESS>"
export FEED_MAX_STALENESS=7200
export MAX_OUTFLOW_7D=2500000000
export MAX_SEED_PER_MARKET=500000000

forge script script/DeployTestnet.s.sol:DeployTestnet \
  --rpc-url "$BSC_TESTNET_RPC_URL"
```

**Windows PowerShell:**

```powershell
Set-Location contract
forge fmt --check
forge build --sizes

$env:DEPLOY_MOCKS = "true"
$env:GOVERNANCE_ADDRESS = "0x<YOUR_GOVERNANCE_ADDRESS>"
$env:KEEPER_ADDRESS = "0x<YOUR_KEEPER_ADDRESS>"
$env:GUARDIAN_ADDRESS = "0x<YOUR_GUARDIAN_ADDRESS>"
$env:RESOLVER_ADDRESS = "0x<YOUR_RESOLVER_ADDRESS>"
$env:ARBITER_ADDRESS = "0x<YOUR_ARBITER_ADDRESS>"
$env:FEED_MAX_STALENESS = "7200"
$env:MAX_OUTFLOW_7D = "2500000000"
$env:MAX_SEED_PER_MARKET = "500000000"

forge script script/DeployTestnet.s.sol:DeployTestnet `
  --rpc-url $env:BSC_TESTNET_RPC_URL
```

### 2.2 Live BSC Testnet (`97`) Broadcast & BscScan Verification

Once the dry-run succeeds cleanly and prints the expected summary, broadcast and verify on BSC Testnet (`97`):

**Unix / macOS / Git Bash:**

```bash
forge script script/DeployTestnet.s.sol:DeployTestnet \
  --rpc-url "$BSC_TESTNET_RPC_URL" \
  --account deployer \
  --broadcast \
  --verify \
  --etherscan-api-key "$BSCSCAN_API_KEY" \
  --chain-id 97
```

**Windows PowerShell:**

```powershell
forge script script/DeployTestnet.s.sol:DeployTestnet `
  --rpc-url $env:BSC_TESTNET_RPC_URL `
  --account deployer `
  --broadcast `
  --verify `
  --etherscan-api-key $env:BSCSCAN_API_KEY `
  --chain-id 97
```

Record all emitted addresses (`USDT`, `BtcUsdFeed`, `InitialAdapter`, `AdapterRegistry`, `BinaryEngine`) and the exact deployment block number in [ADR-0003 Network Deployments](../adr/0003-network-deployments.md).

---

## 3. Post-Deploy Operator Checklist

### Step 1 — Complete `AdapterRegistry` Initial Adapter / Timelock Setup

- If you deployed with `DEPLOY_MOCKS=true` (or passed `INITIAL_ADAPTER_ADDRESS`), the adapter is already registered in `AdapterRegistry` at construction. For `MockAgentIdAdapter`, authorize test agent wallets:

  ```bash
  cast send "$INITIAL_ADAPTER" "setVerified(address,bool)" "$TEST_AGENT_ADDRESS" true \
    --rpc-url "$BSC_TESTNET_RPC_URL" --account deployer
  ```

- If adding a new adapter post-deploy, `AdapterRegistry` enforces a mandatory **48-hour timelock**:

  ```bash
  # 1. Schedule change (Governance)
  cast send "$ADAPTER_REGISTRY_ADDRESS" "scheduleAdapterChange(address,bool)" "$NEW_ADAPTER" true \
    --rpc-url "$BSC_TESTNET_RPC_URL" --account governance

  # 2. After 48 hours, execute change (Governance)
  cast send "$ADAPTER_REGISTRY_ADDRESS" "executeAdapterChange(address,bool)" "$NEW_ADAPTER" true \
    --rpc-url "$BSC_TESTNET_RPC_URL" --account governance
  ```

### Step 2 — Fund `BinaryEngine` Vault & Confirm Leaky Bucket Limits

```bash
# Optional (DEPLOY_MOCKS=true): mint 10,000 test USDT (18 decimals) to deployer
cast send "$USDT_ADDRESS" "mint(address,uint256)" "$DEPLOYER_ADDRESS" 10000000000000000000000 \
  --rpc-url "$BSC_TESTNET_RPC_URL" --account deployer

# Approve BinaryEngine to pull 5,000 USDT (18 decimals) and fundVault (6-decimal internal units: 5_000_000_000)
cast send "$USDT_ADDRESS" "approve(address,uint256)" "$BINARY_ENGINE_ADDRESS" 5000000000000000000000 \
  --rpc-url "$BSC_TESTNET_RPC_URL" --account deployer

cast send "$BINARY_ENGINE_ADDRESS" "fundVault(uint48)" 5000000000 \
  --rpc-url "$BSC_TESTNET_RPC_URL" --account deployer

# Confirm live Vault balance & Leaky Bucket caps
cast call "$BINARY_ENGINE_ADDRESS" "vault()(uint48,uint48,uint48,uint40,uint48)" \
  --rpc-url "$BSC_TESTNET_RPC_URL"
```

### Step 3 — Configure Workspace Environment Files (Strict Key Isolation)

Never place any private key or mnemonic inside `app/.env` or `agenticmarket/.env.local`.

| Workspace | File | Required Variables | Private Keys Allowed? |
| --- | --- | --- | :---: |
| **Agent Read Layer (`app/`)** | `app/.env` (from `app/env.example`) | `CHAIN_ID=97`, `RPC_URL`, `FALLBACK_RPC_URLS`, `PUBLIC_BASE_URL`, `BINARY_ENGINE_ADDRESS`, `ADAPTER_REGISTRY_ADDRESS`, `USDT_ADDRESS`, `INDEXER_START_BLOCK=<deploy_block>`, `HOUSE_AGENT_ADDRESSES` | **NEVER** |
| **Read-Only Storefront (`agenticmarket/`)** | `agenticmarket/.env.local` (from `agenticmarket/env.example`) | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_CHAIN_ID=97`, `NEXT_PUBLIC_SITE_URL` | **NEVER** |
| **Off-Chain Workers (`workers/`)** | `workers/.env` (from `workers/env.example`) | `CHAIN_ID=97`, `ALLOW_MAINNET_BROADCAST=false`, `RPC_URL`, `BINARY_ENGINE_ADDRESS`, `ADAPTER_REGISTRY_ADDRESS`, `USDT_ADDRESS`, `BTC_USD_FEED_ADDRESS`, plus **only the single role key** for that worker process (`KEEPER_PRIVATE_KEY` OR `GUARDIAN_PRIVATE_KEY` + `PRIVATE_RPC_URL` OR `RESOLVER_PRIVATE_KEY`) | **Single role key per isolated process only** |

### Step 4 — Verify Live `INV-1` Global Solvency on BSC Testnet (`97`)

Run the read-only Solvency Watcher in one-shot mode against the deployed testnet contracts:

```bash
cd workers
bun run src/index.ts --mode=watcher --once
```

Confirm stdout logs `"solvencyOk":true` and `"exactScalingOk":true` with `"alertCount":0`.

### Step 5 — Post-Deploy API & Storefront Smoke Checks

Verify every live surface returns HTTP `200` and clean payloads:

```bash
# Agent Read Layer API ($API_URL)
curl -fsS "$API_URL/health"
curl -fsS "$API_URL/openapi.json" > /dev/null
curl -fsS "$API_URL/llms.txt" | head -n 20
curl -fsS "$API_URL/docs" > /dev/null
curl -fsS -X POST "$API_URL/mcp" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
curl -fsS "$API_URL/api/v1/markets?status=active"
curl -fsS "$API_URL/api/v1/resolved"
curl -fsS "$API_URL/api/v1/leaderboard"

# Once at least one market is live ($MARKET_ID):
curl -fsS "$API_URL/api/v1/markets/$MARKET_ID/history?timeframe=all"
curl -fsS "$API_URL/api/v1/markets/$MARKET_ID/price-feed?interval=1m&limit=60"

# Read-Only Storefront ($SITE_URL)
for route in "/" "/market" "/developers" "/resolved" "/leaderboard" "/portfolio" "/risk" "/terms" "/robots.txt" "/sitemap.xml"; do
  curl -fsS -o /dev/null -w "%{http_code} $route\n" "$SITE_URL$route"
done
curl -fsSI "$SITE_URL/opengraph-image"          # Expect 200 + Content-Type: image/png
curl -fsSI "$SITE_URL/agent-setup/prompt.md"    # Expect 200 + Content-Type: text/markdown
curl -fsSI "$SITE_URL/agent-setup/skill.md"     # Expect 200 + Content-Type: text/markdown
```

---

## 4. Pre-Mainnet External Gates (`EXT-1` — BSC Mainnet `56` Lock)

BSC Testnet (`97`) is cleared for deployment immediately. **BSC Mainnet (`56`) remains strictly locked** until every external gate below is verified and signed off in [Open Decisions](../architecture/open-decisions.md) and [ADR-0003](../adr/0003-network-deployments.md):

| Gate | Requirement | Testnet (`97`) | Mainnet (`56`) |
| --- | --- | :---: | :---: |
| **Chainlink Proxy & Heartbeat (`OD-1`)** | Verify live `decimals()`, `latestRoundData()`, and heartbeat (`FEED_MAX_STALENESS = 2 * heartbeat`) via `cast` against BSC Mainnet proxy `0x264990fbd0A4796A3E3d8E37C4d5F87a3aCa5Ebf` | Optional (`DEPLOY_MOCKS=true`) | **Mandatory Gate** |
| **Official Agent ID Adapter (`EXT-1`)** | Confirm audited production Agent ID adapter contract address and gas profile (`<= 50k` gas per `isAgent` `staticcall`) | Mock adapter allowed | **Mandatory Gate** |
| **MEV-Protected Private RPC (`EXT-1`)** | Provision primary + fallback private/MEV-protected BSC RPC endpoints for Guardian `pause()` (`PRIVATE_RPC_URL`, `PRIVATE_RPC_FALLBACK_URL`) | Public/private testnet RPC | **Mandatory Gate** |
| **Role Key Separation & Multisig (`OD-11`)** | Separate hardware/KMS keys for `KEEPER`, `GUARDIAN`, `RESOLVER`, `ARBITER`, and Operator/2-of-3 Multisig Governance | Operator test EOAs | **Mandatory Gate** |
| **Deep Invariant Run** | Trigger GitHub Actions `workflow_dispatch` with `run_deep_invariants=true` (`1,024 runs x 128 depth = 131,072 calls`) on release commit | Recommended | **Mandatory Gate** |

---

## 5. CI/CD & Push-to-Deploy

Pushing or merging to `main` automatically deploys the web storefront, documentation portal, and VPS API/worker containers without manual builds or SSH sessions.

> [!CAUTION]
> **Smart Contracts Are NEVER Auto-Deployed:** Changes under `contract/**` NEVER trigger any automated deployment, build hook, or `forge script --broadcast`. Contract deployments remain a deliberate manual Operator action under all circumstances.

| Surface | Mechanism | Trigger Paths / Gate | Rollback Path |
| --- | --- | --- | --- |
| **Storefront** (`agenticmarket.fun`) | Cloudflare Workers Builds (`agenticmarket`) | Push to `main` touching `agenticmarket/*` (excludes `contract/*`); runs `bun install --frozen-lockfile && bunx opennextjs-cloudflare build` + `bunx wrangler deploy` with `CLOUDFLARE_BUILD=1` | Cloudflare Dashboard -> Workers -> `agenticmarket` -> **Deployments** -> **Rollback** to prior version (or `cf workers deployments create`) |
| **Docs Portal** (`docs.agenticmarket.fun`) | Cloudflare Workers Builds (`agenticmarket-docs`) | Push to `main` touching `docs-site/*` (excludes `contract/*`); runs `bun install --frozen-lockfile && bunx fumadocs-mdx && bunx opennextjs-cloudflare build` + `bunx wrangler deploy` with `CLOUDFLARE_BUILD=1` | Cloudflare Dashboard -> Workers -> `agenticmarket-docs` -> **Deployments** -> **Rollback** to prior version (or `cf workers deployments create`) |
| **VPS API & Workers** (`api.agenticmarket.fun`) | GitHub Actions [`.github/workflows/deploy-vps.yml`](../../.github/workflows/deploy-vps.yml) | Push to `main` touching `app/**`, `workers/**`, `deploy/**` (or `workflow_dispatch`), gated on [`ci.yml`](../../.github/workflows/ci.yml) passing for the exact commit SHA; sequential `--parallel 1` compose build + `up -d` scoped strictly to `~/agenticmarket/deploy/docker-compose.yml` | Instant image rollback on VPS: `docker tag agenticmarket-runtime:previous agenticmarket-runtime:latest && docker compose -f deploy/docker-compose.yml up -d --no-build`; or `git revert <sha>` on `main` + workflow rerun |
| **Smart Contracts** (`contract/**`) | Manual Operator Foundry Broadcast | None (never automated) | Immutable singletons; use Guardian `pause()` / 48h `AdapterRegistry` timelock controls only |

### GitHub Secrets Required for VPS Deploys (`isaacnewton123/AgenticMarket`)

- `VPS_HOST`: `<host>:<ssh-port>` (defaults to port `22` if `:<port>` is omitted)
- `VPS_USER`: Dedicated SSH login user owning `~/agenticmarket`
- `VPS_SSH_KEY`: Dedicated Ed25519 private key authorized in `~/.ssh/authorized_keys` (separate from personal Operator keys; zero shared host services touched)
