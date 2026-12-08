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
| **Oracle Bracketing History** | `BinaryEngine` executes 2 historical `STATICCALL`s (`getRoundData(r)` and `getRoundData(r+1)`) directly against Chainlink Proxy on BSC, with `phaseId + 1` rollover handling. | Pyth Pull Oracle (`PriceUpdateV2`) only holds the latest posted price per feed account. Added a dedicated **per-market** 64-checkpoint circular `PriceRing` PDA (`seeds = ["price_ring", market.key()]`, created inside `create_market`) populated by `Config.keeper` via `post_price_checkpoint` (~120s cadence while the market is `Active` or `Closed`) so `propose_outcome` can verify bracketing timestamps around `market.end_time` on-chain with `<= 2x heartbeat` staleness checks without cross-market eviction. | Pyth accounts on Solana overwrite previous observations rather than storing indexed historical round arrays like Chainlink AggregatorV3; per-market rings guarantee concurrent markets cannot evict each other's bracketing pairs. |
| **Bond Escrow & Payouts** | Internal `bondFree` / `bondLocked` accounting mappings inside `EngineBase` (`depositBond` / `withdrawBond`), zero transfers until withdrawal. | Proposal and Dispute bonds (`clamp(max(10, 1% * total_volume), 10, 250)` USDC) transfer directly via `token_interface::transfer_checked` between `proposer_usdc` / `disputer_usdc` and the PDA vault, tracked in `Config.bond_balance` and pushed directly back to token accounts in `arbitrate` / `finalize_and_sweep`. | Avoids requiring separate per-user `BondAccount` PDAs and matches the Phase 2 instruction list (`propose_outcome`, `dispute`, `arbitrate`, `finalize_and_sweep`) directly without extra bond-deposit/withdraw transactions. |
| **Evidence Storage** | Fixed 32-byte `bytes32 evidenceHash` inside EVM storage/events. | `String` (IPFS CIDv0/CIDv1 up to `MAX_EVIDENCE_LEN = 64` bytes via `#[max_len(64)]`) stored on `Market` (`evidence_hash`, `counter_evidence_hash`) and emitted in `OutcomeProposed` / `OutcomeDisputed`. | Matches Phase 2 instruction parameter spec (`evidence_hash` IPFS CID string). |
| **Explicit Trading Close** | Zero-tx virtual close (`block.timestamp >= cutoffTime`). | Added permissionless `close_trading` instruction transitioning `Active -> Closed` after `cutoff_time` (while `buy` and `sell` still enforce `cutoff_time` directly so late trades never slip through even before `close_trading` is cranked). | Explicit `MarketState` account visibility for off-chain indexers while retaining EVM cutoff safety guarantees. |
| **Void Settlement Basis** | EVM `redeemVoid()` settles at TWAP price `twap0` / `twap1` from packed checkpoints. | Solana `finalize_and_sweep` still computes and emits `frozen_twap_up`, while `redeem_void` refunds each position's `Position.net_cost_basis` (no fee), backed by `void_pool = min(total_net_cost_basis, market.collateral + net_fees)` with `total_net_cost_basis` tracked on `Market`. | Mandated by Phase 2 settlement spec (`redeem_void` refunds cost basis) while enforcing `INV-1` vault solvency across fee/collateral conservation boundaries. |
| **Redemption & Account Closing** | `delete _positions[id][msg.sender]` for EVM EIP-3529 gas refunds. | `#[account(mut, close = trader, ...)]` on `Position` inside `redeem` and `redeem_void`, zeroing account data and refunding SOL rent lamports directly to the trader while preventing double-claims. | Solana equivalent of storage-slot deletion and rent reclamation. |
| **Pause Mechanics** | Per-market one-way `pause(key)` by Guardian (72h `PAUSE_EXPIRY` -> `Void`). | Distinguishes two separate mechanisms: (1) **Per-market `Paused` state** via `pause(Some(market))` (`Market.state = MarketState::Paused`, strictly one-way — `unpause(Some(market))` always rejects with `ErrorCode::PauseIsOneWay`, max 72h, exits via rapid `VOID` proposal or permissionless `Void` after 72h); and (2) **Global `Config` pause** via `pause(None)` / `unpause(None)` (`Config.paused` / `Config.paused_at`, protocol switch blocking `create_market` and `buy` only, auto-expiring at 72h, clearable early via `unpause(None)`). Neither blocks `sell`, `redeem`, or `redeem_void`. | Satisfies `SPEC-v5.md` one-way market `Paused` exits while adding an explicit protocol-level launch/buy circuit breaker without breaking unstoppable exits. |

---

## 5. Interpreted Spec Parameters (Phase 2)

1. **Bond Base (`volume` vs `collateral`):** Used `clamp(max(10 USDC, 1% * market.volume), 10, 250)` matching the Phase 2 specification verbatim (`SPEC-v5.md` §16 also uses `volume`).
2. **Arbiter Authorization & Bond Settling:** Enforced both `Config.arbiter` and `Market.arbiter` (`has_one = arbiter`); odd base-unit remainder in `loser_bond / 2` routes `1` base unit in favor of `Config.vault_balance` (`vault_cut = loser_bond - loser_bond / 2`, pool-favorable rounding).
3. **Checkpoint Monotonicity vs Fixed Spacing:** `post_price_checkpoint` enforces `verified.publish_time > price_ring.last_timestamp` (preventing duplicate/stale overwrites) rather than hard-reverting if a keeper posts slightly faster than 120s due to slot timing jitter.
4. **Proposer Reward Funding Pool:** Strictly capped at `market.fees_collected` (`min(fees_collected, max(5% * fees_collected, 2 USDC))`), returning `0` on zero-fee markets without touching `market.collateral`.

### Pause Architecture Precision (Two Distinct Mechanisms)

`program/programs/agentic_market/src/instructions/pause.rs` separates two distinct pause mechanisms that serve different roles in `SPEC-v5.md` vs protocol-level operations:

1. **Per-Market `Paused` State (`pause(Some(market))` — `SPEC-v5.md` Market Pause):**
   - Triggered by `Config.authority` on an `Active` market, recording `Market.state = MarketState::Paused`, `Market.pause_time = now`, and freezing TWAP accumulation (`advance_twap(market, now)`).
   - **Strictly one-way (`NO unpause exists`):** Calling `unpause(Some(market))` always fails with `ErrorCode::PauseIsOneWay`.
   - **Max 72-hour bound & exit paths:** `buy` reverts (`MarketNotActive`); `sell` remains open until `cutoff_time` (`MarketState::require_tradable_for_sell`); settlement exits either via rapid `OUTCOME_VOID` proposal (`6h` `RAPID_VOID_WINDOW`), Trend outcome proposal after `end_time`, or permissionless `finalize_and_sweep` -> `Void` once `now >= pause_time + PAUSE_EXPIRY` (`72h`).
2. **Global `Config` Pause (`pause(None)` / `unpause(None)` — Protocol Switch):**
   - Protocol-level switch stored on `Config.paused` and `Config.paused_at` (not `SPEC-v5.md`'s per-market `Paused` state).
   - Blocks `create_market` and `buy` only (`ErrorCode::ProtocolPaused`). Never blocks `sell`, `redeem`, `redeem_void`, or settlement/finalization (`close_trading`, `propose_outcome`, `dispute`, `arbitrate`, `finalize_and_sweep`).
   - **Auto-expires at 72h:** `Config::is_globally_paused(now)` evaluates `self.paused && now < self.paused_at.saturating_add(PAUSE_EXPIRY)`, automatically unblocking after `72h`, and can be cleared early by `Config.authority` via `unpause(None)`.

---

## 6. `PriceRing` Equivalence Analysis vs `SPEC-v5.md` (**RESOLVED — Per-Market `PriceRing` PDAs**)

In EVM (`contract/src/BinaryEngine.sol`), `_rings[marketId]` is a **per-market** 64-entry ring of AMM cumulative probability (`cum0`) checkpoints used for trailing-window TWAP Void settlement (`SPEC-v5.md` §5.3), while BTC/USD end-price resolution queries Chainlink's persistent historical `getRoundData(roundId)` directly on-chain (`SPEC-v5.md` §3B). Because Solana Pyth `PriceUpdateV2` accounts only hold the latest price observation, the initial Phase 2 commit introduced a single shared `PriceRing` PDA (`seeds = ["price_ring", feed_id]`).

The Phase 2B audit identified that a shared per-feed ring rotates out every ~126 minutes (`63 * 120s`), which would cause `propose_outcome(OUTCOME_UP | OUTCOME_DOWN)` to revert with `PriceCheckpointNotBracketing` by the time `FALLBACK_PROPOSE_DELAY` (`12h`) opens under concurrent markets.

### Resolution Implemented (Matches EVM Per-Market Ring Isolation)

1. **Per-Market PDA Ownership (`seeds = ["price_ring", market.key()]`):** Created atomically inside `create_market` (removed from `initialize` and `Config`). Every `PriceRing` stores `market: Pubkey`, `config: Pubkey`, and `feed_id: [u8; 32]`.
2. **State-Gated Keeper Writes (`Active` or `Closed`):** `post_price_checkpoint` targets a specific market + its `PriceRing`, enforces `matches!(market.state, MarketState::Active | MarketState::Closed)` (allowing the keeper to land the post-`end_time` bracketing checkpoint after cutoff, then rejecting writes once `Proposed`, `Disputed`, `Final`, `Void`, or `Paused`), and preserves strict timestamp monotonicity.
3. **Cross-Market Isolation & 12h Fallback Preservation:** `propose_outcome` validates `ring.market == market.key()` and matching PDA seeds. Market B receiving >64 checkpoints spanning >12 hours never rotates or affects Market A's bracketing pair, so a non-resolver fallback proposer can propose Market A's real `OUTCOME_UP`/`OUTCOME_DOWN` after `end_time + 12h`, finalize, and redeem 1:1 (`test_phase2_per_market_price_ring_isolation_and_12h_fallback`).
4. **$N-1$ Accumulator Unity & Virtual Stop Time:** Per-market `Market.twap_cum_up` enforces binary $N-1$ unity (`1` accumulator; `DOWN = PRICE_SCALE - UP`) stopped cleanly at $t_{\text{stop}} = \min(\text{now},\ \text{cutoff\_time},\ \text{pause\_time})$.

### Remaining Design Notes (Intentional Phase 2 Scope)

1. **Per-Market Ring Retention Under Redundant Writes:** A single market's `PriceRing` retains 64 checkpoints (`~126m` at `120s`), so in production the keeper only needs to post checkpoints for a closing/ended price market until the first post-`end_time` observation lands (and stops once `Proposed` rejects further posts).
2. **Scalar Active-Interval TWAP vs Trailing-Window `W` (`SPEC-v5.md` §5.3):** `Market.twap_cum_up` averages probability across `[start_time, t_stop]` (`twap_window` is validated in `create_market` rather than sliced via a separate AMM probability ring), while `redeem_void` refunds `Position.net_cost_basis` directly per `SPEC-v5.md` §3.
3. **Unproposed Post-Cutoff Markets Route via 12h Fallback `OUTCOME_VOID`:** Unproposed markets use fallback `propose_outcome(OUTCOME_VOID)` at `end_time + 12h` + dispute window rather than a separate `voidIfSourceTimeout` instruction.

---

## 7. Phase 2 Quality, Security & Lint Alignment Audit

- **Full-Program `solana-mcp` `program_autofixer` Pass:** Audited every file in `program/programs/agentic_market/src/` (lib, constants, error, events, state, math, pyth, and all 14 instruction modules) — **0 issues** (`require_another_tool_call_after_fixing: false`) both before and after non-behavior-changing skill-conformance fixes.
- **Skill-Conformance Fixes (Zero Behavior Change):** Replaced `unreachable!()` in `create_market.rs`, converted unchecked subtractions/divisions/casts in `math.rs`, `pyth.rs`, `state.rs`, and `arbitrate.rs` to checked arithmetic and `TryFrom`, added explicit `token_program` owner verification on optional `proposer_usdc` / `disputer_usdc` accounts in `finalize_and_sweep.rs`, and cleared all `cargo clippy --all-targets` + `cargo fmt --check` warnings across program and test targets (`MockPythSpec`, `TxResult`).

---

## 8. Phase 3 — Off-Chain Stack, CI, Deploy & Docs Overhaul (`solana/full-port`)

1. **Shared Solana IDL Client (`scripts/export-idl.ts`, `app/src/solana/program.ts`):** Synced `program/target/idl/agentic_market.json` (15 instructions, 4 accounts, 57 errors) and built pure `@anchor-lang/core@^1.2.2` + `@solana/web3.js@^1.98.0` + `@solana/spl-token@^0.4.15` encoders/decoders (`BorshCoder` PascalCase enum variants + `snake_case` fields), `sha256` `computeMarketId`, PDA derivations (`Config`, `Vault`, `Market`, `PriceRing`, `Position`, ATA), and verified `PriceUpdateV2` parser. Deleted `app/src/abi/` and `agenticmarket/lib/abi/`.
2. **Devnet Verification Against Canonical Solana Accounts:**
   - Program ID: `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`
   - Devnet SPL USDC Mint (`6` decimals): `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`
   - Devnet Pyth BTC/USD Sponsored `PriceUpdateV2`: `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` (live `PriceUpdateV2`, `expo = -8`, parsed cleanly by both `workers/` and `app/`).
3. **Workers (`workers/`, `13/13` tests + live Devnet `--dry-run`):** Replaced `chainlink.ts` + `viem` with `pyth.ts` (`PriceUpdateV2` validation + per-market circular 64-entry `PriceRing` bracketing), `rpc-pool.ts`, Solana `price-engine.ts` (`create_market` + `post_price_checkpoint`), `curator-resolver.ts` (`propose_outcome` + `finalize_and_sweep`), `solvency-watcher.ts` (`INV-1` in native 6-decimal USDC), and `guardian.ts` (`pause`), removing every Agent ID gate reference.
4. **Agent Read Layer (`app/`, `21/21` tests + live Devnet `/health`):** Kept all HTTP/MCP/SSE route paths and shapes intact while swapping `viem`/calldata to fresh Solana RPC quotes (`no-store`) and zero-signature base64 Anchor transactions (`tx-builder.ts`). `/build-approve-tx` now returns an idempotent SPL USDC ATA creation instruction (`createAssociatedTokenAccountIdempotentInstruction`) since SPL tokens do not use ERC-20 `approve()`, and `agentIdVerified` was removed cleanly from quote preflight responses.
5. **Storefront (`agenticmarket/`, `21/21` tests + `next build` across `24/24` routes):** Added `lib/solana-config.ts` (Solscan Devnet links + canonical constants), migrated `NetworkBadge`, `format.ts` (case-sensitive Base58 validation + `formatUsdc` + `formatOraclePrice8`), `command-search.ts`, `agent-setup.ts` (`/agent-setup/prompt.md` + `skill.md`), `prompt-templates.ts`, and pages/components (removing every Agent ID mention while preserving all `min-w-0` shrink-chain classes).
6. **Cleanup After Pre-Deletion Gates Passed:** Fixed duplicate test copy in `program/programs/agentic_market/tests/agentic_market.rs` caught by `cargo clippy --all-targets`, verified `20/20` Rust/LiteSVM + `workers` + `app` + `agenticmarket` gates green, then deleted `contract/`, removed `viem` from root `package.json`, rewrote `scripts/dev-local.ts` (`--smoke-test` live against Devnet), updated `deploy/` (`Dockerfile`, `docker-compose.yml` + `agenticmarket-resolver`, `env.*.example`), updated `.github/workflows/{ci,deploy-vps}.yml`, created `docs/DEVNET.md`, and updated active `docs/` + `docs-site/content/docs/` (tagging legacy EVM ADRs/audit reports clearly as historical).
