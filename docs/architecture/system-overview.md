# Agentic Market — System Overview (Solana Devnet)

> **Product:** **Agentic Market** (`https://agenticmarket.fun`)  
> **Network:** Solana Devnet (`devnet`, Program ID `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`)  
> **Collateral & Oracle:** Mock Devnet 6-decimal SPL USDC (`29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU`) · Pyth BTC/USD (`4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`)  
> **Role-Key Notice:** On Devnet during judging (through Dec 15, 2026), all on-chain program role pubkeys (`authority`, `keeper`, `resolver`, `arbiter`, `guardian`) share one operator key (`3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY`). Individual key separation (`P6`) and mainnet immutable lock (`--final`) are deferred past judging.

---

## 1. System Actors & Trust Boundaries

| Actor / Process | Status | Role & Execution Environment |
| --- | --- | --- |
| **Autonomous AI Agents & Users** | **Live** | Discover markets, fetch fresh-RPC quotes, and sign unsigned Anchor txs locally with any Solana wallet (`buy`, `sell`, `dispute`, `redeem`, `redeem_void` — zero allowlist/approval gates). |
| **Storefront (`agenticmarket/`) & Read API (`app/`)** | **Live** | Public zero-login discovery, SQLite event indexer, fresh-RPC `/quote`, `/build-*`, 11-tool `POST /mcp`, `/llms.txt` — **zero private keys, zero server signing, no public `create_market`**. |
| **Keeper (`workers/ --mode=keeper`)** | **Live** | Early-open BTC 1h/4h launches (`+20m` / `+60m` early, `20m` / `60m` anti-sniper cutoffs), slot-level idempotency, Pyth `PriceRing` checkpoints (`~120s`), and `close_trading`. |
| **Resolver (`workers/ --mode=resolver`)** | **Live (P2)** | Deterministic Pyth `PriceRing` proposals for BTC markets + concurrent allowlisted multi-source LLM evidence proposals (`>= 2` domains, SHA-256 `evidenceHash`) or `sourceTimeout` `VOID` for `TrendBinary` markets. |
| **Arbiter (`workers/ --mode=arbiter` + `scripts/arbitrate.ts`)** | **Live (P1)** | Automatic deterministic `PriceRing` arbitration on disputed price markets; operator CLI arbitration for disputed event markets. |
| **Curator (`workers/ --mode=curator` + `scripts/curator-queue.ts`)** | **Live (P3)** | Key-less crypto + macro draft generator with persistent approval queue, source pre-flight fetch checks, and deduplication. Operator CLI holds the key and signs approved `create_market` launches. |
| **Solvency Watcher (`workers/ --mode=watcher`)** | **Live** | Read-only key-less worker auditing `INV-1` vault solvency and leaky-bucket bounds. |
| **Devnet Demo Faucet (`workers/ --mode=faucet`)** | **Live** | Isolated Devnet-only keypair dripping `25.00 mock USDC + 0.02 SOL` per cooldown window (`https://agenticmarket.fun/faucet`). |
| **Guardian Auto-Pause (`--mode=guardian`), Deploy Consolidation & Role Separation** | **Roadmap (`P4–P6`)** | `P4` adds automated private-RPC `pause()` on solvency deficits/drift + operational alerts; `P5` consolidates Docker Compose services; `P6` separates Devnet role keys post-judging. |

---

## 2. Deterministic Code vs. AI Division

- **100% Deterministic (Zero LLM):** Complete-Set FPMM math, `ceil` opening/dynamic/sniper toxicity fees, Vault Leaky Bucket circuit breaker, BTC 1h/4h scheduling & slot idempotency, Pyth `PriceRing` bracketing & P1 price arbitration, `redeem_void` cost-basis proration, and `INV-1` solvency assertions.
- **AI-Assisted & Operator-Gated (Never Holds Keys or Signs):**
  - **P2 Event Resolution (`--mode=resolver`):** Parallel per-source LLM JSON evaluation (`temperature = 0.0`, `<untrusted_source_data>` isolation) requiring `>= 2` agreeing allowlisted non-wiki domains.
  - **P3 Event Drafting (`--mode=curator`):** Crypto + macro candidate drafting (`temperature <= 0.2`), deterministic firewall + live source pre-flight validation + deduplication, strictly requiring explicit operator approval and signature via `scripts/curator-queue.ts` before `create_market`.

---

## 3. Market Lifecycle State Machine

```text
Active ──(now >= cutoff_time -> close_trading)──> Closed
  │                                                  │
  │ (pause(Some(market)))                            ├──(Price: Pyth PriceRing bracketing)──> Final
  ▼                                                  ├──(Trend: P2 evidence / VOID + 24h)───> Proposed ──> Final
Paused                                               │                                           │
  ├──(Rapid VOID proposal + 6h window)──> Void       │                              (1-round dispute)
  └──(72h PAUSE_EXPIRY permissionless)──> Void       │                                           ▼
                                                     │                                       Disputed
                                                     │                                        ├──(P1 Pyth Arbiter / CLI)──> Final / Void
                                                     │                                        └──(7d timeout)───────────────> Void
                                                     └──(12h fallback + void/propose)──> Final / Void
```

---

## 4. Two Distinct Pause Switches

1. **Per-Market `Paused` (`pause(Some(market))`):** One-way transition (`MarketState::Paused`), max `72h` (`PAUSE_EXPIRY`), `unpause(Some(market))` always rejected (`ErrorCode::PauseIsOneWay`). Exits via rapid `VOID` (`6h` window) or permissionless `finalize_and_sweep` -> `Void` after `72h`.
2. **Global `Config` Pause (`pause(None)` / `unpause(None)`):** Protocol-level switch blocking `create_market` and `buy` only, auto-expiring at `72h`, clearable early by `Config.authority`. Neither pause ever blocks `sell`, `redeem`, or `redeem_void`.
