# ADR-0004: Full Port to Solana (Anchor 1.2.2) & Removal of Agent Gate

- **Status:** Accepted
- **Date:** 2026-12-08
- **Decision Makers:** Core Architecture & Engineering
- **Supersedes (on Solana branch):** Chain layer & Agent Gate sections of [ADR-0001](./0001-v5-architecture-and-toolchain.md) and [ADR-0003](./0003-network-deployments.md) (EVM artifacts remain untouched until Phase 3 cleanup)
- **Phases Completed:** Phases 1–3 Complete — On-chain `agentic_market` (15 instructions, `20/20` Rust/LiteSVM tests), off-chain Solana stack (`app/` Read Layer, `workers/` Keeper/Resolver/Watcher, `agenticmarket/` storefront), CI (`ci.yml`), `docs/DEVNET.md`, and docs overhaul (legacy `contract/` removed).

---

## 1. Context

To align Agentic Market (`agenticmarket.fun`) with native high-throughput Solana execution ahead of the **9 December 2026 (04:00 WIB / UTC+7)** hackathon submission deadline, the protocol is pivoting its settlement layer from BNB Smart Chain (Solidity/Foundry/Chainlink/USDT) to **Solana (Anchor/Rust/Pyth/SPL USDC)**.

Rather than initializing an empty repository and rewriting the API, storefront, workers, and documentation from scratch, the team decided to overhaul this existing repository in-place on branch `solana/full-port`:
1. Preserve 100% of the **V5.0 economic model** locked in `SPEC-v5.md` and the overall application workflow (markets, quoting, transaction building, workers, storefront).
2. Replace **only** the blockchain layer (Anchor 1.2.2 + `anchor-spl` `token_interface` + Pyth Pull Oracle) and remove the Agent ID Gate completely.
3. Stage the migration cleanly across three phases — starting with Phase 1 (`program/`, LiteSVM unit/integration suite, and protocol docs) before updating off-chain services and UI in subsequent phases.

---

## 2. Decision

1. **In-Place Overhaul on `solana/full-port`:**
   - All Solana work lands on branch `solana/full-port` (branched cleanly from `main`).
   - Legacy EVM contracts (`contract/`) remain untouched during Phase 1 as the mathematical reference implementation and will be removed in Phase 3.
2. **Anchor 1.2.2 Program (`agentic_market`, `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`):**
   - Built with Anchor `1.2.2`, Agave CLI `4.3.2`, Rust `1.89.0`, and platform-tools `v1.57`.
   - Accounts (`Config`, `Market`, `PriceRing`, `Position`) use PDA seeds (`["config"]`, `["vault"]`, `["market", market_id]`, `["price_ring", market]`, `["position", market, trader]`) with canonical bumps stored at creation, `InitSpace` sizing, and reserved expansion padding (`_reserved`).
   - Implements the complete **15-instruction** Phase 1–2 lifecycle: `initialize`, `fund_vault`, `create_market`, `buy`, `sell`, `post_price_checkpoint`, `close_trading`, `propose_outcome`, `dispute`, `arbitrate`, `finalize_and_sweep`, `redeem`, `redeem_void`, `pause`, `unpause`.
   - Separates one-way per-market `Paused` (`MarketState::Paused`, `unpause` rejected with `PauseIsOneWay`, `72h` expiry -> `Void`) from the protocol-level global `Config` pause switch (`Config.paused` / `Config.paused_at`, blocks `create_market`/`buy` only, `72h` auto-expiry, clearable via `unpause(None)`).
   - Commit-to-ID `MarketKey` integrity is preserved via `sha256` (`solana_sha256_hasher::hashv`) over domain tag `"agentic_market:v5:market_id"` and all immutable market parameters.
3. **Unchanged V5.0 Economics (Per `SPEC-v5.md`):**
   - Native **6-decimal SPL USDC** (`UNIT = 1_000_000`), removing the EVM `10^12` boundary scaling while preserving exact integer semantics.
   - **Collateralized FPMM:** Unbalanced Trend seeding ($R_i = S \cdot \min(p)/p_i$, `vault_shares`), `[15%, 85%]` bounds for `seed < 100 USDC`, `[10%, 90%]` for `seed >= 100 USDC`, $R_{\min} \ge 5\text{ shares}$, and 50/50 balanced seeding for BTC & SOL price markets.
   - Position cap $\min(1.5 \times \text{seed},\ 500\text{ USDC})$ tracked via saturating `net_cost_basis`, non-transferable `Position` PDAs, `MIN_TRADE_AMOUNT = 1 USDC` with full-exit exemption (`FULL_EXIT_SENTINEL = u64::MAX`), symmetric `1% -> 3%` ceiling-rounded dynamic fees, `2.5% -> 1%` 120s opening fee decay on price markets, and the $O(1)$ 7-day rolling Leaky Bucket circuit breaker.
4. **Complete Removal of the Agent ID Gate:**
   - `AdapterRegistry`, `AgentIdAdapter`, and all buy-side gating checks are permanently removed. Any Solana wallet can call `buy` and `sell`.
   - `sell` remains unconditionally permissionless and never checks `Config.paused`.
5. **Oracle & Token Layer:**
   - **Collateral:** SPL Token / Token-2022 via `anchor_spl::token_interface::transfer_checked` with post-transfer balance delta verification and explicit rejection of unsafe Token-2022 mint extensions (`TransferFeeConfig`, `PermanentDelegate`, `NonTransferable`, `MintCloseAuthority`, `ConfidentialTransferMint`, `ConfidentialTransferFeeConfig`, `TransferHook`).
   - **BTC/USD & SOL/USD Oracles:** Zero-dependency validated reader for Pyth Receiver (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`) `PriceUpdateV2` accounts (BTC/USD feed `0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43` & SOL/USD feed `0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d`), enforcing `VerificationLevel::Full`, staleness (`feed_max_staleness`), future skew (`<= 5s`), positive price, non-positive exponent, and confidence ratio (`max_conf_bps`).
6. **Devnet-First Deployment & Testing Strategy:**
   - Fast deterministic unit + SVM state verification via `LiteSVM` (`program/programs/agentic_market/tests/agentic_market.rs`), static security verification via `solana-mcp` `program_autofixer`, followed by Solana Devnet deployment before any mainnet consideration.

---

## 3. Consequences

- **Positive:** Preserves all V5.0 invariants (`INV-1` through `INV-11`) across 15 on-chain instructions and 20 Rust/LiteSVM tests without rewriting application workflows; eliminates `1e12` decimal scaling overhead; removes Agent ID gate friction so any Solana wallet/agent can trade immediately.
- **Trade-offs & Status:** Phase 1 (`program/`), Phase 2 (full settlement lifecycle & per-market `PriceRing` isolation), and Phase 3 (off-chain `app/`, `workers/`, `agenticmarket/`, CI, `deploy/`, docs overhaul, and legacy `contract/` removal) are complete on `solana/full-port`. See [`docs/DEVNET.md`](../DEVNET.md) for manual Operator Devnet deployment and `PORTING-NOTES.md` §§6–8.
