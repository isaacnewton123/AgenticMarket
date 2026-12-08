# Economics & AMM Specification (Solana V5.0)

> **Implementation Parity:** Implemented identically in `program/programs/agentic_market/src/math.rs` (Rust checked `u128` intermediates) and `app/src/lib/math.ts` (TypeScript `BigInt`). All rounding favors the pool/vault.

---

## 1. Complete-Set Invariant & Binary FPMM

For reserves $r_0, r_1$, Vault shares $v_0, v_1$, trader shares $u_0, u_1$, and collateral $C$:

$$
r_i + v_i + u_i = C \quad (i \in \{0, 1\})
$$

Marginal probability (`PRICE_SCALE = 1_000_000_000`):

$$
P_0 = \frac{r_1}{r_0 + r_1}, \qquad P_1 = 10^9 - P_0
$$

- **Buy (`calc_buy`):** $\text{fee} = \lceil a \cdot \text{feeBps} / 10{,}000 \rceil$, $x = a - \text{fee}$, $r_i' = \lceil r_i r_{\bar{i}} / (r_{\bar{i}} + x) \rceil$, $\text{shares}_{\text{out}} = r_i + x - r_i'$.
- **Sell (`calc_sell`):** $c = \lfloor (B - \lceil \sqrt{B^2 - 4 s r_{\bar{i}}} \rceil) / 2 \rfloor$ where $B = r_0 + r_1 + s$; net USDC payout $= c - \lceil c \cdot \text{feeBps} / 10{,}000 \rceil$.

---

## 2. Dynamic Fees, Unbalanced Seeds & Caps

- **Fee Curve:** $\max(\text{dynamicFeeBps}(t),\ \text{openingFeeBps}(t))$:
  - Dynamic ramp: `100 bps` -> `300 bps` over last `15m` (`Price1h`) or `30m` (`Price4h` / `TrendBinary`).
  - Opening decay: `250 bps` -> `100 bps` over first `120s` on BTC price markets.
- **Seed & Caps (`OD-5`, `OD-6`):** `MIN_SEED = 30 USDC`, `R_MIN >= 5 USDC`, `MIN_TRADE_AMOUNT = 1 USDC` (`u64::MAX` full exit exempt), `max_position = min(1.5 * seed, 500 USDC)`, lean seed `[15%, 85%]` (`< 100 USDC`), deep seed `[10%, 90%]` (`>= 100 USDC`).

---

## 3. Bonds, Proposer Reward & Cost-Basis `Void` Conservation (`INV-1`)

- **Bond Formula:** $\text{clamp}(\max(10\text{ USDC},\ 1\% \times \text{volume}),\ 10\text{ USDC},\ 250\text{ USDC})$.
- **Fallback Proposer Reward:** $\min(\text{fees\_collected},\ \max(5\% \times \text{fees\_collected},\ 2\text{ USDC}))$, bounded strictly within `fees_collected` so user collateral is never reduced.
- **Cost-Basis Void Refund (`redeem_void`):** Computes $\text{void\_pool} = \min(\text{total\_net\_cost\_basis},\ \text{collateral} + \text{net\_fees})$ and pays $\lfloor \text{pos.net\_cost\_basis} \cdot \text{void\_pool} / \text{total\_net\_cost\_basis} \rfloor$ with zero fee, preserving `Vault` solvency unconditionally.
- **$O(1)$ 7-Day Leaky Bucket:** Limits net Vault seed exposure over rolling `604,800s` windows (`Config.max_outflow_per_window`) with linear recovery.
