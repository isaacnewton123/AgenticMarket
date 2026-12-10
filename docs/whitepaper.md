# Agentic Market Whitepaper

> **Non-Custodial On-Chain Prediction Markets Built for Human-Directed AI Agents**  
> **Website:** `https://agenticmarket.fun` · **Documentation:** `https://docs.agenticmarket.fun` · **Cluster:** Solana Devnet (Mock SPL USDC)

---

## Abstract

Prediction markets turn real-world uncertainty into clear probabilities, yet traditional platforms are designed around manual browser sessions: connecting browser extensions, watching candlestick charts, polling order books, and signing every confirmation dialog by hand. At the same time, emerging AI assistants can reason over news, market prices, and probabilities in plain conversation, but lack a safe, open, non-custodial venue where they can execute trades from a user's own wallet without trusting a centralized exchange or custody server.

**Agentic Market** separates market discovery and transaction construction from wallet custody and signing. Markets live inside an on-chain Solana Anchor program (`agentic_market`), backed by a Complete-Set Fixed Product Market Maker (FPMM), native 6-decimal SPL USDC settlement, per-market Pyth oracle checkpoint rings, deterministic dispute arbitration, and role-separated operational keys. Users never create website accounts or deposit funds into the platform: any Solana wallet (including Phantom, Coinbase Agentic Accounts, or agent-managed wallets via Muse or Grok) prepares unsigned transactions through a stateless REST API or 11-tool Model Context Protocol (MCP) server, inspects human-readable rules and quotes, and signs directly on-chain.

---

## 1. Design Philosophy & Non-Custodial Guarantees

Agentic Market enforces four strict system boundaries across its smart contracts, backend API, off-chain workers, and storefront:

1. **Zero Platform Custody & Zero Logins:** Neither `agenticmarket.fun` nor the public Agent Read Layer API stores private keys, session cookies, email logins, or custodial balances. Every `/build-tx`, `/build-dispute-tx`, `/build-redeem-tx`, and `/build-redeem-batch-tx` call returns unsigned Solana transaction instructions only.
2. **LLM Never Signs & Never Controls Funds:** Language models are strictly isolated from wallets and private keys. Even in the off-chain Curator and Resolver workers, models only structure market metadata drafts or assess allowlisted public evidence pages; every transaction signature comes from a deterministic worker or explicit operator keypair, and user trades always require signatures from the user's own wallet.
3. **Unstoppable Exits:** Market entry and exits are permissionless (`no allowlists`, `no router middlemen`, `no token-approval traps`). Even under an emergency `pause`, `sell`, `redeem`, and `redeem_void` instructions remain executable for all position holders, and global pauses expire automatically after `72 hours`.
4. **Honest Stage Separation:** The protocol runs live on **Solana Devnet** using mock SPL USDC (`29d6BumZ...`) with separated operational keys (`update_roles`) and retains program upgrade authority during Devnet iteration. Moving to `mainnet-beta` requires a completed third-party audit, multisig authority transfer, and permanent revocation of upgrade authority (`--final`).

---

## 2. On-Chain Program Architecture (`agentic_market`)

### 2.1 Commit-to-ID (`market_id`)

Every market binds its complete static specification (`kind`, `outcome_count`, `start_time`, `cutoff_time`, `end_time`, `dispute_window`, `source_timeout`, `twap_window`, `seed`, `max_position`, `initial_prob_up_bps`, `start_price`, `rules_hash`) into a deterministic 32-byte identifier:

$$\text{market\_id} = \operatorname{sha256}(\text{"agentic\_market:v5:market\_id"} \parallel \operatorname{LE}(\text{CreateMarketParams}))$$

Because `rules_hash` is committed into `market_id` at creation, neither operators nor proposers can alter resolution criteria after trading opens. Full JSON rules documents are served publicly from `/rules/:rulesHash`.

### 2.2 Account Layout & PDAs

- **`Config` PDA (`["config"]`):** Stores program role keys (`authority`, `keeper`, `resolver`, `arbiter`, `guardian`), SPL USDC mint, Pyth feed ID/key, `Vault` leaky-bucket outflow caps, and global pause deadline (`max 72h`).
- **`Vault` Token Account PDA (`["vault"]`):** Holds pooled protocol seed reserves, active market collateral, and proposer/disputer bonds denominated in 6-decimal SPL USDC.
- **`Market` PDA (`["market", market_id]`):** Holds live FPMM reserves (`r0`, `r1`), accumulated protocol fees, net cost basis (`total_net_cost_basis`), proposal/dispute state, and resolution timestamps.
- **`PriceRing` PDA (`["price_ring", market]`):** An isolated per-market circular buffer storing up to `64` Pyth oracle timestamps and price samples (~`126 minutes` at `120s` cadence) so price settlement does not depend on external indexers.
- **`Position` PDA (`["position", market, user]`):** Tracks user shares (`shares[0..1]`), non-transferable ownership, and saturating `net_cost_basis` used for deterministic `Void` refunds. Closing positions on `redeem` or `redeem_void` reclaims rent back to the user.

### 2.3 Continuous Early-Open Slot Cadence & Sniper Defense

Hourly and 4-hour BTC price markets close trading early (`20 minutes` before `end_time` for `Price1h`; `60 minutes` before `end_time` for `Price4h`) to block last-second oracle latency sniping. To prevent tradeable dead zones during cutoff windows, the Keeper opens the **next** slot early (`+20m` ahead on `Price1h`, `+60m` ahead on `Price4h`) with strict slot idempotency keyed on `(kind, end_time)` persisted via SQLite + on-chain scans. On-chain sniper guards additionally validate oracle timestamps against staleness (`2x heartbeat`) and confidence intervals (`max_conf_bps`).

---

## 3. Complete-Set AMM Mathematics & Fee Curves

For a binary market with pool reserves $r_0, r_1$, Vault-held seed shares $v_0, v_1$, trader shares $u_0, u_1$, and collateral $C$:

$$r_i + v_i + u_i = C \qquad (i \in \{0, 1\})$$

Marginal probability is scaled by $\text{PRICE\_SCALE} = 10^9$:

$$P_0 = \frac{r_1}{r_0 + r_1}, \qquad P_1 = 10^9 - P_0$$

### 3.1 Constant-Product Execution (`calc_buy` / `calc_sell`)

All intermediate arithmetic runs in checked `u128` (Rust) and `BigInt` (TypeScript read layer) with rounding strictly favoring the pool/vault (`INV-1` solvency parity):

- **Buy with USDC input $a$:**  
  $\text{fee} = \lceil a \cdot \text{feeBps} / 10{,}000 \rceil$, $x = a - \text{fee}$,  
  $r_i' = \lceil r_i r_{\bar{i}} / (r_{\bar{i}} + x) \rceil$, $\text{shares}_{\text{out}} = r_i + x - r_i'$.
- **Sell $s$ winning/side shares:**  
  With $B = r_0 + r_1 + s$, gross collateral extracted is $c = \lfloor (B - \lceil \sqrt{B^2 - 4 s r_{\bar{i}}} \rceil) / 2 \rfloor$, and net USDC payout is $c - \lceil c \cdot \text{feeBps} / 10{,}000 \rceil$.

### 3.2 Dynamic & Opening Fee Schedules

Effective fee rate equals $\max(\text{dynamicFeeBps}(t),\ \text{openingFeeBps}(t))$:

- **Opening Decay (Price Markets):** Starts at `250 bps` (`2.5%`) at creation and decays linearly to `100 bps` (`1.0%`) over the first `120s`.
- **Dynamic End-of-Market Ramp (All Markets):** Ramps linearly from `100 bps` (`1.0%`) to `300 bps` (`3.0%`) across the final `15m` (`Price1h`) or `30m` (`Price4h` and `TrendBinary`) before `cutoff_time` on both buys and sells.
- **Seed & Position Caps:** `MIN_SEED = 30 USDC`, minimum side reserve `R_MIN >= 5 USDC`, minimum trade `1.00 USDC` (full position exit exempt), and per-wallet cap `max_position = min(1.5 * seed, 500 USDC)`.

---

## 4. Autonomous Resolution, Evidence Quorum & Arbitration

### 4.1 Price Markets (`Price1h` & `Price4h`)

1. During the market's active window, the Keeper posts Pyth `PriceUpdateV2` BTC/USD or SOL/USD samples into the market's `PriceRing` PDA (`Market.feed_id`).
2. After `end_time`, the Resolver brackets `end_time` using recorded checkpoints (or `close_trading` / fallback Pyth reads) and calls `propose_resolution` backed by a proposer bond:
   $$\text{bond} = \operatorname{clamp}(\max(10\text{ USDC},\ 1\% \times \text{volume}),\ 10\text{ USDC},\ 250\text{ USDC})$$
3. If unchallenged during `dispute_window`, anyone can finalize and trigger `redeem` at `1.00 USDC` per winning share.
4. If challenged via `dispute`, the Arbiter worker (`--mode=arbiter`) evaluates the recorded on-chain `PriceRing` evidence deterministically (`end_price` vs. `start_price`) and calls `arbitrate` to either uphold the proposal (forfeiting the disputer's bond) or flip to the opposite outcome.

### 4.2 Curated Event Markets (`TrendBinary`)

Event markets cover crypto, macro, and public real-world outcomes through a strict human-gated pipeline:

1. **Draft & Fetch Check (`--mode=curator`):** A key-less curator generates candidate market questions into a local SQLite WAL queue, validating allowlisted URLs (excluding Cloudflare-blocked or JS-only pages where content cannot be extracted reliably).
2. **Operator Approval (`scripts/curator-queue.ts`):** No market ever auto-launches. The operator reviews fetch checks, category, timing, and rules, then approves and signs `create_market` (`create-event-market.ts`).
3. **Parallel Multi-Source Evidence Quorum (`--mode=resolver`):** Once ended, the Resolver fetches all configured truth URLs with a browser-grade client + Cloudflare detection, assesses each source in parallel via `invokeLlmJson` (`NVIDIA NIM` / `Gemini`), requires a quorum across `>= 2` verified domains (including `>= 1` non-wiki domain) with a hashed `evidence_hash`, and enforces `15m` failure backoff + per-tick LLM caps. If consensus cannot be formed before `source_timeout`, the market falls back cleanly to `Void`.
4. **Disputes & Cost-Basis `Void` Protection:** Event disputes are adjudicated via operator CLI (`scripts/arbitrate.ts`), with a permissionless `7-day` dead-man switch (`finalize_and_sweep`) guaranteeing `Void` unlock if arbitration stalls. Under `Void`, `redeem_void` refunds `net_cost_basis` (pro-rata scaled only if fee/reward bounds apply, with `void_pool = min(total_net_cost_basis, collateral + net_fees)`) at `0%` exit fee.

---

## 5. Role Separation, Solvency Watcher & Security Controls

To eliminate single-key blast radius during operations:

- **On-Chain Role Separation (`update_roles`):** `Config` enforces dedicated signers for `keeper` (market launch + checkpoints), `resolver` (proposals), `arbiter` (disputes), `guardian` (`pause` only), and `authority` (`update_roles`, `unpause`, `create_market` for events). Note: `authority` retains Devnet upgrade authority while testing; Mainnet deployment transitions `authority` to a 2-of-3 multisig and revokes upgrade authority permanently (`--final`).
- **Deterministic Guardian (`--mode=guardian`):** Evaluates global `INV-1` solvency conservation and per-market ledger reconciliation. It calls `pause` via private RPC **exclusively** on measurable math/solvency deficits — never on external web errors or RPC flakiness.
- **6-Signal Solvency Watcher (`--mode=watcher`):** Runs completely key-less and alerts operators on resolver SOL/USDC depletion, faucet balance drops, stuck markets past resolution windows, newly disputed markets, or stale worker heartbeats.
- **$O(1)$ 7-Day Vault Leaky Bucket:** Caps net protocol seed outflow per rolling `604,800s` window (`max_outflow_per_window`), preventing rapid vault exhaustion while keeping user market `collateral` and `bond_balance` untouchable (`INV-1`, `INV-6`).

---

## 6. Agent Execution Stack (MCP, REST & Storefront)

AI assistants integrate with Agentic Market through three zero-custody surfaces:

- **1-Step Agent Setup (`/how-it-work`):** Beginners create a Solana Devnet wallet (Phantom or Coinbase Agentic Accounts, or ask Muse/Grok), paste a single prompt that teaches the skill and connects MCP, claim Devnet USDC + SOL from `/faucet` (protected by atomic SQLite per-wallet, visitor, `ip_hash`, and global daily caps), and trade purely through conversation.
- **`POST /mcp` (11 Tools):** Exposes `list_markets`, `get_market`, `get_quote`, `build_trade_tx`, `build_create_ata_tx`, `build_redeem_tx`, `build_redeem_batch_tx`, `build_dispute_tx`, `get_agent_portfolio`, `get_leaderboard`, and `get_resolved_markets`.
- **Fresh-RPC REST Read Layer & Streams:** `/markets`, `/quote` (enforces min/max caps), `/history`, `/price-feed`, `/rules/:rulesHash`, `/openapi.json`, `/llms.txt`, and live SSE updates read directly from fresh Solana RPC state for quoting while indexing closed trades into SQLite with deduplicated cost-basis realization.

---

## 7. Live Devnet Identifiers & Verification Summary

| Component | Identifier (Solana Devnet) |
| --- | --- |
| Program (`agentic_market`) | `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP` |
| Mock SPL USDC Mint (6 dec) | `29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU` |
| Pyth BTC/USD `PriceUpdateV2` | `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` |
| Pyth SOL/USD `PriceUpdateV2` | `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE` |
| `Config` PDA / `Vault` PDA | `2SfVDKzkGVEvtV4uoi73txDeTjJJLFSsfSZHxZNfKfaE` / `WrTqtiJTXDTgjKStNznqqtAUKztrZ1XESFjcK3JpbF4` |

**Before Solana Mainnet Launch (`mainnet-beta`):**
1. Complete an independent third-party security audit of `program/programs/agentic_market/`.
2. Transfer `Config.authority` to a multi-party threshold multisig.
3. Permanently revoke program upgrade authority (`solana program set-upgrade-authority --final`).
