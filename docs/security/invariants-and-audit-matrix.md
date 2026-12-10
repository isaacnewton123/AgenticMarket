# 11 Mandatory Invariants & Audit Matrix (Solana `agentic_market`)

> **Program Under Test:** `program/programs/agentic_market/src/`  
> **Suite:** `cargo test` (`5` Rust unit tests + `20` LiteSVM `0.15.0` integration tests in `tests/agentic_market.rs` = **25 / 25 passing**, all running in CI) + `solana-mcp` `program_autofixer` (`0` unresolved issues).

---

## 1. Formal Invariants Matrix (`INV-1` – `INV-11`)

| ID | Invariant Guarantee | On-Chain Enforcement & Test Verification |
| --- | --- | --- |
| **INV-1** | **Global Vault Solvency:** `vault.amount >= config.vault_balance + config.bond_balance` | `assert_solvency()` in `fund_vault`, `buy`, `sell`, settlement, and redemption instructions; continuously verified by `test_*` (`env.assert_global_solvency()`) and `workers/src/services/solvency-watcher.ts`. |
| **INV-2** | **Per-Market Conservation & Isolation:** $r_i + v_i + u_i = C_m$ and zero cross-market interference | Verified in `Market::assert_invariants()` and `test_phase2_per_market_price_ring_isolation_and_12h_fallback`. |
| **INV-3** | **Probability Unity & Virtual TWAP Cutoff:** $P_0 + P_1 = 10^9$ and TWAP stopped at $t_{\text{stop}}$ | `advance_twap()` uses `min(now, cutoff_time, pause_time)` on single $N-1$ accumulator (`test_phase2_void_path_cost_basis_refund`). |
| **INV-4** | **Anti-Void Front-Running Bound:** Cost-basis `redeem_void` excludes protocol fees and caps `void_pool` | `void_pool = min(total_net_cost_basis, market.collateral + net_fees)` with pro-rata floor division. |
| **INV-5** | **Overflow Immunity & Exact 6-Decimal SPL Parity:** Checked `u128` math, native 6-decimal `transfer_checked` | Rejects non-6-decimal mints & unsafe Token-2022 extensions; vault delta verified on every CPI (`token_check.rs`). |
| **INV-6** | **Sweep Non-Interference:** `finalize_and_sweep` & `Proposer Reward` never spend user `collateral` | `proposer_reward` strictly bounded by `market.fees_collected` (`test_phase2_fallback_proposal_and_proposer_reward`). |
| **INV-7** | **Commit-to-ID & Saturating `net_cost_basis`:** `sha256` `market_id` + saturating subtraction on sells | Checked across `create_market`, `propose_outcome` (`ring.market == market.key()`), and `sell`. |
| **INV-8** | **Open Access & Unstoppable Exits:** Zero Agent Gate; `sell`/`redeem`/`redeem_void` never blocked by pause; `u64::MAX` full exit | Verified by `test_leaky_bucket_and_unstoppable_sell` and `test_phase2_pause_unpause_and_72h_auto_expiry`. |
| **INV-9** | **Share Non-Transferability:** `Position` PDAs bound to `["position", market, trader]` | `#[account(mut, close = trader, has_one = market, has_one = trader)]`. |
| **INV-10** | **$O(1)$ Leaky Bucket & Seed Risk Bound:** Rolling `7d` net outflow cap | Enforced in `create_market` and credited in `finalize_and_sweep` (`test_leaky_bucket_and_unstoppable_sell`). |
| **INV-11** | **Absolute Liveness:** Permissionless progress out of every non-terminal state | `close_trading`, `12h` fallback `propose_outcome`, `24h`/`6h` disputes, `72h` pause expiry, `7d` arbiter dead-man switch (`test_phase2_arbiter_dead_man_switch_7_days`). |
