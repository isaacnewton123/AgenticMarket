# Solana Devnet Runbook & Canonical Program Manifest

> **Cluster:** Solana Devnet (`devnet`)
> **Primary Public RPC:** `https://api.devnet.solana.com` _(Operator VPS uses OrbitFlare / Helius Devnet endpoints configured strictly via private `deploy/.env.*` files)_
> **Explorer:** Solscan Devnet (`https://solscan.io/... ?cluster=devnet`)
> **Deployment Policy:** CI **never** auto-deploys programs. All Anchor program deployments (`program/`) to Devnet or Mainnet are executed manually by the Operator.

---

## 1. Canonical Devnet Identifiers

| Component | Address / Value | Explorer / Notes |
| --- | --- | --- |
| **Program (`agentic_market`)** | `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP` | [Solscan Devnet](https://solscan.io/account/6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP?cluster=devnet) |
| **USDC Mint (SPL, 6 decimals)** | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` | [Solscan Devnet](https://solscan.io/account/4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU?cluster=devnet) |
| **Pyth BTC/USD Sponsored `PriceUpdateV2`** | `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` | [Solscan Devnet](https://solscan.io/account/4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo?cluster=devnet) — Owner `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, Feed ID `0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43`, `expo = -8` |
| **`Config` PDA (`["config"]`)** | `2SfVDKzkGVEvtV4uoi73txDeTjJJLFSsfSZHxZNfKfaE` | Singleton config owning keeper, resolver, arbiter, vault balance, and global pause state |
| **`Vault` Token Account PDA (`["vault"]`)** | `WrTqtiJTXDTgjKStNznqqtAUKztrZ1XESFjcK3JpbF4` | SPL USDC vault audited by `INV-1` (`vault.amount >= config.vault_balance + config.bond_balance`) |
| **`Market` PDA (`["market", market_id]`)** | Derived per market (`sha256` Commit-to-ID) | `market_id = sha256("agentic_market:v5:market_id" || LE(CreateMarketParams))` |
| **`PriceRing` PDA (`["price_ring", market]`)** | Derived per market | 64-checkpoint Pyth oracle buffer (`~126m` at `120s` cadence), isolated per market |

---

## 2. Manual One-Command Devnet Program Deploy

Ensure you hold sufficient Devnet SOL in your deployer keypair (`solana balance --url devnet`), then compile and deploy manually:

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
> **Upgrade Authority Notice:** Devnet iterations may retain the deployer's upgrade authority while testing. Prior to any future `mainnet-beta` launch, upgrade authority will be revoked (`solana program set-upgrade-authority --final`) so the deployed program is permanently immutable.

---

## 3. Post-Deploy Initialization & Worker Verification Checklist

1. **Initialize Singleton `Config` + `Vault`:** Execute `initialize` once with the dedicated role pubkeys (`keeper`, `resolver`, `arbiter`), `usdc_mint = 4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`, `feed_max_staleness`, and `max_conf_bps` (`100` = `1%`), then fund liquidity with `fund_vault`.
2. **Provision VPS Environment Files (`chmod 600 deploy/.env.*`):**
   - `deploy/.env.api` (**zero keys**): set `CHAIN_ID=devnet`, OrbitFlare/Helius `RPC_URL`, `FALLBACK_RPC_URLS`, `PROGRAM_ID`, `USDC_MINT`, `PYTH_BTC_USD_FEED`.
   - `deploy/.env.watcher` (**zero keys**): set `CHAIN_ID=devnet`, `RPC_URL`, `PROGRAM_ID`, `USDC_MINT`, `PYTH_BTC_USD_FEED`.
   - `deploy/.env.keeper`, `deploy/.env.resolver`: provide **only** that worker's single-role `KEEPER_KEYPAIR_JSON` or `RESOLVER_KEYPAIR_JSON` (`chmod 600`).
3. **Run Read-Only API & Worker Smoke Verification:**

```bash
# Public Read Layer health & manifest
curl -s http://127.0.0.1:3001/health | jq .

# Worker single-tick Devnet dry-runs (zero writes)
cd workers
CHAIN_ID=devnet RPC_URL=https://api.devnet.solana.com bun run src/index.ts --mode=keeper --once --dry-run
CHAIN_ID=devnet RPC_URL=https://api.devnet.solana.com bun run src/index.ts --mode=resolver --once --dry-run
CHAIN_ID=devnet RPC_URL=https://api.devnet.solana.com bun run src/index.ts --mode=watcher --once --dry-run
```
