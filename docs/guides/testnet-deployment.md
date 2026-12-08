# Solana Devnet Deployment Runbook

> **Status:** **LIVE on Solana Devnet** — Deployed at slot `530791809` from authority `3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY` (see [`DEPLOY-DEVNET.md`](../../DEPLOY-DEVNET.md) for every transaction signature and [`docs/DEVNET.md`](../DEVNET.md) for the canonical manifest).

---

## Deployed Program & Summary Checklist

- **Program ID:** `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP` ([Solscan Devnet](https://solscan.io/account/6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP?cluster=devnet))
- **ProgramData:** `7swQTMFM4TmQQ4o7J76LTzHSFtRmeVEAd55kD23TM1v2` (`538,872` bytes)
- **Deploy Tx:** [`58Dc2SaMzCHApwwrxDYGt1kffriN5UWL1VL6YNUCMajE6EuysMmqq6PMHLmQvpjpiwWVN61x2rtqvBU5YcvkwcGx`](https://solscan.io/tx/58Dc2SaMzCHApwwrxDYGt1kffriN5UWL1VL6YNUCMajE6EuysMmqq6PMHLmQvpjpiwWVN61x2rtqvBU5YcvkwcGx?cluster=devnet)
- **USDC Mint (SPL, 6 decimals):** `29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU`

1. **Program Build & Test:** `cd program && cargo fmt --check && cargo clippy --all-targets -- -D warnings && NO_DNA=1 anchor build && cargo test`.
2. **Manual Operator Deploy (Never via CI):**
   ```bash
   NO_DNA=1 anchor deploy --provider.cluster devnet
   solana program show 6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP --url devnet
   ```
3. **Sync Anchor IDL:** `bun scripts/export-idl.ts` updates `app/src/solana/idl/agentic_market.json`.
4. **Provision Private VPS Env Files (`chmod 600 deploy/.env.*`):** Configure `deploy/.env.api` (zero keys), `deploy/.env.watcher` (zero keys), `deploy/.env.keeper` (`KEEPER_KEYPAIR_JSON` only), `deploy/.env.resolver` (`RESOLVER_KEYPAIR_JSON` only), and `deploy/.env.tunnel`, keeping OrbitFlare / Helius RPC URLs strictly out of git.
5. **Run Full Smoke Check:** `bun scripts/dev-local.ts --smoke-test` + `workers/` `--mode=keeper|resolver|watcher --once --dry-run`.
6. **Upgrade Authority Policy:** Devnet iterations may retain deployer upgrade authority during active testing; any future `mainnet-beta` release will permanently revoke upgrade authority (`--final`).
