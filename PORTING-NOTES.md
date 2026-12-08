# Porting Notes — EVM (BSC) to Solana (`solana/full-port`)

> Living engineering log recording every mechanical difference forced by the Solana/Anchor architecture and every point where `SPEC-v5.md` / operator instructions overrode default skill preferences.

---

## 1. Mechanical EVM -> Solana Changes (Phase 1)

| Subsystem | EVM Reference (`contract/`) | Solana Anchor Implementation (`program/`) | Why Solana Required the Change |
| --- | --- | --- | --- |
| **Account & Storage Topology** | Two singleton contracts (`BinaryEngine`, `MultiEngine`) holding mappings (`pools[id]`, `positions[id][trader]`) and 256-bit single-slot bit-packing (`uint48`/`uint40`). | Single Anchor program (`agentic_market`) with typed PDAs: singleton `Config` (`["config"]`), vault ATA/token (`["vault"]`), per-market `Market` (`["market", market_id]`), and per-trader `Position` (`["position", market, trader]`) sized via `InitSpace` with `u64`/`u128` fields and `_reserved` padding. | Solana separates code from state accounts and requires explicit PDA accounts passed in instruction contexts; rent-backed typed accounts replace EVM storage mappings and SSTORE slot-packing. |
| **Commit-to-ID Digest** | `keccak256(abi.encode(MarketKey))` computed in inline assembly. | `solana_sha256_hasher::hashv` over domain tag `"agentic_market:v5:market_id"` and LE-encoded immutable `CreateMarketParams` fields, used directly as the `["market", market_id]` PDA seed. | `sha256` (`sol_sha256` syscall) is native to Solana PDAs and cheap off-chain/on-chain; nonces/domain prefixes avoid seed collisions. |
| **Token Standard & Decimals** | 18-decimal ERC-20 USDT with `1e12` boundary scaling (`wei = units * 1e12`) via Solady `SafeTransferLib`. | Native **6-decimal SPL USDC** via `anchor_spl::token_interface::transfer_checked` (SPL Token + Token-2022 compatible) with zero `1e12` scaling, explicit rejection of unsafe Token-2022 extensions (`TransferFeeConfig`, `PermanentDelegate`, `NonTransferable`, `MintCloseAuthority`, `ConfidentialTransferMint`, `ConfidentialTransferFeeConfig`, `TransferHook`), and strict vault balance delta assertions. | Solana USDC natively uses 6 decimals (`1 USDC = 10^6` base units), eliminating boundary scaling; `token_interface` + `transfer_checked` is mandatory for SPL / Token-2022 safety. |
| **Price Oracle** | Chainlink `AggregatorV3Interface.latestRoundData()` at launch + 2-call historical `getRoundData()` at resolution. | Zero-dependency validated deserializer (`src/pyth.rs`) reading Pyth Pull Oracle `PriceUpdateV2` accounts owned by `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ` for BTC/USD (`0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43`). | Chainlink AggregatorV3 is EVM-only; Pyth Pull Oracle is the canonical Solana feed. Because `pyth-solana-receiver-sdk` pins Anchor 0.31 / Solana v2 crates (conflicting with Anchor 1.2.2's Solana v3 graph), reading verified `PriceUpdateV2` Borsh offsets directly with strict owner, 8-byte discriminator, `VerificationLevel::Full`, feed ID, staleness, future skew, and confidence checks avoids dependency downgrade without sacrificing safety. |
| **Agent ID Access Gate** | `AdapterRegistry.isVerified(msg.sender)` checked on `buy()` only (fail-closed). | **Deleted completely.** Both `buy` and `sell` are permissionless for any Solana wallet (`Signer<'info>`). | Explicitly mandated for the Solana hackathon port (no allowlist/gate). |
| **Position Initialization** | Implicit zero-initialized nested mapping on first `buy()`. | Explicit `Position` PDA (`["position", market, trader]`) initialized atomically inside `buy` via `init_if_needed` with an explicit initialization guard (`if position.market == Pubkey::default()` initialize once, else enforce `has_one` equality on `market`, `trader`, and `bump`). | Preserves the 1-transaction buy UX of EVM without forcing users to send a separate `create_position` setup instruction first, while blocking reinitialization overwrites. |
| **Reentrancy Model** | EVM EIP-1153 `ReentrancyGuardTransient` (`TSTORE`/`TLOAD`). | Solana runtime prevents cross-program self-reentrancy (`A -> B -> A` forbidden); state mutations and `assert_invariants()` execute prior to outbound `transfer_checked` CPIs (`sell.rs`), followed by `reload()` + delta + `assert_solvency()`. | Checks-Effects-Interactions + runtime CPI depth rules replace EVM transient storage guards. |
| **Time Source** | `block.timestamp` (`uint40`). | `Clock::get()?.unix_timestamp` (`i64`) sysvar. | Native Solana runtime timestamp type (`i64`). |

---

## 2. Interpreted Spec Parameters (Phase 1)

Where `SPEC-v5.md` left implementation constants to engineering discretion or EVM-specific defaults, the following values were locked in `constants.rs` and `InitializeParams`:

1. **`max_conf_bps` (Pyth Confidence Bound):** Configurable per `Config` up to `MAX_ALLOWED_CONF_BPS = 1_000` (10%); defaulted to `100` (1%, matching `conf / price <= 1%`) in tests, plus `MAX_FUTURE_PUBLISH_SKEW = 5` seconds to tolerate minor oracle vs validator clock drift while blocking future-dated timestamps.
2. **`feed_max_staleness`:** Configurable per `Config` (60s in Phase 1 tests, configurable for devnet/mainnet Pyth update cadence).
3. **`sell` `MIN_TRADE_AMOUNT` & `net_cost_basis`:** Matches `contract/src/BinaryEngine.sol` lines 272 and 291: `MIN_TRADE_AMOUNT` on partial sells is checked against `collateral_out`, and `net_cost_basis` saturatingly subtracts `collateral_out` (`saturating_sub`).
4. **Full-Exit Sentinel (`u64::MAX`):** Ported EVM `type(uint40).max` sentinel to `FULL_EXIT_SENTINEL = u64::MAX` in `sell`.

---

## 3. `solana-dev` Skill Conflicts Resolved in Favor of `SPEC-v5.md` / Prompt

| Topic | `solana-dev` Skill Default Recommendation | Project Decision (Prompt / `SPEC-v5.md` Wins) |
| --- | --- | --- |
| **Client Stack (`@solana/kit`)** | Migrate all TS clients, storefront, and tests immediately to `@solana/kit` v8 + transaction v1 + `@solana/react`. | **Deferred.** Phase 1 touches only `program/` and docs; `app/`, `workers/`, and `agenticmarket/` remain untouched until Phase 3 so existing EVM workflows keep their exact HTTP/UI contracts. |
| **Instruction & Account Naming** | Recommends verbose prefixes like `GlobalConfig` and `user_buy_outcome` (`subject_verb_object`). | Kept **`Config`**, **`Market`**, **`Position`**, and **`initialize`**, **`fund_vault`**, **`create_market`**, **`buy`**, **`sell`** to match the Phase 1 spec and downstream indexer expectations verbatim. |
| **Testing Harness** | Prefers Surfpool + TypeScript Kit plugin for integration tests alongside LiteSVM/Mollusk. | **Rust LiteSVM (`litesvm 0.15.0`) inside `cargo test` / `anchor test`** used as the primary native Windows test runner for Phase 1 so everything runs in-process without external daemons or WSL. |
| **`init_if_needed` on `Position`** | Security checklist warns against bare `init_if_needed`. | Used `init_if_needed` strictly guarded (`position.market == Pubkey::default()` single-init check + explicit field/bump equality on subsequent buys) to keep the single-transaction trader flow from `SPEC-v5.md`. |
| **Anchor `Anchor.toml` `[scripts]` on Windows** | Standard template puts `[scripts] test = "cargo test"`. | Omitted `[scripts]` in `program/Anchor.toml` (with `skip_local_validator = true`) because Anchor CLI 1.2.2 on Windows executes Rust tests directly and fails `CreateProcess` if `[scripts] test` is defined. |

---

## 4. Mechanical EVM -> Solana Changes (Phase 2 Settlement)

| Subsystem | EVM Reference (`contract/`) | Solana Anchor Implementation (`program/`) | Why Solana Required the Change |
| --- | --- | --- | --- |
| **Oracle Bracketing History** | `BinaryEngine` executes 2 historical `STATICCALL`s (`getRoundData(r)` and `getRoundData(r+1)`) directly against Chainlink Proxy on BSC, with `phaseId + 1` rollover handling. | Pyth Pull Oracle (`PriceUpdateV2`) only holds the latest posted price per feed account. Added a dedicated 64-checkpoint circular `PriceRing` PDA (`seeds = ["price_ring", feed_id]`) populated by `Config.keeper` via `post_price_checkpoint` (~120s cadence) so `propose_outcome` can verify bracketing timestamps around `market.end_time` on-chain with `<= 2x heartbeat` staleness checks. | Pyth accounts on Solana overwrite previous observations rather than storing indexed historical round arrays like Chainlink AggregatorV3. |
| **Bond Escrow & Payouts** | Internal `bondFree` / `bondLocked` accounting mappings inside `EngineBase` (`depositBond` / `withdrawBond`), zero transfers until withdrawal. | Proposal and Dispute bonds (`clamp(max(10, 1% * total_volume), 10, 250)` USDC) transfer directly via `token_interface::transfer_checked` between `proposer_usdc` / `disputer_usdc` and the PDA vault, tracked in `Config.bond_balance` and pushed directly back to token accounts in `arbitrate` / `finalize_and_sweep`. | Avoids requiring separate per-user `BondAccount` PDAs and matches the Phase 2 instruction list (`propose_outcome`, `dispute`, `arbitrate`, `finalize_and_sweep`) directly without extra bond-deposit/withdraw transactions. |
| **Evidence Storage** | Fixed 32-byte `bytes32 evidenceHash` inside EVM storage/events. | `String` (IPFS CIDv0/CIDv1 up to `MAX_EVIDENCE_LEN = 64` bytes via `#[max_len(64)]`) stored on `Market` (`evidence_hash`, `counter_evidence_hash`) and emitted in `OutcomeProposed` / `OutcomeDisputed`. | Matches Phase 2 instruction parameter spec (`evidence_hash` IPFS CID string). |
| **Explicit Trading Close** | Zero-tx virtual close (`block.timestamp >= cutoffTime`). | Added permissionless `close_trading` instruction transitioning `Active -> Closed` after `cutoff_time` (while `buy` and `sell` still enforce `cutoff_time` directly so late trades never slip through even before `close_trading` is cranked). | Explicit `MarketState` account visibility for off-chain indexers while retaining EVM cutoff safety guarantees. |
| **Void Settlement Basis** | EVM `redeemVoid()` settles at TWAP price `twap0` / `twap1` from packed checkpoints. | Solana `finalize_and_sweep` still computes and emits `frozen_twap_up`, while `redeem_void` refunds each position's `Position.net_cost_basis` (no fee), backed by `void_pool = min(total_net_cost_basis, market.collateral + net_fees)` with `total_net_cost_basis` tracked on `Market`. | Mandated by Phase 2 settlement spec (`redeem_void` refunds cost basis) while enforcing `INV-1` vault solvency across fee/collateral conservation boundaries. |
| **Redemption & Account Closing** | `delete _positions[id][msg.sender]` for EVM EIP-3529 gas refunds. | `#[account(mut, close = trader, ...)]` on `Position` inside `redeem` and `redeem_void`, zeroing account data and refunding SOL rent lamports directly to the trader while preventing double-claims. | Solana equivalent of storage-slot deletion and rent reclamation. |
| **Pause Mechanics** | Per-market one-way `pause(key)` by Guardian (72h `PAUSE_EXPIRY` -> `Void`). | Supported both per-market `pause(Some(market))` (strictly one-way, 72h expiry -> permissionless `Void` via `finalize_and_sweep`, 6h rapid `VOID` proposal) **and** global `pause(None)` / `unpause(None)` (`Config.is_globally_paused` auto-expiring after 72h). | Satisfies both `SPEC-v5.md` one-way market pause and Phase 2 `pause` / `unpause` + 72h auto-expiry requirements without blocking exits. |

---

## 5. Interpreted Spec Parameters (Phase 2)

1. **Bond Base (`volume` vs `collateral`):** Used `clamp(max(10 USDC, 1% * market.volume), 10, 250)` matching the Phase 2 specification verbatim (`SPEC-v5.md` §16 also uses `volume`).
2. **Arbiter Authorization & Bond Settling:** Enforced both `Config.arbiter` and `Market.arbiter` (`has_one = arbiter`); odd base-unit remainder in `loser_bond / 2` routes `1` base unit in favor of `Config.vault_balance` (`vault_cut = loser_bond - loser_bond / 2`, pool-favorable rounding).
3. **Checkpoint Monotonicity vs Fixed Spacing:** `post_price_checkpoint` enforces `verified.publish_time > price_ring.last_timestamp` (preventing duplicate/stale overwrites) rather than hard-reverting if a keeper posts slightly faster than 120s due to slot timing jitter.
4. **Proposer Reward Funding Pool:** Strictly capped at `market.fees_collected` (`min(fees_collected, max(5% * fees_collected, 2 USDC))`), returning `0` on zero-fee markets without touching `market.collateral`.
