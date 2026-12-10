# Solana Devnet Runbook & Canonical Program Manifest

> **Status:** **LIVE on Solana Devnet** — Initially deployed at slot `530791809` (`58Dc2SaM...`) and upgraded in-place on Devnet (sniper guard + early-open slots). **P0–P7 (including P6 `Config.guardian` + `update_roles`, P4 Guardian/Watcher, P5 unified Compose, and P7 ops CLIs)** are implemented in code and verified locally; live Devnet currently uses `3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY` across roles until the operator runs `anchor upgrade` + `scripts/rotate-roles.ts` + `deploy/redeploy.sh`.
> **Cluster:** Solana Devnet (`devnet`) · **Collateral:** Mock Devnet SPL USDC (`29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU`)  
> **Primary Public RPC:** `https://api.devnet.solana.com` _(Operator VPS uses OrbitFlare / Helius Devnet endpoints configured strictly via private `deploy/.env.*` files)_  
> **Explorer:** Solscan Devnet (`https://solscan.io/... ?cluster=devnet`)  
> **Deployment Policy:** CI **never** auto-deploys programs. All Anchor program deployments (`program/`) to Devnet or Mainnet are executed manually by the Operator.

---

## 1. Canonical Devnet Identifiers

| Component | Address / Value | Explorer / Notes |
| --- | --- | --- |
| **Program (`agentic_market`)** | `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP` | [Solscan Devnet](https://solscan.io/account/6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP?cluster=devnet) — upgraded in-place with anti-sniper guard & early-open support |
| **ProgramData** | `7swQTMFM4TmQQ4o7J76LTzHSFtRmeVEAd55kD23TM1v2` | Upgrade authority: `3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY` |
| **Initial Deploy Tx Signature** | `58Dc2SaMzCHApwwrxDYGt1kffriN5UWL1VL6YNUCMajE6EuysMmqq6PMHLmQvpjpiwWVN61x2rtqvBU5YcvkwcGx` | [Solscan Devnet Tx](https://solscan.io/tx/58Dc2SaMzCHApwwrxDYGt1kffriN5UWL1VL6YNUCMajE6EuysMmqq6PMHLmQvpjpiwWVN61x2rtqvBU5YcvkwcGx?cluster=devnet) |
| **Shared Devnet Key (Pre-Upgrade Live)** | `3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY` | Current live Devnet key until operator executes `anchor upgrade` + `bun scripts/rotate-roles.ts` (`Config.guardian` + per-role split) |
| **Mock USDC Mint (SPL, 6 decimals)** | `29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU` | [Solscan Devnet](https://solscan.io/account/29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU?cluster=devnet) _(Devnet test token — zero real monetary value)_ |
| **Pyth BTC/USD Sponsored `PriceUpdateV2`** | `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` | [Solscan Devnet](https://solscan.io/account/4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo?cluster=devnet) — Owner `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, Feed ID `0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43`, `expo = -8` |
| **`Config` PDA (`["config"]`)** | `2SfVDKzkGVEvtV4uoi73txDeTjJJLFSsfSZHxZNfKfaE` | [Solscan Devnet](https://solscan.io/account/2SfVDKzkGVEvtV4uoi73txDeTjJJLFSsfSZHxZNfKfaE?cluster=devnet) — Initialized via [`35ETzBNz...`](https://solscan.io/tx/35ETzBNzTxEioxv2uuwjpEZfmHhiMRKQrFASwV5bvtFVoeTJn9QidziKXBdmvJ5WfDmb46gw1bnXCAmQgemkgKR9?cluster=devnet) |
| **`Vault` Token Account PDA (`["vault"]`)** | `WrTqtiJTXDTgjKStNznqqtAUKztrZ1XESFjcK3JpbF4` | [Solscan Devnet](https://solscan.io/account/WrTqtiJTXDTgjKStNznqqtAUKztrZ1XESFjcK3JpbF4?cluster=devnet) — Seeded `5,000` mock USDC via [`3hBNf1h9...`](https://solscan.io/tx/3hBNf1h9SbaLWZKvjfZWdUH6LfSbkWJLoAdbCtEdsMkDEfRvAL6h6Mt17jXjpt4RMMG6C996cxdupJYi2cjPJ45k?cluster=devnet) |
| **`Market` PDA (`["market", market_id]`)** | Derived per market (`sha256` Commit-to-ID) | `market_id = sha256("agentic_market:v5:market_id" || LE(CreateMarketParams))` |
| **`PriceRing` PDA (`["price_ring", market]`)** | Derived per market | 64-checkpoint Pyth oracle buffer (`~126m` at `120s` cadence), isolated per market |

---

## 2. Manual One-Command Devnet Program Deploy

```bash
cd program
cargo fmt --check
cargo clippy --all-targets -- -D warnings
NO_DNA=1 anchor build

# Operator-executed manual Devnet deploy (one command)
NO_DNA=1 anchor deploy --provider.cluster devnet
```

Verify the deployed program and export any updated IDL back to `app/`:

```bash
solana program show 6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP --url devnet
cd ..
bun scripts/export-idl.ts
```

> [!IMPORTANT]
> **Upgrade Authority Notice:** Devnet iterations retain the deployer's upgrade authority (`3whrds...`) while testing. Prior to any future `mainnet-beta` launch, role keys (`P6`) will be separated and upgrade authority will be revoked (`solana program set-upgrade-authority --final`).

---

## 3. Post-Deploy Verification & Operator CLI Checklist

1. **Production Worker Fleet:**
   - **API (`app/`):** zero keys; fresh-RPC `/quote`, `/build-*`, 11-tool `/mcp`, SQLite indexer.
   - **Keeper (`--mode=keeper`):** launches early-open BTC 1h/4h markets, posts `PriceRing` checkpoints, runs `close_trading`.
   - **Resolver (`--mode=resolver`):** resolves Price markets via Pyth bracketing and `TrendBinary` markets via parallel allowlisted LLM evidence (`coingecko.com`, `theblock.co`, etc.) or `VOID` past `sourceTimeout`.
   - **Arbiter (`--mode=arbiter`):** resolves disputed price markets deterministically from recorded `PriceRing` checkpoints; logs alerts for manual CLI arbitration (`scripts/arbitrate.ts`) on disputed event markets.
   - **Curator (`--mode=curator`):** strictly key-less crypto + macro draft generator persisting to `bun:sqlite` WAL (`CURATOR_DB_PATH`) for explicit operator review/approval/veto/launch via `scripts/curator-queue.ts` (never auto-launches).
   - **Guardian (`--mode=guardian`):** triggers `pause` via private RPC exclusively on `INV-1` solvency deficits or market ledger drift (never on external errors).
   - **Watcher (`--mode=watcher`):** strictly key-less `INV-1` global solvency auditor + 6 operational alerts (`RESOLVER_SOL_LOW`, `RESOLVER_USDC_LOW`, `FAUCET_BALANCE_LOW`, `MARKET_STUCK`, `MARKET_DISPUTED_PENDING_ARBITER`, `WORKER_HEARTBEAT_STALE`).
   - **Devnet Faucet (`--mode=faucet`):** strictly Devnet-only dedicated keypair dripping `25.00 mock USDC + 0.02 SOL`, enforcing atomic SQLite wallet + visitor + IP (`ip_hash`) limits.
   - **Operator CLI Suite (`scripts/`):** `curator-queue.ts`, `create-event-market.ts`, `arbitrate.ts`, `fund-vault.ts`, `pause.ts`, `unpause.ts`, `rotate-roles.ts`.

2. **Run Read-Only API & Worker Dry-Run Verification:**

```bash
# Public Read Layer health & manifest
curl -s http://127.0.0.1:3001/health | jq .

# Worker single-tick Devnet dry-runs (zero writes)
cd workers
CHAIN_ID=devnet RPC_URL=https://api.devnet.solana.com bun run src/index.ts --mode=keeper --once --dry-run
CHAIN_ID=devnet RPC_URL=https://api.devnet.solana.com bun run src/index.ts --mode=resolver --once --dry-run
CHAIN_ID=devnet RPC_URL=https://api.devnet.solana.com bun run src/index.ts --mode=arbiter --once --dry-run
CHAIN_ID=devnet RPC_URL=https://api.devnet.solana.com bun run src/index.ts --mode=curator --once --dry-run
CHAIN_ID=devnet RPC_URL=https://api.devnet.solana.com bun run src/index.ts --mode=guardian --once --dry-run
CHAIN_ID=devnet RPC_URL=https://api.devnet.solana.com bun run src/index.ts --mode=watcher --once --dry-run
CHAIN_ID=devnet RPC_URL=https://api.devnet.solana.com bun run src/index.ts --mode=faucet --once --dry-run
```

3. **Operator Execution Checklist (Requires Operator Deployer Key & VPS SSH):**

```bash
# A. Upgrade Devnet program with P6 update_roles + Config.guardian
cd program && NO_DNA=1 anchor build && NO_DNA=1 anchor upgrade target/deploy/agentic_market.so --program-id 6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP --provider.cluster devnet
cd .. && bun scripts/export-idl.ts

# B. Rotate dedicated authority / keeper / resolver / arbiter / guardian keypairs
bun scripts/rotate-roles.ts --generate --out-dir ./operator-keys --execute

# C. On the VPS: update deploy/.env.{keeper,resolver,arbiter,guardian,curator,api,watcher,faucet} and deploy atomically
bash deploy/redeploy.sh
```
