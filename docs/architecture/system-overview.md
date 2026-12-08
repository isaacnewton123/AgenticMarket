# Agentic Market — System Overview (Solana V5.0)

> **Product:** **Agentic Market** (`https://agenticmarket.fun`)  
> **Network:** Solana (`devnet`, Program ID `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`)  
> **Collateral & Oracle:** Native 6-decimal SPL USDC (`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`) · Pyth BTC/USD (`4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`)

---

## 1. System Actors & Trust Boundaries

| Actor | Role | Execution Environment |
| --- | --- | --- |
| **Autonomous AI Agents & Traders** | Inspect markets, compute fresh-RPC quotes, authorize unsigned transactions locally | User-controlled Solana wallets (`buy`, `sell`, `redeem`, `redeem_void` — zero Agent Gate) |
| **Storefront (`agenticmarket/`) & Read API (`app/`)** | Strictly read-only market discovery, charts, quotes & unsigned Anchor tx serialization | Stateless public HTTP/SSE services (zero keys, zero auth) |
| **Price Engine & Keeper (`Config.keeper`)** | Launches UTC BTC 1h/4h markets (`create_market`), posts per-market Pyth `PriceRing` checkpoints (`~120s`), and calls `close_trading` | Isolated worker (`workers/ --mode=keeper`) |
| **AI Curator & Resolver (`Config.resolver`)** | Curates trend drafts via firewall, posts Pyth bracketing/trend proposals (`propose_outcome`), and triggers `finalize_and_sweep` | Isolated worker (`workers/ --mode=curator` / `--mode=resolver`) |
| **Guardian (`Config.authority`)** | Submits emergency `pause` over private/low-latency RPC (`PRIVATE_RPC_URL`) | Isolated worker (`workers/ --mode=guardian`) |
| **Solvency Watcher** | Continuously verifies `INV-1` global solvency and Vault/Leaky-Bucket health | Read-only worker (`workers/ --mode=watcher`, zero keys) |
| **Authority & Arbiter (`Config.arbiter`)** | Vault funding, leaky bucket tuning, single-round `arbitrate` (`50/50` slash or mutual refund) | Phase 0 Operator → Phase 1 Multisig + Timelock (`OD-11`) |

---

## 2. Deterministic Code vs. AI Division

- **100% Deterministic (Zero LLM):** Complete-Set FPMM math, `ceil` opening/dynamic fees, Vault Leaky Bucket circuit breaker, BTC 1h/4h scheduling, Pyth `PriceRing` bracketing, `redeem_void` cost-basis proration, and `INV-1` solvency assertions.
- **AI-Assisted (Firewalled):** Trend ideation & resolution evidence summarization strictly gated by TypeBox validation, allowlisted domains, MECE slot rules, seed bounds (`OD-6`), `sha256` `rulesHash`, and HTML/prompt-injection stripping.

---

## 3. Market Lifecycle State Machine

```text
Active ──(now >= cutoff_time -> close_trading)──> Closed
  │                                                  │
  │ (pause(Some(market)))                            ├──(Price: Pyth PriceRing bracketing)──> Final
  ▼                                                  ├──(Trend: bonded propose + 24h)───────> Proposed ──> Final
Paused                                               │                                           │
  ├──(Rapid VOID proposal + 6h window)──> Void       │                              (1-round dispute)
  └──(72h PAUSE_EXPIRY permissionless)──> Void       │                                           ▼
                                                     │                                       Disputed
                                                     │                                        ├──(Arbiter)──> Final / Void
                                                     │                                        └──(7d timeout)──> Void
                                                     └──(12h fallback + propose/void)──> Final / Void
```

---

## 4. Two Distinct Pause Switches

1. **Per-Market `Paused` (`pause(Some(market))`):** One-way transition (`MarketState::Paused`), max `72h` (`PAUSE_EXPIRY`), `unpause(Some(market))` always rejected (`ErrorCode::PauseIsOneWay`). Exits via rapid `VOID` (`6h` window) or permissionless `finalize_and_sweep` -> `Void` after `72h`.
2. **Global `Config` Pause (`pause(None)` / `unpause(None)`):** Protocol-level switch blocking `create_market` and `buy` only, auto-expiring at `72h`, clearable early by `Config.authority`. Neither pause ever blocks `sell`, `redeem`, or `redeem_void`.
