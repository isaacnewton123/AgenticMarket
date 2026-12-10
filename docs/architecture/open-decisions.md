# Open Decisions Sign-Off Register (`OD-1` – `OD-12`, Solana V5.0)

| ID | Decision Topic | Solana Anchor Implementation (`constants.rs` / `state.rs`) | Status |
| --- | --- | --- | --- |
| **OD-1** | Price Market Oracle | Pyth `PriceUpdateV2` BTC/USD (`4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`) & SOL/USD (`7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`), owner `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, plus per-market 64-checkpoint `PriceRing` PDA (`<= 2x heartbeat`). | Implemented |
| **OD-2** | Dispute Windows | `MIN_DISPUTE_WINDOW = 6h`, `MAX_DISPUTE_WINDOW = 72h`, default `24h`, rapid `VOID` `6h`. | Implemented |
| **OD-3** | Dynamic & Opening Fees | Symmetric `100 -> 300 bps` ramp (`15m` / `30m`), `250 -> 100 bps` `120s` opening decay on price markets, upward `ceil` rounding. | Implemented |
| **OD-4** | Price Tie Rule | `end_price >= start_price` settles **UP (`0`)**. | Implemented |
| **OD-5** | Trade & Position Caps | `MIN_TRADE_AMOUNT = 1 USDC` (`u64::MAX` full exit exempt), `max_position = min(1.5 * seed, 500 USDC)`. | Implemented |
| **OD-6** | Adaptive Seed Bounds | `DEEP_SEED_THRESHOLD = 100 USDC`, lean `[15%, 85%]`, deep `[10%, 90%]`, `R_MIN >= 5 USDC`. | Implemented |
| **OD-7** | Bond Formula | Symmetric `clamp(max(10 USDC, 1% * total_volume), 10 USDC, 250 USDC)`. | Implemented |
| **OD-8** | Schedule & Ring Size | BTC & SOL `1h` cutoff `20m` prior, `4h` cutoff `60m` prior (early-open `+20m` / `+60m`), keeper checkpoint cadence `120s`, `64`-slot per-market ring. | Implemented |
| **OD-9** | Hard Liveness Timeouts | `FALLBACK_PROPOSE_DELAY = 12h`, `RAPID_VOID_WINDOW = 6h`, `PAUSE_EXPIRY = 72h`, `ARBITER_TIMEOUT = 7d`. | Implemented |
| **OD-10** | Vault Leaky Bucket | `LEAK_WINDOW = 7 days`, `max_outflow_per_window` enforced in `create_market` and credited in `finalize_and_sweep`. | Implemented |
| **OD-11** | Progressive Governance | Phase 0 Operator transitions to multisig at `$100k USDC` cumulative volume or `60 days`; Mainnet revokes program upgrade authority (`--final`). | Locked |
| **OD-12** | Collateral & Zero Gate | Native 6-decimal SPL USDC (`29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU`), open permissionless wallet access on every instruction. | Implemented |
