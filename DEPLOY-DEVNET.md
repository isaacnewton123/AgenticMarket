# Solana Devnet Deployment & Verification Ledger

> **Cluster:** Solana Devnet (`devnet`, `https://api.devnet.solana.com`)  
> **Single Devnet Operator Key (All Phase-0 Roles):** `3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY` ([Solscan Devnet](https://solscan.io/account/3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY?cluster=devnet))  
> **Status:** **LIVE & VERIFIED ON DEVNET (Dec 10, 2026)** — Program upgraded (Dec 9–10 sniper guard + early-open slots), `Config` + `Vault` live (`5,000` mock USDC seed), full 12-tx BTC 1h smoke lifecycle settled, P1 deterministic Pyth arbitration (`0x243b...` -> `Final / DOWN`) verified live, P2 live multi-source LLM event resolution (`0x4e2583cc...` -> `YES` via `coingecko.com` + `theblock.co`) verified live, and P3 operator-gated crypto/macro curator pipeline ready.

> [!IMPORTANT]
> **P6 Role-Key Separation — Live On-Chain (Dec 10, 2026):** `agentic_market` was upgraded in-place on Devnet ([`3dPNAjVD...`](https://solscan.io/tx/3dPNAjVDfAKPQLiFXZwNHL9SAYRY37bDDH8Si18zikC6jbeEYWWhUtLwNTDfbBmHUjyhKNEeVYbbVQRcd9WFinnU?cluster=devnet)) and roles were rotated on-chain via `update_roles` ([`qJrPFNcZ...`](https://solscan.io/tx/qJrPFNcZnW2iriYm36odJYMYKPJ5ouewcAjyMSuGuSmVyYV9TtB1gFJJUDprDmBQuBiqippjp9uy7xyx6emNMBJ?cluster=devnet)):
> - `authority`: `3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY`
> - `keeper`: `9a1sHHLnrVAhp8q8fuhRWDMzfnsji478Gmhu8rTfwRLY`
> - `resolver`: `GGQ3xp8L2qCtKp6awwgsjZhADd5epc1vZw3aQQWt73W8`
> - `arbiter`: `BJ7cBMycruYcpB67TWPghoNo85kGTBzv6e4bnGpJyNmX`
> - `guardian`: `GX11Qit5ESV3C9Z2qEAS1qjaHnNhWn3fEpHGnZUCf8eJ`

---

## 1. Deployed Program & Canonical Accounts

| Component | Address / Value | Notes / Solscan Devnet |
| --- | --- | --- |
| **Program (`agentic_market`)** | `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP` | [`solscan.io/account/6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP?cluster=devnet`](https://solscan.io/account/6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP?cluster=devnet) (Anchor `1.2.2`, Agave; upgraded in-place on Devnet with anti-sniper oracle guard & early-open support) |
| **ProgramData Account** | `7swQTMFM4TmQQ4o7J76LTzHSFtRmeVEAd55kD23TM1v2` | Initial deploy slot `530791809` (`58Dc2SaM...`); upgrade authority `3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY` (`mainnet-beta` will use `--final`) |
| **Initial Deploy Tx Signature** | `58Dc2SaMzCHApwwrxDYGt1kffriN5UWL1VL6YNUCMajE6EuysMmqq6PMHLmQvpjpiwWVN61x2rtqvBU5YcvkwcGx` | [`solscan.io/tx/58Dc2SaMzCHApwwrxDYGt1kffriN5UWL1VL6YNUCMajE6EuysMmqq6PMHLmQvpjpiwWVN61x2rtqvBU5YcvkwcGx?cluster=devnet`](https://solscan.io/tx/58Dc2SaMzCHApwwrxDYGt1kffriN5UWL1VL6YNUCMajE6EuysMmqq6PMHLmQvpjpiwWVN61x2rtqvBU5YcvkwcGx?cluster=devnet) |
| **Mock Devnet SPL USDC Mint (`6` decimals)** | `29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU` | [`solscan.io/account/29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU?cluster=devnet`](https://solscan.io/account/29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU?cluster=devnet) _(Test token mint for Devnet liquidity & Faucet — no real monetary value)_ |
| **Deployer USDC ATA** | `3UQtg6bPyviQvDiie1cMtcaL6fJ4LwrJTSJEqihLafGi` | [`solscan.io/account/3UQtg6bPyviQvDiie1cMtcaL6fJ4LwrJTSJEqihLafGi?cluster=devnet`](https://solscan.io/account/3UQtg6bPyviQvDiie1cMtcaL6fJ4LwrJTSJEqihLafGi?cluster=devnet) |
| **`Config` PDA (`["config"]`)** | `2SfVDKzkGVEvtV4uoi73txDeTjJJLFSsfSZHxZNfKfaE` | [`solscan.io/account/2SfVDKzkGVEvtV4uoi73txDeTjJJLFSsfSZHxZNfKfaE?cluster=devnet`](https://solscan.io/account/2SfVDKzkGVEvtV4uoi73txDeTjJJLFSsfSZHxZNfKfaE?cluster=devnet) |
| **`Vault` Token Account PDA (`["vault"]`)** | `WrTqtiJTXDTgjKStNznqqtAUKztrZ1XESFjcK3JpbF4` | [`solscan.io/account/WrTqtiJTXDTgjKStNznqqtAUKztrZ1XESFjcK3JpbF4?cluster=devnet`](https://solscan.io/account/WrTqtiJTXDTgjKStNznqqtAUKztrZ1XESFjcK3JpbF4?cluster=devnet) |
| **Pyth BTC/USD `PriceUpdateV2` Feed** | `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` | [`solscan.io/account/4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo?cluster=devnet`](https://solscan.io/account/4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo?cluster=devnet) (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, Feed ID `0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43`, `expo = -8`) |

---

## 2. Protocol Initialization & Vault Funding (Dec 8, 2026)

| Step | Action | Signature (Solscan Devnet) |
| --- | --- | --- |
| 1 | Create 6-decimal Devnet mock SPL USDC Mint (`29d6BumZ...`) & Mint `10,000` test USDC | [`5kZW4TjJMsWsBRE2ZqkfAiL2VvzrfnUufdvK4Q53v1SK8CUvWfhQVrCxj4jBrNWGKepXy7JCk5v8bC7hxMCPETRi`](https://solscan.io/tx/5kZW4TjJMsWsBRE2ZqkfAiL2VvzrfnUufdvK4Q53v1SK8CUvWfhQVrCxj4jBrNWGKepXy7JCk5v8bC7hxMCPETRi?cluster=devnet) |
| 2 | `initialize` (`Config` + `Vault` PDAs) | [`35ETzBNzTxEioxv2uuwjpEZfmHhiMRKQrFASwV5bvtFVoeTJn9QidziKXBdmvJ5WfDmb46gw1bnXCAmQgemkgKR9`](https://solscan.io/tx/35ETzBNzTxEioxv2uuwjpEZfmHhiMRKQrFASwV5bvtFVoeTJn9QidziKXBdmvJ5WfDmb46gw1bnXCAmQgemkgKR9?cluster=devnet) |
| 3 | `fund_vault` (`5,000` mock USDC into `WrTqtiJTXDTgjKStNznqqtAUKztrZ1XESFjcK3JpbF4`) | [`3hBNf1h9SbaLWZKvjfZWdUH6LfSbkWJLoAdbCtEdsMkDEfRvAL6h6Mt17jXjpt4RMMG6C996cxdupJYi2cjPJ45k`](https://solscan.io/tx/3hBNf1h9SbaLWZKvjfZWdUH6LfSbkWJLoAdbCtEdsMkDEfRvAL6h6Mt17jXjpt4RMMG6C996cxdupJYi2cjPJ45k?cluster=devnet) |

---

## 3. End-to-End BTC 1h Smoke Market Lifecycle (Dec 8, 2026)

- **Market ID (`sha256`):** `0xdd6a5bed9b8f79a22cd79ac38967fe2181a305030053aba2b32609c53f7fcba4`
- **`Market` PDA:** `8gBfxvE7qtd9WpvULUpVqtt3dQJGtSbGVb3TBbTnxVYK` ([Solscan Devnet](https://solscan.io/account/8gBfxvE7qtd9WpvULUpVqtt3dQJGtSbGVb3TBbTnxVYK?cluster=devnet))
- **`PriceRing` PDA:** `RMedDfyKUuxzTtQ3fCQW9y1HpuGFYXo1VJcnfmPhewE` ([Solscan Devnet](https://solscan.io/account/RMedDfyKUuxzTtQ3fCQW9y1HpuGFYXo1VJcnfmPhewE?cluster=devnet))
- **`Position` PDA (`3whrds...`):** `EnhyujA9UuSjuwjwNTwsXz7FMXV9tCcnRd2jwbyHUtPC`

| Step | Instruction | Tx Signature (Solscan Devnet) | Notes |
| --- | --- | --- | --- |
| 1 | `create_market` (`Price1h`) | [`3G2X8iAXEKTfBDPGM1i8Kd2rHwHT3eyFRw5nXGEuzvxZCQZg2mUUKsjkgCwv5vbb2x9pwYiW9hyiSEPvJWKQZALA`](https://solscan.io/tx/3G2X8iAXEKTfBDPGM1i8Kd2rHwHT3eyFRw5nXGEuzvxZCQZg2mUUKsjkgCwv5vbb2x9pwYiW9hyiSEPvJWKQZALA?cluster=devnet) | `PriceRing` initialized (`seed = 100 USDC`) |
| 2 | `buy` (`10 USDC` UP -> `18,908,189` shares) | [`4fcgpDMqgWwz2JFsTbE8aHkx7irv86b8UcsuExDzwpJwbkfz8aCHNwDgZ4U2cqoVFwDVEYGodHYGPUm9Ld9Z8k7E`](https://solscan.io/tx/4fcgpDMqgWwz2JFsTbE8aHkx7irv86b8UcsuExDzwpJwbkfz8aCHNwDgZ4U2cqoVFwDVEYGodHYGPUm9Ld9Z8k7E?cluster=devnet) | Permissionless Solana wallet access |
| 3 | `sell` (`9,454,094` UP shares) | [`2fZ5ExaejmTh9cusQninnj1G6opCBwmorV3nDMUonn45FnUeYXU5Y8GcAuBFFreTAKKn6CT1LXn1uiVkmQhwv3ZJ`](https://solscan.io/tx/2fZ5ExaejmTh9cusQninnj1G6opCBwmorV3nDMUonn45FnUeYXU5Y8GcAuBFFreTAKKn6CT1LXn1uiVkmQhwv3ZJ?cluster=devnet) | Exact `k_after >= k_before` invariant held |
| 4 | `post_price_checkpoint` #1 (`Active`) | [`1PwzAmyzcf8PEAZacfXAXNsBrqTTW7BKoehfTKiNi2GFbzaAxn6nHk8iRmgC5ExPxkTdRqB5n3KYS7PBfNKvd9U`](https://solscan.io/tx/1PwzAmyzcf8PEAZacfXAXNsBrqTTW7BKoehfTKiNi2GFbzaAxn6nHk8iRmgC5ExPxkTdRqB5n3KYS7PBfNKvd9U?cluster=devnet) | Recorded `PriceUpdateV2` checkpoint in `PriceRing` |
| 5 | `close_trading` (past `cutoff_time`) | [`4qSW6qxsbFL6zH5FtLchhSrnmTs2Jc1DZNQgN5f2Xgodr1wk2k7eiwz4Lxa8q9oMkSA7C7wosaEBXxrjAoFvxKDY`](https://solscan.io/tx/4qSW6qxsbFL6zH5FtLchhSrnmTs2Jc1DZNQgN5f2Xgodr1wk2k7eiwz4Lxa8q9oMkSA7C7wosaEBXxrjAoFvxKDY?cluster=devnet) | Transitioned `Market` to `Closed` |
| 6 | `post_price_checkpoint` #2 (`Closed`, pre-`end_time`) | [`4RgPxoCb1uUZTt1Kwx9CMDAZ5CB3rEap7U4CxY5jxYQXoGuPpX9yJQT4ndnxUEPRGxRdF8CedXzbbwPTRcGD8w7Z`](https://solscan.io/tx/4RgPxoCb1uUZTt1Kwx9CMDAZ5CB3rEap7U4CxY5jxYQXoGuPpX9yJQT4ndnxUEPRGxRdF8CedXzbbwPTRcGD8w7Z?cluster=devnet) | `prev` bracketing point |
| 7 | `post_price_checkpoint` #3 (post-`end_time`) | [`2hn978QyzS4LvubhtNW7gZFv8Z18KSz5d5TWvVM48AXAokdUFo8un1MJHqFYWhgEBaCoNG21W4skJ6SBggHC5DbH`](https://solscan.io/tx/2hn978QyzS4LvubhtNW7gZFv8Z18KSz5d5TWvVM48AXAokdUFo8un1MJHqFYWhgEBaCoNG21W4skJ6SBggHC5DbH?cluster=devnet) | `next` bracketing point |
| 8 | `propose_outcome` (`DOWN = 1`) | [`3yLNuYFjomGtomdRxZom1yLbcPb64FkuvhYBBRGdya17eMPXseDepzicBU6d7xsUX9m1fUipiRsT2tqcjXAddirq`](https://solscan.io/tx/3yLNuYFjomGtomdRxZom1yLbcPb64FkuvhYBBRGdya17eMPXseDepzicBU6d7xsUX9m1fUipiRsT2tqcjXAddirq?cluster=devnet) | Verified `$47,458.48 < $47,528.99` -> `DOWN` |
| 9 | `dispute` (`10` USDC equal bond) | [`28J7b9zP53PwrMN8ZhPWyNTavTDXTtaTvJXxwgpJfh8i8fnvKAm2to6e7HrFdyrAZpVHfZvGWxWuzpCzVqAw96mT`](https://solscan.io/tx/28J7b9zP53PwrMN8ZhPWyNTavTDXTtaTvJXxwgpJfh8i8fnvKAm2to6e7HrFdyrAZpVHfZvGWxWuzpCzVqAw96mT?cluster=devnet) | Single-round dispute bond lock |
| 10 | `arbitrate` (`DOWN = 1`) | [`tsD1EhfQ6w45Lp8L7MMNzXZFFxiAwrpBFzwf1huDFkimfBXDv5S7EqJguVeAZovKM2NHrDekwPfn8v6U7uBKKek`](https://solscan.io/tx/tsD1EhfQ6w45Lp8L7MMNzXZFFxiAwrpBFzwf1huDFkimfBXDv5S7EqJguVeAZovKM2NHrDekwPfn8v6U7uBKKek?cluster=devnet) | Verified oracle ruling & unlocked finalization |
| 11 | `finalize_and_sweep` (`Final`, `swept = true`) | [`2mDAMQphGkUB38h9AFNfQXDanDaq97UmeDh8zWRzGmn3FZJeHgRQnJip5ZsyZMWKHA2nHiGvEpiyqnu1LJm97rwt`](https://solscan.io/tx/2mDAMQphGkUB38h9AFNfQXDanDaq97UmeDh8zWRzGmn3FZJeHgRQnJip5ZsyZMWKHA2nHiGvEpiyqnu1LJm97rwt?cluster=devnet) | Swept proceeds & closed dispute window |
| 12 | `redeem` (`Position` PDA closed) | [`5FXBTc55SN9b1rAtgm1Fw5yAGuQmpRdsVKxTKg81MKqdcG3ABrfBEYgeL5f2DsmeTJcQL1EpXQNg3vUjPY1Q5gfe`](https://solscan.io/tx/5FXBTc55SN9b1rAtgm1Fw5yAGuQmpRdsVKxTKg81MKqdcG3ABrfBEYgeL5f2DsmeTJcQL1EpXQNg3vUjPY1Q5gfe?cluster=devnet) | Claimed & reclaimed PDA SOL rent |

---

## 4. P1 & P2 Live Devnet Verification (Dec 10, 2026)

- **P1 Deterministic Pyth Arbitration (`--mode=arbiter`, PR #36):**
  - Disputed market `0x243b10b8d60d6fb352dd58d4510b0fdb73ea03abba5e674570c854ea19608f30` verified live in production: `workers/src/services/arbiter.ts` read the recorded `PriceRing` checkpoints (`endPrice < startPrice`), deterministically ruled `DOWN`, forfeited the disputer bond per protocol rules, and finalized the market (`state = Final`, `resolvedOutcome = DOWN`).
- **P2 Live Multi-Source LLM Event Resolution (`--mode=resolver`, PR #37):**
  - Event market `0x4e2583ccacd2f55466f70054a7259ea5309c0218dc60a33acd95fcaf02094438` resolved live via `RESOLVER_EVENT_PROPOSED` (`outcome = YES`, `source = llm_evidence`):
  - **Verified Quorum Domains:** `coingecko.com`, `theblock.co`
  - **On-Chain `evidenceHash`:** `a5ae5594a590c80c11d9799a62348daf4ed5fe171009837798a109bdf4c99f55`
  - **Devnet Tx Signature:** [`2bo5AxtGMB3MAYp7io9uZzBBekKv6Y3bUKysanaCZyVe75c2H92wFpvbEaR8hTixo1XWqd4duFe3L1g2UuWWD32u`](https://solscan.io/tx/2bo5AxtGMB3MAYp7io9uZzBBekKv6Y3bUKysanaCZyVe75c2H92wFpvbEaR8hTixo1XWqd4duFe3L1g2UuWWD32u?cluster=devnet)
  - Unresolvable expired event markets (e.g., Cloudflare-challenged sources) verified falling back cleanly to `VOID` past `sourceTimeout`.
- **Anti-Sniper & Early-Open Upgrade:**
  - `agentic_market` upgraded in-place on Devnet to allow `Price1h` early open (`20m` early) and `Price4h` early open (`60m` early) while retaining `20m` / `60m` pre-expiry cutoffs and on-chain Pyth toxicity surcharges (`evaluate_oracle_sniper_guard`).

---

## 5. Devnet Demo Faucet for Judges & Autonomous Agents

- **Public Storefront Faucet:** [https://agenticmarket.fun/faucet](https://agenticmarket.fun/faucet) (`GET /api/v1/faucet/status`, `POST /api/v1/faucet/claim`)
- **Fixed Drip Per Claim:** `25.00 mock USDC` (`25000000` 6-decimal units on mint `29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU`, creating the recipient's SPL ATA automatically if missing) + `0.02 SOL` (`20000000` lamports for Devnet transaction fees).
- **Security Isolation & Rate Limits:**
  - Strictly Devnet-only (`chainId === "devnet"` and verified Solana Devnet genesis hash `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG`).
  - Runs as an isolated worker (`workers/ --mode=faucet`) holding **only** a dedicated low-balance `FAUCET_KEYPAIR_JSON` — separated from the shared `3whrds...` operator wallet.
  - Enforces atomic SQLite per-address cooldown (`24h`), per-visitor cooldown (`24h`), global daily cap (`40` claims/day default), and deterministic pre-signed claim transaction reconciliation (`confirmationPending` recovery against double-payout).
