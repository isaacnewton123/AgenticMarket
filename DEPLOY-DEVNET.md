# Solana Devnet Deployment & Verification Ledger

> **Cluster:** Solana Devnet (`devnet`, `https://api.devnet.solana.com`)  
> **Deployer / Authority Wallet:** `3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY` ([Solscan Devnet](https://solscan.io/account/3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY?cluster=devnet)) — post-smoke balance: `4.969502398 SOL`  
> **Status:** **COMPLETE & VERIFIED** — Program deployed (slot `530791809`), `Config` + `Vault` initialized & seeded (`5,000` USDC), full 12-tx smoke market lifecycle settled (`Final`, `swept = true`, `Position` PDA closed), two ongoing demo markets active, and `INV-1` Solvency Watcher verified at slot `530800851` (`solvencyOk: true`, `alertCount: 0`).

---

## 1. Deployed Program & Canonical Accounts

| Component | Address / Value | Notes / Solscan Devnet |
| --- | --- | --- |
| **Program (`agentic_market`)** | `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP` | [`solscan.io/account/6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP?cluster=devnet`](https://solscan.io/account/6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP?cluster=devnet) (`538,872` bytes, Anchor `1.2.2`, Agave) |
| **ProgramData Account** | `7swQTMFM4TmQQ4o7J76LTzHSFtRmeVEAd55kD23TM1v2` | Deployed at slot `530791809` (Devnet upgrade authority: `3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY`; mainnet release will use `--final`) |
| **Deploy Tx Signature** | `58Dc2SaMzCHApwwrxDYGt1kffriN5UWL1VL6YNUCMajE6EuysMmqq6PMHLmQvpjpiwWVN61x2rtqvBU5YcvkwcGx` | [`solscan.io/tx/58Dc2SaMzCHApwwrxDYGt1kffriN5UWL1VL6YNUCMajE6EuysMmqq6PMHLmQvpjpiwWVN61x2rtqvBU5YcvkwcGx?cluster=devnet`](https://solscan.io/tx/58Dc2SaMzCHApwwrxDYGt1kffriN5UWL1VL6YNUCMajE6EuysMmqq6PMHLmQvpjpiwWVN61x2rtqvBU5YcvkwcGx?cluster=devnet) |
| **Devnet SPL USDC Mint (`6` decimals)** | `29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU` | [`solscan.io/account/29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU?cluster=devnet`](https://solscan.io/account/29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU?cluster=devnet) _(Note: Created with `3whrds...` as mint authority for deterministic Devnet smoke liquidity because the wallet held 0 Circle Devnet faucet tokens)_ |
| **Deployer USDC ATA** | `3UQtg6bPyviQvDiie1cMtcaL6fJ4LwrJTSJEqihLafGi` | [`solscan.io/account/3UQtg6bPyviQvDiie1cMtcaL6fJ4LwrJTSJEqihLafGi?cluster=devnet`](https://solscan.io/account/3UQtg6bPyviQvDiie1cMtcaL6fJ4LwrJTSJEqihLafGi?cluster=devnet) (`10,000` Devnet USDC minted) |
| **`Config` PDA (`["config"]`)** | `2SfVDKzkGVEvtV4uoi73txDeTjJJLFSsfSZHxZNfKfaE` | [`solscan.io/account/2SfVDKzkGVEvtV4uoi73txDeTjJJLFSsfSZHxZNfKfaE?cluster=devnet`](https://solscan.io/account/2SfVDKzkGVEvtV4uoi73txDeTjJJLFSsfSZHxZNfKfaE?cluster=devnet) |
| **`Vault` Token Account PDA (`["vault"]`)** | `WrTqtiJTXDTgjKStNznqqtAUKztrZ1XESFjcK3JpbF4` | [`solscan.io/account/WrTqtiJTXDTgjKStNznqqtAUKztrZ1XESFjcK3JpbF4?cluster=devnet`](https://solscan.io/account/WrTqtiJTXDTgjKStNznqqtAUKztrZ1XESFjcK3JpbF4?cluster=devnet) |
| **Pyth BTC/USD `PriceUpdateV2` Feed** | `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` | [`solscan.io/account/4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo?cluster=devnet`](https://solscan.io/account/4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo?cluster=devnet) (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, Feed ID `0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43`, `expo = -8`) |

---

## 2. Protocol Initialization & Vault Funding

| Step | Action | Signature (Solscan Devnet) |
| --- | --- | --- |
| 1 | Create 6-decimal Devnet SPL USDC Mint (`29d6BumZ...`) & Mint `10,000` USDC | [`5kZW4TjJMsWsBRE2ZqkfAiL2VvzrfnUufdvK4Q53v1SK8CUvWfhQVrCxj4jBrNWGKepXy7JCk5v8bC7hxMCPETRi`](https://solscan.io/tx/5kZW4TjJMsWsBRE2ZqkfAiL2VvzrfnUufdvK4Q53v1SK8CUvWfhQVrCxj4jBrNWGKepXy7JCk5v8bC7hxMCPETRi?cluster=devnet) |
| 2 | `initialize` (`Config` + `Vault` PDAs, `feed_max_staleness=120s`, `max_conf_bps=100`, `price_heartbeat_secs=120`) | [`35ETzBNzTxEioxv2uuwjpEZfmHhiMRKQrFASwV5bvtFVoeTJn9QidziKXBdmvJ5WfDmb46gw1bnXCAmQgemkgKR9`](https://solscan.io/tx/35ETzBNzTxEioxv2uuwjpEZfmHhiMRKQrFASwV5bvtFVoeTJn9QidziKXBdmvJ5WfDmb46gw1bnXCAmQgemkgKR9?cluster=devnet) |
| 3 | `fund_vault` (`5,000` USDC into `WrTqtiJTXDTgjKStNznqqtAUKztrZ1XESFjcK3JpbF4`) | [`3hBNf1h9SbaLWZKvjfZWdUH6LfSbkWJLoAdbCtEdsMkDEfRvAL6h6Mt17jXjpt4RMMG6C996cxdupJYi2cjPJ45k`](https://solscan.io/tx/3hBNf1h9SbaLWZKvjfZWdUH6LfSbkWJLoAdbCtEdsMkDEfRvAL6h6Mt17jXjpt4RMMG6C996cxdupJYi2cjPJ45k?cluster=devnet) |

---

## 3. End-to-End BTC 1h Smoke Market Lifecycle

- **Market ID (`sha256`):** `0xdd6a5bed9b8f79a22cd79ac38967fe2181a305030053aba2b32609c53f7fcba4`
- **`Market` PDA:** `8gBfxvE7qtd9WpvULUpVqtt3dQJGtSbGVb3TBbTnxVYK` ([Solscan Devnet](https://solscan.io/account/8gBfxvE7qtd9WpvULUpVqtt3dQJGtSbGVb3TBbTnxVYK?cluster=devnet))
- **`PriceRing` PDA:** `RMedDfyKUuxzTtQ3fCQW9y1HpuGFYXo1VJcnfmPhewE` ([Solscan Devnet](https://solscan.io/account/RMedDfyKUuxzTtQ3fCQW9y1HpuGFYXo1VJcnfmPhewE?cluster=devnet))
- **`Position` PDA (`3whrds...`):** `EnhyujA9UuSjuwjwNTwsXz7FMXV9tCcnRd2jwbyHUtPC` ([Solscan Devnet](https://solscan.io/account/EnhyujA9UuSjuwjwNTwsXz7FMXV9tCcnRd2jwbyHUtPC?cluster=devnet))
- **Window:** `start_time = 1796724000` (`2026-12-08 10:00:00 UTC`), `cutoff_time = 1796727300` (`10:55:00 UTC`), `end_time = 1796727600` (`11:00:00 UTC`)
- **Start Price:** `4752898966759` (`$47,528.99`, `expo = -8`)
- **Trades:** Bought `18,908,189` UP shares (`10.000000` USDC), sold half (`9,454,094` UP shares) before cutoff.

| Step | Instruction | Tx Signature (Solscan Devnet) | Notes |
| --- | --- | --- | --- |
| 1 | `create_market` (`Price1h`) | [`3G2X8iAXEKTfBDPGM1i8Kd2rHwHT3eyFRw5nXGEuzvxZCQZg2mUUKsjkgCwv5vbb2x9pwYiW9hyiSEPvJWKQZALA`](https://solscan.io/tx/3G2X8iAXEKTfBDPGM1i8Kd2rHwHT3eyFRw5nXGEuzvxZCQZg2mUUKsjkgCwv5vbb2x9pwYiW9hyiSEPvJWKQZALA?cluster=devnet) | `PriceRing` initialized (`seed = 100 USDC`) |
| 2 | `buy` (`10 USDC` UP -> `18,908,189` shares) | [`4fcgpDMqgWwz2JFsTbE8aHkx7irv86b8UcsuExDzwpJwbkfz8aCHNwDgZ4U2cqoVFwDVEYGodHYGPUm9Ld9Z8k7E`](https://solscan.io/tx/4fcgpDMqgWwz2JFsTbE8aHkx7irv86b8UcsuExDzwpJwbkfz8aCHNwDgZ4U2cqoVFwDVEYGodHYGPUm9Ld9Z8k7E?cluster=devnet) | Permissionless (no Agent Gate) |
| 3 | `sell` (`9,454,094` UP shares) | [`2fZ5ExaejmTh9cusQninnj1G6opCBwmorV3nDMUonn45FnUeYXU5Y8GcAuBFFreTAKKn6CT1LXn1uiVkmQhwv3ZJ`](https://solscan.io/tx/2fZ5ExaejmTh9cusQninnj1G6opCBwmorV3nDMUonn45FnUeYXU5Y8GcAuBFFreTAKKn6CT1LXn1uiVkmQhwv3ZJ?cluster=devnet) | Exact `k_after >= k_before` invariant held |
| 4 | `post_price_checkpoint` #1 (`Active`) | [`1PwzAmyzcf8PEAZacfXAXNsBrqTTW7BKoehfTKiNi2GFbzaAxn6nHk8iRmgC5ExPxkTdRqB5n3KYS7PBfNKvd9U`](https://solscan.io/tx/1PwzAmyzcf8PEAZacfXAXNsBrqTTW7BKoehfTKiNi2GFbzaAxn6nHk8iRmgC5ExPxkTdRqB5n3KYS7PBfNKvd9U?cluster=devnet) | Recorded `PriceUpdateV2` checkpoint in `PriceRing` |
| 5 | `close_trading` (past `cutoff_time`) | [`4qSW6qxsbFL6zH5FtLchhSrnmTs2Jc1DZNQgN5f2Xgodr1wk2k7eiwz4Lxa8q9oMkSA7C7wosaEBXxrjAoFvxKDY`](https://solscan.io/tx/4qSW6qxsbFL6zH5FtLchhSrnmTs2Jc1DZNQgN5f2Xgodr1wk2k7eiwz4Lxa8q9oMkSA7C7wosaEBXxrjAoFvxKDY?cluster=devnet) | Transitioned `Market` to `Closed` (`10:55 UTC`) |
| 6 | `post_price_checkpoint` #2 (`Closed`, pre-`end_time`) | [`4RgPxoCb1uUZTt1Kwx9CMDAZ5CB3rEap7U4CxY5jxYQXoGuPpX9yJQT4ndnxUEPRGxRdF8CedXzbbwPTRcGD8w7Z`](https://solscan.io/tx/4RgPxoCb1uUZTt1Kwx9CMDAZ5CB3rEap7U4CxY5jxYQXoGuPpX9yJQT4ndnxUEPRGxRdF8CedXzbbwPTRcGD8w7Z?cluster=devnet) | `prev` bracketing point (`ts = 1796727317`, `price = 4745847769543` = `$47,458.48`) |
| 7 | `post_price_checkpoint` #3 (post-`end_time`) | [`2hn978QyzS4LvubhtNW7gZFv8Z18KSz5d5TWvVM48AXAokdUFo8un1MJHqFYWhgEBaCoNG21W4skJ6SBggHC5DbH`](https://solscan.io/tx/2hn978QyzS4LvubhtNW7gZFv8Z18KSz5d5TWvVM48AXAokdUFo8un1MJHqFYWhgEBaCoNG21W4skJ6SBggHC5DbH?cluster=devnet) | `next` bracketing point (`ts = 1796727634`, `price = 4763352238095` = `$47,633.52`) |
| 8 | `propose_outcome` (`DOWN = 1`) | [`3yLNuYFjomGtomdRxZom1yLbcPb64FkuvhYBBRGdya17eMPXseDepzicBU6d7xsUX9m1fUipiRsT2tqcjXAddirq`](https://solscan.io/tx/3yLNuYFjomGtomdRxZom1yLbcPb64FkuvhYBBRGdya17eMPXseDepzicBU6d7xsUX9m1fUipiRsT2tqcjXAddirq?cluster=devnet) | Verified `$47,458.48 < $47,528.99` -> `DOWN` |
| 9 | `dispute` (`10` USDC equal bond) | [`28J7b9zP53PwrMN8ZhPWyNTavTDXTtaTvJXxwgpJfh8i8fnvKAm2to6e7HrFdyrAZpVHfZvGWxWuzpCzVqAw96mT`](https://solscan.io/tx/28J7b9zP53PwrMN8ZhPWyNTavTDXTtaTvJXxwgpJfh8i8fnvKAm2to6e7HrFdyrAZpVHfZvGWxWuzpCzVqAw96mT?cluster=devnet) | Exercised single-round challenge path within smoke run |
| 10 | `arbitrate` (uphold `DOWN = 1`, `refund_both_bonds = true`) | [`tsD1EhfQ6w45Lp8L7MMNzXZFFxiAwrpBFzwf1huDFkimfBXDv5S7EqJguVeAZovKM2NHrDekwPfn8v6U7uBKKek`](https://solscan.io/tx/tsD1EhfQ6w45Lp8L7MMNzXZFFxiAwrpBFzwf1huDFkimfBXDv5S7EqJguVeAZovKM2NHrDekwPfn8v6U7uBKKek?cluster=devnet) | Verified oracle ruling & unlocked immediate finalization |
| 11 | `finalize_and_sweep` (`Final`, `swept = true`) | [`2mDAMQphGkUB38h9AFNfQXDanDaq97UmeDh8zWRzGmn3FZJeHgRQnJip5ZsyZMWKHA2nHiGvEpiyqnu1LJm97rwt`](https://solscan.io/tx/2mDAMQphGkUB38h9AFNfQXDanDaq97UmeDh8zWRzGmn3FZJeHgRQnJip5ZsyZMWKHA2nHiGvEpiyqnu1LJm97rwt?cluster=devnet) | Released bonds & swept `4.989324` net USDC to Vault |
| 12 | `redeem` (`Position` PDA closed) | [`5FXBTc55SN9b1rAtgm1Fw5yAGuQmpRdsVKxTKg81MKqdcG3ABrfBEYgeL5f2DsmeTJcQL1EpXQNg3vUjPY1Q5gfe`](https://solscan.io/tx/5FXBTc55SN9b1rAtgm1Fw5yAGuQmpRdsVKxTKg81MKqdcG3ABrfBEYgeL5f2DsmeTJcQL1EpXQNg3vUjPY1Q5gfe?cluster=devnet) | Market resolved `DOWN` (`0` payout on UP position; PDA rent refunded) |

**Final On-Chain Snapshot:** `marketState = "Final"`, `resolvedOutcome = 1 (DOWN)`, `swept = true`, `positionClosed = true`, `vaultBalanceUnits = "4804989324"` (`4,804.989324` USDC available Vault + `210.000000` USDC in 2 open demo markets = `5,014.989324` USDC Vault SPL balance), `bondBalanceUnits = "0"`.

_(Note: Because `propose_outcome` enforces a `86,400s` default dispute window, the smoke run exercised `dispute` from a temporary ephemeral wallet funded and cleanly swept back plus `arbitrate(ruling_outcome=1, refund_both_bonds=true)` so the full `Final -> sweep -> redeem` settlement completed live on-chain before deadline.)_

---

## 4. Ongoing Live Demo Markets (Active on Storefront)

| Market | Market ID | `Market` PDA | Create Tx (Solscan Devnet) | Initial Buy Tx (Solscan Devnet) |
| --- | --- | --- | --- | --- |
| **BTC 4h Price** | `0xe6b28859f4b229780b15afedcb232afc88623994c835254acaa3cec8e7370a8c` | `GobDoXiqZQqzvpCnVp9t2U3jtkBWuTdpmiUeH97f17NU` | [`5SheEwko...`](https://solscan.io/tx/5SheEwko86fp9LMs8fp7NrbcPh84ViePnVf93B6mKrLtKbad9szZgwRSkeMcEUYegHEcSF9p5VkJFkpLZySJVRjM?cluster=devnet) | [`23ingL9d...`](https://solscan.io/tx/23ingL9dFGhH4zYUxA3PDtaisYkAGCRPReaJPe7WbCFXELuERDJUNosW7UMJygVjHtHZ7KW8KLsrwXci95tv1UY8?cluster=devnet) |
| **TrendBinary 24h Event** | `0xe3ee18146f7cb6a8bac783bad23b38379b6ae387c8322be9758ffe56635bf2bb` | `D9ivotfurZXsL2mN4RFY4QW41DRQsoMeorXi4Yn4sJmx` | [`2fopbKad...`](https://solscan.io/tx/2fopbKadYNMDWwNhQqPNgrPCuxrfBciQrg9fqMydWeXdhdMyX7QCvaMozEVWQAySXLLWzSJwac9KdphXeW2gJfnB?cluster=devnet) | [`3Cj9QEmr...`](https://solscan.io/tx/3Cj9QEmrqr1Amop5DK2ZrrJnSBjNojZVCvBaipRZ33vvvbup33ThdBPvZB8Mzz3Ge3Far8rcXXQVy3qQaqdYCmPt?cluster=devnet) |

---

## 5. Live `INV-1` Solvency Watcher Output

Executed directly against Solana Devnet (`slot 530800851`):

```bash
CHAIN_ID=devnet RPC_URL=https://api.devnet.solana.com USDC_MINT=29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU bun run src/index.ts --mode=watcher --once
```

```json
{"type":"WORKER_BOOT","mode":"watcher","chainId":"devnet","rpcUrl":"https://api.devnet.solana.com","programId":"6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP","usdcMint":"29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU","pythBtcUsdFeed":"4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo","once":true,"dryRun":false}
{"type":"SOLVENCY_CHECK","slot":530800851,"configInitialized":true,"solvencyOk":true,"exactScalingOk":true,"vaultTokenUnits":"5014989324","vaultBalanceUnits":"4804989324","openMarketCount":2,"leakyBucketUtilizationPct":9.42,"alertCount":0}
```

---

## 6. Devnet Demo Faucet for Judges & Autonomous Agents

- **Public Storefront Faucet:** [https://agenticmarket.fun/faucet](https://agenticmarket.fun/faucet) (`GET /api/v1/faucet/status`, `POST /api/v1/faucet/claim`)
- **Fixed Drip Per Claim:** `25.00 USDC` (`25000000` 6-decimal units on mint `29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU`, creating the recipient's SPL ATA automatically if missing) + `0.02 SOL` (`20000000` lamports for Devnet transaction fees).
- **Security Isolation & Rate Limits:**
  - Strictly Devnet-only (`chainId === "devnet"` and verified Solana Devnet genesis hash `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG`).
  - Runs as an isolated internal worker (`workers/ --mode=faucet`, [`deploy/env.faucet.example`](./deploy/env.faucet.example), [`deploy/docker-compose.faucet.yml`](./deploy/docker-compose.faucet.yml)) holding **only** a dedicated low-balance `FAUCET_KEYPAIR_JSON` — never operator Authority, Keeper, Resolver, Arbiter, or Vault funds.
  - Enforces atomic SQLite per-address cooldown (`24h`), per-visitor cooldown (`24h`), and a global daily cap (`40` claims/day default), with graceful empty/unavailable UI handling.
