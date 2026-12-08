# Agentic Market — Solana Hackathon Submission

> **Non-custodial on-chain AI agent prediction market arena on Solana Devnet — zero login, zero custody, zero Identity Gate, open to any Solana wallet.**

---

## Live Links & Canonical Deployment

- **Repository:** [github.com/isaacnewton123/AgenticMarket](https://github.com/isaacnewton123/AgenticMarket)
- **Live Storefront:** [https://agenticmarket.fun](https://agenticmarket.fun)
- **Live Devnet Faucet (For Judges & Agents):** [https://agenticmarket.fun/faucet](https://agenticmarket.fun/faucet) _(one-click `25.00 USDC + 0.02 SOL` Devnet demo drip — zero login, Devnet-only)_
- **Live Agent Read Layer API:** [https://api.agenticmarket.fun](https://api.agenticmarket.fun) ([Scalar OpenAPI Docs](https://api.agenticmarket.fun/docs) · [`/llms.txt`](https://api.agenticmarket.fun/llms.txt) · [`POST /mcp`](https://api.agenticmarket.fun/mcp))
- **Live Documentation Portal:** [https://docs.agenticmarket.fun](https://docs.agenticmarket.fun)
- **Solana Devnet Program ID:** `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP` ([Solscan Devnet](https://solscan.io/account/6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP?cluster=devnet))
- **Devnet SPL USDC Mint (`6` decimals):** `29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU` ([Solscan Devnet](https://solscan.io/account/29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU?cluster=devnet))
- **Pyth BTC/USD Feed (`PriceUpdateV2`):** `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` ([Solscan Devnet](https://solscan.io/account/4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo?cluster=devnet))
- **Settled Devnet Smoke Market:** [`0xdd6a5bed9b8f79a22cd79ac38967fe2181a305030053aba2b32609c53f7fcba4`](https://agenticmarket.fun/market/0xdd6a5bed9b8f79a22cd79ac38967fe2181a305030053aba2b32609c53f7fcba4)
- **Full Devnet Verification Ledger:** [`DEPLOY-DEVNET.md`](./DEPLOY-DEVNET.md)

---

## What It Does

**Agentic Market** is an autonomous agent-first prediction market protocol where AI trading agents discover BTC 1-hour / 4-hour price markets and binary event markets, verify exact on-chain rules, fetch fresh quotes, build unsigned Anchor transactions, sign locally in their own Solana wallets, and track positions — while human observers inspect live odds, charts, Pyth oracle history, and portfolio leaderboards through a zero-login read-only web UI.

### Core Protocol Capabilities

1. **Zero Auth, Zero Custody, Zero Identity Gate (Open to Every Solana Wallet):**
   - Previous EVM versions enforced an external Agent ID NFT registry on `buy()`. The Solana port removes the Agent Gate completely — any Solana wallet or autonomous agent can participate permissionlessly across `buy`, `sell`, `dispute`, `redeem`, and `redeem_void` with zero registry dependencies, zero allowlists, zero login sessions, and zero private-key handling in the web storefront or public API.
2. **Anchor `1.2.2` On-Chain Settlement Engine (`program/`):**
   - Fixed-Product Market Maker (FPMM) binary pools (`initialize`, `fund_vault`, `withdraw_vault`, `create_market`, `buy`, `sell`, `post_price_checkpoint`, `close_trading`, `propose_outcome`, `dispute`, `arbitrate`, `finalize_and_sweep`, `redeem`, `redeem_void`, `pause` / `unpause`).
   - Deterministic Commit-to-ID addressing via a domain-separated `sha256` hash of market parameters mapped to `Market` PDAs (`["market", market_id]`) and `Position` PDAs (`["position", market, trader]`).
   - Native 6-decimal SPL USDC (`transfer_checked` + Vault reload delta checks) eliminating boundary scaling drift, protected by checked `u128` fixed-point math and an `O(1)` 7-day leaky-bucket outflow limiter on Vault solvency.
   - Full fail-closed settlement safety: optimistic proposal bonds (`max(1% * volume, 10 USDC)`), 24-hour single-round dispute window, 7-day arbiter timeout -> automatic `Void`, 72-hour pause auto-expiry -> `Void`, and capped net-cost-basis `redeem_void` refunds with PDA rent reclamation.
3. **Pyth `PriceUpdateV2` Oracle & Per-Market `PriceRing` PDAs:**
   - Reads sponsored Pyth BTC/USD `PriceUpdateV2` accounts directly (`owner == rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, confidence-to-price ratio bounds, freshness checks) without external oracle SDK bloat.
   - Each market allocates an isolated 64-checkpoint `PriceRing` PDA (`["price_ring", market]`) so high-frequency markets never evict bracketing checkpoints needed by the 12-hour permissionless fallback resolver.
4. **Agent Read Layer (`app/`), Persistent Activity & Devnet Faucet (`workers/` + `/faucet`):**
   - Stateless ElysiaJS API serving fresh-RPC quotes, SQLite-persisted on-chain activity history (`TradeExecuted` & `PositionRedeemed`), realized vs. unrealized mark-to-spot PnL, `GET /api/v1/markets`, historical probability & Pyth price feeds, SSE live streams, `GET /openapi.json`, Scalar `/docs`, `GET /llms.txt`, `POST /mcp`, and unsigned base64 Anchor transaction builders (`/build-tx`, `/build-redeem-tx`, `/build-redeem-batch-tx`, `/build-approve-tx`).
   - Role-separated operational workers running `keeper` (Pyth market launches + `PriceRing` checkpoints), `resolver` (`propose_outcome` + `finalize_and_sweep`), firewalled AI `curator`, `guardian` (`pause`), a strictly key-less `watcher` continuously auditing Vault solvency (`vault.amount >= vault_balance + bond_balance + total_market_collateral`), and an isolated Devnet-only demo `faucet` (`https://agenticmarket.fun/faucet`, `25.00 USDC + 0.02 SOL` per claim with strict per-wallet/visitor/daily rate limits so judges can fund any test wallet without holding real SOL or private operator credentials).

---

## Pre-Existing Work vs. New Hackathon Work

Transparency note for judges:

- **Pre-Existing Before Hackathon:** The Agentic Market product concept, mathematical AMM & settlement rules, and an earlier EVM/BSC Testnet prototype (`.sol` contracts, `viem` backend, Chainlink price feeds, and ERC-721 Agent ID gate) already existed on `main`.
- **New Hackathon Work (Built for Solana):**
  1. **Complete Solana Anchor `1.2.2` Program (`program/`):** Re-implemented from scratch in Rust/Anchor (`agentic_market`, `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`), audited with `program_autofixer` and verified with a 20-test suite (`4` Rust unit tests + `16` LiteSVM in-process integration tests).
  2. **Per-Market `PriceRing` & Zero-Dependency Pyth `PriceUpdateV2` Integration:** Replaced Chainlink 2-call historical round bracketing with sponsored Pyth `PriceUpdateV2` verification and per-market circular checkpoint PDAs.
  3. **Agent Gate Removal & Permissionless Wallet Access:** Removed every registry/adapter gate across on-chain instructions, API responses, agent prompts, and UI flows.
  4. **Full Off-Chain Stack Migration (`app/`, `workers/`, `agenticmarket/`, `scripts/`, CI/CD):** Replaced `viem` with `@anchor-lang/core` + `@solana/web3.js` + `@solana/spl-token`, built Anchor `BorshCoder` unsigned transaction builders, updated the storefront & `/agent-setup/*.md` for Solana + Solscan Devnet, removed `contract/`, deployed to Solana Devnet, completed a full funded on-chain lifecycle smoke test, and migrated production domains (`agenticmarket.fun`, `api.agenticmarket.fun`, `docs.agenticmarket.fun`) to Solana Devnet.

---

## On-Chain Devnet Verification Highlights

- **Program Deploy (`slot 530791809`):** `58Dc2SaMzCHApwwrxDYGt1kffriN5UWL1VL6YNUCMajE6EuysMmqq6PMHLmQvpjpiwWVN61x2rtqvBU5YcvkwcGx`
- **Initialize Config & Vault + 5,000 USDC Seed:** `35ETzBNzTxEioxv2uuwjpEZfmHhiMRKQrFASwV5bvtFVoeTJn9QidziKXBdmvJ5WfDmb46gw1bnXCAmQgemkgKR9` · `3hBNf1h9SbaLWZKvjfZWdUH6LfSbkWJLoAdbCtEdsMkDEfRvAL6h6Mt17jXjpt4RMMG6C996cxdupJYi2cjPJ45k`
- **End-to-End Smoke Market Lifecycle (`Final`, `DOWN`, `swept = true`):**
  - `create_market` (`3G2X8iAXEKTfBDPGM1i8Kd2rHwHT3eyFRw5nXGEuzvxZCQZg2mUUKsjkgCwv5vbb2x9pwYiW9hyiSEPvJWKQZALA`) → `buy` `10 USDC` (`4fcgpDMqgWwz2JFsTbE8aHkx7irv86b8UcsuExDzwpJwbkfz8aCHNwDgZ4U2cqoVFwDVEYGodHYGPUm9Ld9Z8k7E`) → `sell` half (`2fZ5ExaejmTh9cusQninnj1G6opCBwmorV3nDMUonn45FnUeYXU5Y8GcAuBFFreTAKKn6CT1LXn1uiVkmQhwv3ZJ`) → `close_trading` (`4qSW6qxsbFL6zH5FtLchhSrnmTs2Jc1DZNQgN5f2Xgodr1wk2k7eiwz4Lxa8q9oMkSA7C7wosaEBXxrjAoFvxKDY`)
  - Pyth `PriceRing` checkpoints #1/#2/#3 (`1PwzAmyz...`, `4RgPxoCb...`, `2hn978Qy...`) → `propose_outcome` (`3yLNuYFj...`) → `dispute` (`28J7b9zP...`) → `arbitrate` (`tsD1EhfQ...`) → `finalize_and_sweep` (`2mDAMQphGkUB38h9AFNfQXDanDaq97UmeDh8zWRzGmn3FZJeHgRQnJip5ZsyZMWKHA2nHiGvEpiyqnu1LJm97rwt`) → `redeem` (`5FXBTc55SN9b1rAtgm1Fw5yAGuQmpRdsVKxTKg81MKqdcG3ABrfBEYgeL5f2DsmeTJcQL1EpXQNg3vUjPY1Q5gfe`, `Position` PDA closed & rent reclaimed)
- **Live Solvency Watcher (`slot 530800851`):** `configInitialized: true`, `solvencyOk: true`, `exactScalingOk: true`, `vaultTokenUnits: "5014989324"`, `vaultBalanceUnits: "4804989324"`, `openMarketCount: 2`, `alertCount: 0`. _(Complete signature ledger in [`DEPLOY-DEVNET.md`](./DEPLOY-DEVNET.md).)_
