# Smart Contracts Specification — `agentic_market` (Solana Anchor 1.2.2)

> **Program Crate:** `program/programs/agentic_market/` (`Rust 1.89.0`, `Anchor 1.2.2`, `anchor-spl` `token_interface`, `LiteSVM 0.15.0`, `27/27` tests passing: 5 unit + 22 LiteSVM)  
> **Devnet Program ID:** `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP` (P6 `Config.guardian` + `update_roles` ready in repo; pending operator Devnet `anchor upgrade` & `scripts/rotate-roles.ts`; `mainnet-beta` revokes `--final`)  
> **Historical Reference:** Previous prototype ADRs live in archival [ADR-0001](../adr/0001-v5-architecture-and-toolchain.md); no legacy contracts remain active.

---

## 1. Accounts & PDA Layout (`state.rs`)

| Account | PDA Seeds | Key Fields |
| --- | --- | --- |
| **`Config`** | `["config"]` | `authority`, `keeper`, `resolver`, `arbiter`, `guardian`, `pyth_sol_feed_id` (carved from `_reserved`), `usdc_mint`, `vault`, `pyth_btc_feed_id`, `vault_balance`, `bond_balance`, `total_fees_collected`, `total_market_collateral`, `max_outflow_per_window`, `outflow_window_used`, `outflow_window_start`, `max_seed_per_market`, `feed_max_staleness`, `price_heartbeat_secs`, `max_conf_bps`, `paused`, `paused_at`, `event_seq`, `config_bump`, `vault_bump`. |
| **`Vault`** | `["vault"]` | SPL Token / Token-2022 USDC account owned by `Config` / vault PDA (`transfer_checked`, 6 decimals). |
| **`Market`** | `["market", market_id]` | `market_id: [u8; 32]` (`sha256`), `kind: MarketKind` (`Price1h | Price4h | TrendBinary`), `state: MarketState` (`Active | Closed | Paused | Proposed | Disputed | Final | Void`), `outcome_count`, timestamps, `dispute_window`, `source_timeout`, `twap_window`, `seed`, `max_position`, `initial_prob_up_bps`, `start_price`, `end_price`, `feed_id: [u8; 32]` (`[0; 32]` defaults to `Config.pyth_btc_feed_id`), `rules_hash`, `reserves_up`/`down`, `vault_shares_up`/`down`, `shares_outstanding_up`/`down`, `collateral`, `fees_collected`, `volume`, `total_net_cost_basis`, `twap_cum_up`, `twap_last_ts`, `winning_outcome`, `proposed_outcome`, `proposer`, `proposal_bond`, `disputer`, `dispute_bond`, `evidence_hash`, `counter_evidence_hash`, `dispute_deadline`, `arbiter`, `bump`, `_reserved: [u8; 32]`. |
| **`PriceRing`** | `["price_ring", market]` | `market: Pubkey`, `config: Pubkey`, `feed_id: [u8; 32]`, `head: u8`, `count: u8`, `last_timestamp: i64`, `checkpoints: [PriceCheckpoint; 64]`. |
| **`Position`** | `["position", market, trader]` | `market`, `trader`, `shares_up`, `shares_down`, `net_cost_basis`, `bump` (closed via `close = trader` on `redeem` / `redeem_void`). |

---

## 2. Commit-to-ID Digest (`compute_market_id`)

```text
market_id = sha256(
  "agentic_market:v5:market_id" || kind || outcome_count || start_time || cutoff_time ||
  end_time || dispute_window || source_timeout || twap_window || seed || max_position ||
  initial_prob_up_bps || start_price || rules_hash
)
```

All fields are serialized in little-endian matching `program/programs/agentic_market/src/state.rs` and TypeScript `app/src/solana/program.ts`.

---

## 3. Pyth Pull Oracle (`pyth.rs`) & SPL Token Safety (`token_check.rs`)

- **Pyth `PriceUpdateV2` Reader:** Enforces account owner `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, 8-byte discriminator `[34, 241, 35, 99, 157, 126, 244, 205]`, `VerificationLevel::Full` (`verification_level_tag == 1`), `feed_id == market.expected_feed_id(config)` (supporting both `Config.pyth_btc_feed_id` and `Config.pyth_sol_feed_id`), positive `price`, non-positive `exponent`, `publish_time <= now + 5`, `now - publish_time <= feed_max_staleness`, and confidence ratio `conf * 10_000 <= price * max_conf_bps`.
- **Token-2022 Guard:** Rejects mints carrying unsafe extensions (`TransferFeeConfig`, `PermanentDelegate`, `NonTransferable`, `MintCloseAuthority`, `ConfidentialTransferMint`, `ConfidentialTransferFeeConfig`, `TransferHook`) and enforces exact 6 decimals (`USDC_DECIMALS = 6`).

---

## 4. Complete Instruction Surface (17 Instructions)

1. `initialize(params)` — Authority init of `Config` + `Vault`.
2. `fund_vault(amount)` — Permissionless USDC deposit into `Vault` (`INV-1`).
3. `create_market(params)` — Authority launch creating `Market` + per-market `PriceRing` (`Price1h` supports `20m` early open, `Price4h` supports `60m` early open).
4. `buy(outcome, collateral_in, min_shares_out)` — Permissionless trade for any Solana wallet (zero allowlists or token approvals; enforces anti-sniper `evaluate_oracle_sniper_guard` toxicity surcharge / `OraclePriceDivergence` on price markets).
5. `sell(outcome, shares_in, min_collateral_out)` — Unstoppable exit even when paused (`u64::MAX` full exit).
6. `post_price_checkpoint()` — Keeper pushes monotonic Pyth observation into `PriceRing` (`Active | Closed` only).
7. `close_trading()` — Permissionless transition `Active -> Closed` after `cutoff_time`.
8. `propose_outcome(outcome, evidence_hash)` — `Config.resolver` or anyone at `end_time + 12h` (or `pause_time + 12h` for `VOID`).
9. `dispute(counter_evidence_hash)` — Single-round equal-bond challenge before `dispute_deadline`.
10. `arbitrate(ruling_outcome, refund_both_bonds)` — `Config.arbiter` ruling with `50/50` loser bond split or mutual refund.
11. `finalize_and_sweep()` — Permissionless finalization after deadline, arbitration, `7d` arbiter timeout, or `72h` pause expiry.
12. `redeem()` — Unstoppable `1:1` USDC payout on `Final`, closing `Position` for SOL rent.
13. `redeem_void()` — Zero-fee `net_cost_basis` refund on `Void` (prorated cleanly via `void_pool`), closing `Position` for SOL rent.
14. `pause(market_opt)` — Accepts `Config.authority` OR non-default `Config.guardian` (`PauseIsOneWay` on `Some(market)`, `72h` auto-expiry on `None`).
15. `unpause(market_opt)` — Strictly `Config.authority`-only (`Config.guardian` explicitly rejected with `Unauthorized`); clears global pause when `None`; rejects `Some(market)` with `PauseIsOneWay`.
16. `update_roles(params)` — Strictly `Config.authority`-only rotation for `authority`, `keeper`, `resolver`, `arbiter`, and `guardian`, emitting `RolesUpdatedEvent` (see [ADR-0005](../adr/0005-role-separation-and-guardian.md)).
17. `update_price_feeds(params)` — Strictly `Config.authority`-only activation/rotation for `pyth_btc_feed_id` and `pyth_sol_feed_id`, emitting `PriceFeedsUpdatedEvent`.
