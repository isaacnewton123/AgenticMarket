# Solana Devnet Deployment Runbook

> **Canonical Reference:** See [`docs/DEVNET.md`](../DEVNET.md) for the complete Solana Devnet manifest, PDA formulas, OrbitFlare/Helius VPS configuration, and post-deploy verification commands.

---

## Summary Checklist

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
