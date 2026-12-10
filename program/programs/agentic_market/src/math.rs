use anchor_lang::prelude::*;

use crate::constants::{
    BALANCED_PROB_BPS, BOND_BPS, BOND_CAP, BOND_FLOOR, BPS, DEEP_PROB_MAX_BPS, DEEP_PROB_MIN_BPS,
    DEEP_SEED_THRESHOLD, DYNAMIC_RAMP_1H, DYNAMIC_RAMP_4H_AND_TREND, FALLBACK_REWARD_BPS,
    FEE_MAX_BPS, FEE_MIN_BPS, HARD_MAX_POSITION, LEAK_WINDOW, LEAN_PROB_MAX_BPS, LEAN_PROB_MIN_BPS,
    MAX_ORACLE_LAG_BPS, MAX_POSITION_MULT_BPS, MAX_TOXICITY_FEE_BPS, MIN_SEED, MIN_VOL_FLOOR_BPS,
    OPENING_FEE_DURATION, OPENING_FEE_START_BPS, OUTCOME_DOWN, OUTCOME_UP, PRICE_SCALE,
    PROPOSER_REWARD_TARGET, REF_VOL_1H_BPS, REF_VOL_4H_BPS, R_MIN,
};
use crate::error::ErrorCode;
use crate::state::{Market, MarketKind};

/// Checked floor division `(a * b) / denom` in `u128` returning `u64`.
pub fn mul_div_down(a: u64, b: u64, denom: u64) -> Result<u64> {
    require!(denom > 0, ErrorCode::MathOverflow);
    let prod = (a as u128)
        .checked_mul(b as u128)
        .ok_or(ErrorCode::MathOverflow)?;
    let res = prod
        .checked_div(denom as u128)
        .ok_or(ErrorCode::MathOverflow)?;
    u64::try_from(res).map_err(|_| error!(ErrorCode::MathOverflow))
}

/// Checked ceiling division `ceil((a * b) / denom)` in `u128` returning `u64`.
pub fn mul_div_up(a: u64, b: u64, denom: u64) -> Result<u64> {
    require!(denom > 0, ErrorCode::MathOverflow);
    let prod = (a as u128)
        .checked_mul(b as u128)
        .ok_or(ErrorCode::MathOverflow)?;
    if prod == 0 {
        return Ok(0);
    }
    let adjusted = prod
        .checked_add(
            (denom as u128)
                .checked_sub(1)
                .ok_or(ErrorCode::MathOverflow)?,
        )
        .ok_or(ErrorCode::MathOverflow)?;
    let res = adjusted
        .checked_div(denom as u128)
        .ok_or(ErrorCode::MathOverflow)?;
    u64::try_from(res).map_err(|_| error!(ErrorCode::MathOverflow))
}

/// Exact integer floor square root of a `u128` via Newton-Raphson.
pub fn isqrt_u128(n: u128) -> u128 {
    if n == 0 {
        return 0;
    }
    let mut x = n;
    let mut y = x.div_ceil(2);
    while y < x {
        x = y;
        y = (x + n / x) / 2;
    }
    x
}

/// Exact integer ceiling square root of a `u128`.
pub fn isqrt_ceil_u128(n: u128) -> Result<u128> {
    let s = isqrt_u128(n);
    let sq = s.checked_mul(s).ok_or(ErrorCode::MathOverflow)?;
    if sq < n {
        s.checked_add(1)
            .ok_or_else(|| error!(ErrorCode::MathOverflow))
    } else {
        Ok(s)
    }
}

/// Compute per-trader position cap: `min(1.5 * seed, 500 USDC)`.
pub fn max_position_cap(seed: u64) -> Result<u64> {
    let scaled = mul_div_down(seed, MAX_POSITION_MULT_BPS, BPS)?;
    Ok(scaled.min(HARD_MAX_POSITION))
}

/// Compute Proposal / Dispute Bond: `clamp(max(10 USDC, 1% * total_volume), 10, 250)`.
pub fn compute_bond(volume: u64) -> Result<u64> {
    let vol_part = mul_div_down(volume, BOND_BPS, BPS)?;
    Ok(vol_part.max(BOND_FLOOR).clamp(BOND_FLOOR, BOND_CAP))
}

/// Compute Fallback Proposer Reward: `min(fees_collected, max(5% * fees_collected, 2 USDC))`.
/// Returns `0` cleanly when `fees_collected == 0` so low/zero-volume finalizations never revert.
pub fn compute_proposer_reward(fees_collected: u64) -> Result<u64> {
    if fees_collected == 0 {
        return Ok(0);
    }
    let pct = mul_div_down(fees_collected, FALLBACK_REWARD_BPS, BPS)?;
    let target = pct.max(PROPOSER_REWARD_TARGET);
    Ok(fees_collected.min(target))
}

/// Compute unbalanced complete-set FPMM reserves and vault residual inventory:
/// `R_i = S * min(p_0, p_1) / p_i`, `vault_i = S - R_i`.
pub fn calc_seed(seed: u64, prob_up_bps: u16) -> Result<(u64, u64, u64, u64)> {
    require!(seed >= MIN_SEED, ErrorCode::InvalidSeed);
    require!(
        prob_up_bps > 0 && prob_up_bps < BPS as u16,
        ErrorCode::InvalidInitialProbability
    );

    let prob_up = prob_up_bps as u64;
    let prob_down = BPS.checked_sub(prob_up).ok_or(ErrorCode::MathOverflow)?;

    if seed < DEEP_SEED_THRESHOLD {
        require!(
            (LEAN_PROB_MIN_BPS..=LEAN_PROB_MAX_BPS).contains(&prob_up_bps),
            ErrorCode::InvalidInitialProbability
        );
    } else {
        require!(
            (DEEP_PROB_MIN_BPS..=DEEP_PROB_MAX_BPS).contains(&prob_up_bps),
            ErrorCode::InvalidInitialProbability
        );
    }

    let (r_up, r_down) = if prob_up == BALANCED_PROB_BPS as u64 {
        (seed, seed)
    } else if prob_up < prob_down {
        let r_down = mul_div_down(seed, prob_up, prob_down)?;
        (seed, r_down)
    } else {
        let r_up = mul_div_down(seed, prob_down, prob_up)?;
        (r_up, seed)
    };

    require!(
        r_up >= R_MIN && r_down >= R_MIN,
        ErrorCode::ReserveBelowMinimum
    );

    let vault_up = seed.checked_sub(r_up).ok_or(ErrorCode::MathOverflow)?;
    let vault_down = seed.checked_sub(r_down).ok_or(ErrorCode::MathOverflow)?;
    Ok((r_up, r_down, vault_up, vault_down))
}

/// Current implied UP probability scaled by `1e9`: `r_down * 1e9 / (r_up + r_down)`.
pub fn spot_price_up(r_up: u64, r_down: u64) -> Result<u64> {
    let denom = r_up.checked_add(r_down).ok_or(ErrorCode::MathOverflow)?;
    mul_div_down(r_down, PRICE_SCALE, denom)
}

/// FPMM buy: trader adds `net_in` collateral, mints `net_in` complete sets,
/// swaps opposing shares into pool, and receives `shares_out`.
pub fn calc_buy(r_target: u64, r_other: u64, net_in: u64) -> Result<(u64, u64, u64)> {
    require!(r_target > 0 && r_other > 0, ErrorCode::MathOverflow);
    require!(net_in > 0, ErrorCode::ZeroAmount);

    let new_r_other = r_other.checked_add(net_in).ok_or(ErrorCode::MathOverflow)?;
    let new_r_target = mul_div_up(r_target, r_other, new_r_other)?;
    let total_target = r_target
        .checked_add(net_in)
        .ok_or(ErrorCode::MathOverflow)?;
    let shares_out = total_target
        .checked_sub(new_r_target)
        .ok_or(ErrorCode::MathOverflow)?;
    Ok((shares_out, new_r_target, new_r_other))
}

/// FPMM sell: trader returns `shares_in` target shares and receives `gross_out`
/// complete-set collateral while preserving `k_after >= k_before`.
pub fn calc_sell(r_target: u64, r_other: u64, shares_in: u64) -> Result<(u64, u64, u64)> {
    require!(r_target > 0 && r_other > 0, ErrorCode::MathOverflow);
    require!(shares_in > 0, ErrorCode::ZeroAmount);

    let rt = r_target as u128;
    let ro = r_other as u128;
    let s = shares_in as u128;

    let b = rt
        .checked_add(ro)
        .and_then(|v| v.checked_add(s))
        .ok_or(ErrorCode::MathOverflow)?;
    let b_sq = b.checked_mul(b).ok_or(ErrorCode::MathOverflow)?;
    let four_s_ro = s
        .checked_mul(ro)
        .and_then(|v| v.checked_mul(4))
        .ok_or(ErrorCode::MathOverflow)?;
    let disc = b_sq.checked_sub(four_s_ro).ok_or(ErrorCode::MathOverflow)?;
    let root = isqrt_ceil_u128(disc)?;

    let gross_u128 = b
        .checked_sub(root)
        .and_then(|v| v.checked_div(2))
        .ok_or(ErrorCode::MathOverflow)?;

    let k_before = rt.checked_mul(ro).ok_or(ErrorCode::MathOverflow)?;
    let mut c = u64::try_from(gross_u128).map_err(|_| error!(ErrorCode::MathOverflow))?;
    if c > 0 {
        let new_rt_try = rt
            .checked_add(s)
            .and_then(|v| v.checked_sub(c as u128))
            .ok_or(ErrorCode::MathOverflow)?;
        let new_ro_try = ro.checked_sub(c as u128).ok_or(ErrorCode::MathOverflow)?;
        let k_after = new_rt_try
            .checked_mul(new_ro_try)
            .ok_or(ErrorCode::MathOverflow)?;
        if k_after < k_before {
            c = c.checked_sub(1).ok_or(ErrorCode::MathOverflow)?;
        }
    }

    let new_r_target = r_target
        .checked_add(shares_in)
        .and_then(|v| v.checked_sub(c))
        .ok_or(ErrorCode::MathOverflow)?;
    let new_r_other = r_other.checked_sub(c).ok_or(ErrorCode::MathOverflow)?;
    require!(new_r_target > 0 && new_r_other > 0, ErrorCode::MathOverflow);

    Ok((c, new_r_target, new_r_other))
}

/// Effective fee rate in bps: `max(dynamic_fee_bps, opening_fee_bps)`.
pub fn effective_fee_bps(
    kind: MarketKind,
    start_time: i64,
    cutoff_time: i64,
    now: i64,
) -> Result<u64> {
    let ramp = match kind {
        MarketKind::Price1h => DYNAMIC_RAMP_1H,
        MarketKind::Price4h | MarketKind::TrendBinary => DYNAMIC_RAMP_4H_AND_TREND,
    };

    let dynamic_bps = if now >= cutoff_time {
        FEE_MAX_BPS
    } else {
        let time_left = cutoff_time
            .checked_sub(now)
            .ok_or(ErrorCode::MathOverflow)?;
        if time_left >= ramp {
            FEE_MIN_BPS
        } else {
            let elapsed_in_ramp = ramp.checked_sub(time_left).ok_or(ErrorCode::MathOverflow)?;
            let fee_span = FEE_MAX_BPS
                .checked_sub(FEE_MIN_BPS)
                .ok_or(ErrorCode::MathOverflow)?;
            let elapsed_u64 =
                u64::try_from(elapsed_in_ramp).map_err(|_| error!(ErrorCode::MathOverflow))?;
            let ramp_u64 = u64::try_from(ramp).map_err(|_| error!(ErrorCode::MathOverflow))?;
            let increment = mul_div_down(fee_span, elapsed_u64, ramp_u64)?;
            FEE_MIN_BPS
                .checked_add(increment)
                .ok_or(ErrorCode::MathOverflow)?
        }
    };

    let opening_bps =
        if matches!(kind, MarketKind::Price1h | MarketKind::Price4h) && now >= start_time {
            let elapsed = now.checked_sub(start_time).ok_or(ErrorCode::MathOverflow)?;
            if elapsed < OPENING_FEE_DURATION {
                let decay_span = OPENING_FEE_START_BPS
                    .checked_sub(FEE_MIN_BPS)
                    .ok_or(ErrorCode::MathOverflow)?;
                let elapsed_u64 =
                    u64::try_from(elapsed).map_err(|_| error!(ErrorCode::MathOverflow))?;
                let duration_u64 = u64::try_from(OPENING_FEE_DURATION)
                    .map_err(|_| error!(ErrorCode::MathOverflow))?;
                let reduction = mul_div_down(decay_span, elapsed_u64, duration_u64)?;
                OPENING_FEE_START_BPS
                    .checked_sub(reduction)
                    .ok_or(ErrorCode::MathOverflow)?
            } else {
                0
            }
        } else {
            0
        };

    Ok(dynamic_bps.max(opening_bps))
}

/// Ceiling-rounded trading fee (`ceil(amount * fee_bps / 10_000)`).
pub fn compute_fee(amount: u64, fee_bps: u64) -> Result<u64> {
    mul_div_up(amount, fee_bps, BPS)
}

/// Preview decayed leaky-bucket outflow level without mutating state.
fn preview_leaky_level(
    used_outflow: u64,
    last_updated: i64,
    max_outflow_per_window: u64,
    now: i64,
) -> Result<u64> {
    if now <= last_updated || last_updated == 0 || used_outflow == 0 {
        return Ok(used_outflow);
    }
    let elapsed = now
        .checked_sub(last_updated)
        .ok_or(ErrorCode::MathOverflow)?;
    if elapsed >= LEAK_WINDOW {
        return Ok(0);
    }
    let elapsed_u64 = u64::try_from(elapsed).map_err(|_| error!(ErrorCode::MathOverflow))?;
    let window_u64 = u64::try_from(LEAK_WINDOW).map_err(|_| error!(ErrorCode::MathOverflow))?;
    let recovered = mul_div_down(max_outflow_per_window, elapsed_u64, window_u64)?;
    Ok(used_outflow.saturating_sub(recovered))
}

/// O(1) rolling 7-day leaky bucket outflow check and state update.
pub fn leaky_bucket_debit(
    used_outflow: u64,
    last_updated: i64,
    max_outflow_per_window: u64,
    amount: u64,
    now: i64,
) -> Result<(u64, i64)> {
    let preview = preview_leaky_level(used_outflow, last_updated, max_outflow_per_window, now)?;
    let new_used = preview.checked_add(amount).ok_or(ErrorCode::MathOverflow)?;
    require!(
        new_used <= max_outflow_per_window,
        ErrorCode::LeakyBucketExceeded
    );
    Ok((new_used, now))
}

/// O(1) rolling 7-day leaky bucket credit when funds sweep back to the Vault.
pub fn leaky_bucket_credit(
    used_outflow: u64,
    last_updated: i64,
    max_outflow_per_window: u64,
    amount: u64,
    now: i64,
) -> Result<(u64, i64)> {
    let preview = preview_leaky_level(used_outflow, last_updated, max_outflow_per_window, now)?;
    Ok((preview.saturating_sub(amount), now))
}

/// Advance on-chain TWAP accumulator up to `t_stop = min(now, cutoff_time, pause_time)`
/// using the spot probability prior to reserve mutation.
pub fn advance_twap(market: &mut Market, now: i64) -> Result<()> {
    let mut t_eff = now.min(market.cutoff_time);
    if market.pause_time > 0 {
        t_eff = t_eff.min(market.pause_time);
    }
    if t_eff <= market.twap_last_ts {
        return Ok(());
    }
    let dt = u128::try_from(
        t_eff
            .checked_sub(market.twap_last_ts)
            .ok_or(ErrorCode::MathOverflow)?,
    )
    .map_err(|_| error!(ErrorCode::MathOverflow))?;
    let p_up = spot_price_up(market.reserve_up, market.reserve_down)? as u128;
    let delta = p_up.checked_mul(dt).ok_or(ErrorCode::MathOverflow)?;
    market.twap_cum_up = market
        .twap_cum_up
        .checked_add(delta)
        .ok_or(ErrorCode::MathOverflow)?;
    market.twap_last_ts = t_eff;
    Ok(())
}

/// Freeze cumulative TWAP at `t_stop = min(now, cutoff_time, pause_time)` and return
/// the time-weighted UP probability scaled to `PRICE_SCALE`.
pub fn compute_frozen_twap_up(market: &mut Market, now: i64) -> Result<u64> {
    advance_twap(market, now)?;
    let mut t_stop = now.min(market.cutoff_time);
    if market.pause_time > 0 {
        t_stop = t_stop.min(market.pause_time);
    }
    if t_stop <= market.start_time {
        return mul_div_down(market.initial_prob_up_bps as u64, PRICE_SCALE, BPS);
    }
    let elapsed = u128::try_from(
        t_stop
            .checked_sub(market.start_time)
            .ok_or(ErrorCode::MathOverflow)?,
    )
    .map_err(|_| error!(ErrorCode::MathOverflow))?;
    let avg = market
        .twap_cum_up
        .checked_div(elapsed)
        .ok_or(ErrorCode::MathOverflow)?;
    u64::try_from(avg).map_err(|_| error!(ErrorCode::MathOverflow))
}

fn normalize_oracle_pair(
    start_price: u64,
    start_expo: i32,
    live_price: u64,
    live_expo: i32,
) -> Result<(u128, u128)> {
    let mut sp = start_price as u128;
    let mut lp = live_price as u128;
    if start_expo == live_expo {
        return Ok((sp, lp));
    }
    let diff = (start_expo as i64)
        .checked_sub(live_expo as i64)
        .ok_or(ErrorCode::MathOverflow)?;
    let abs_diff =
        u32::try_from(diff.unsigned_abs()).map_err(|_| error!(ErrorCode::MathOverflow))?;
    require!(abs_diff <= 18, ErrorCode::MathOverflow);
    let factor = 10u128
        .checked_pow(abs_diff)
        .ok_or(ErrorCode::MathOverflow)?;
    if diff > 0 {
        sp = sp.checked_mul(factor).ok_or(ErrorCode::MathOverflow)?;
    } else {
        lp = lp.checked_mul(factor).ok_or(ErrorCode::MathOverflow)?;
    }
    Ok((sp, lp))
}

/// Evaluate oracle-aware sniper protection for `Price1h` / `Price4h` buys, returning
/// any additional toxicity fee (in bps) or `Err(ErrorCode::OraclePriceDivergence)` when
/// an in-the-money buy targets stale AMM odds far below oracle-implied fair probability.
#[allow(clippy::too_many_arguments)]
pub fn evaluate_oracle_sniper_guard(
    kind: MarketKind,
    outcome: u8,
    r_up: u64,
    r_down: u64,
    start_price: u64,
    start_expo: i32,
    live_price: u64,
    live_expo: i32,
    start_time: i64,
    end_time: i64,
    now: i64,
) -> Result<u64> {
    if !matches!(kind, MarketKind::Price1h | MarketKind::Price4h) || start_price == 0 {
        return Ok(0);
    }

    let (start_p, live_p) = normalize_oracle_pair(start_price, start_expo, live_price, live_expo)?;
    if start_p == 0 || live_p == start_p {
        return Ok(0);
    }

    let diff = if outcome == OUTCOME_UP {
        if live_p <= start_p {
            return Ok(0);
        }
        live_p.checked_sub(start_p).ok_or(ErrorCode::MathOverflow)?
    } else if outcome == OUTCOME_DOWN {
        if live_p >= start_p {
            return Ok(0);
        }
        start_p.checked_sub(live_p).ok_or(ErrorCode::MathOverflow)?
    } else {
        return err!(ErrorCode::InvalidOutcome);
    };

    let move_bps = diff
        .checked_mul(BPS as u128)
        .and_then(|v| v.checked_div(start_p))
        .ok_or(ErrorCode::MathOverflow)?;

    let raw_period = end_time.saturating_sub(start_time).max(1);
    let raw_rem = end_time.saturating_sub(now).max(1).min(raw_period);
    let period = u128::try_from(raw_period).map_err(|_| error!(ErrorCode::MathOverflow))?;
    let rem = u128::try_from(raw_rem).map_err(|_| error!(ErrorCode::MathOverflow))?;

    let scaled_time = rem
        .checked_mul(100_000_000)
        .and_then(|v| v.checked_div(period))
        .ok_or(ErrorCode::MathOverflow)?;
    let sqrt_time_bps = isqrt_u128(scaled_time);

    let ref_vol = match kind {
        MarketKind::Price1h => REF_VOL_1H_BPS,
        MarketKind::Price4h => REF_VOL_4H_BPS,
        MarketKind::TrendBinary => return Ok(0),
    };
    let rem_sigma_bps = ref_vol
        .checked_mul(sqrt_time_bps)
        .and_then(|v| v.checked_div(BPS as u128))
        .ok_or(ErrorCode::MathOverflow)?
        .max(MIN_VOL_FLOOR_BPS);

    let z_centi = move_bps
        .checked_mul(100)
        .and_then(|v| v.checked_div(rem_sigma_bps))
        .ok_or(ErrorCode::MathOverflow)?;

    if z_centi <= 50 {
        return Ok(0);
    }

    let fair_prob_bps: u64 = if z_centi <= 150 {
        let extra = ((z_centi - 50) * 2_000) / 100;
        5_000u64.saturating_add(u64::try_from(extra).unwrap_or(2_000))
    } else if z_centi <= 250 {
        let extra = ((z_centi - 150) * 1_800) / 100;
        7_000u64.saturating_add(u64::try_from(extra).unwrap_or(1_800))
    } else {
        let capped_z = z_centi.min(400);
        let extra = ((capped_z - 250) * 800) / 150;
        8_800u64.saturating_add(u64::try_from(extra).unwrap_or(800))
    };

    let spot_up_scale = spot_price_up(r_up, r_down)?;
    let spot_up_bps = mul_div_down(spot_up_scale, BPS, PRICE_SCALE)?;
    let spot_target_bps = if outcome == OUTCOME_UP {
        spot_up_bps
    } else {
        BPS.saturating_sub(spot_up_bps)
    };

    let lag_bps = fair_prob_bps.saturating_sub(spot_target_bps);
    if lag_bps == 0 {
        return Ok(0);
    }
    require!(
        lag_bps <= MAX_ORACLE_LAG_BPS,
        ErrorCode::OraclePriceDivergence
    );

    Ok((lag_bps / 2).min(MAX_TOXICITY_FEE_BPS))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compute_fee_ceil_rounding() {
        assert_eq!(compute_fee(101, 100).unwrap(), 2);
        assert_eq!(compute_fee(1_000_001, 100).unwrap(), 10_001);
        assert_eq!(compute_fee(1_000_000, 100).unwrap(), 10_000);
        assert_eq!(compute_fee(0, 250).unwrap(), 0);
    }

    #[test]
    fn test_opening_and_dynamic_fee_curves() {
        let start = 3_600;
        let cutoff = 7_200 - 300;
        assert_eq!(
            effective_fee_bps(MarketKind::Price1h, start, cutoff, start).unwrap(),
            250
        );
        assert_eq!(
            effective_fee_bps(MarketKind::Price1h, start, cutoff, start + 60).unwrap(),
            175
        );
        assert_eq!(
            effective_fee_bps(MarketKind::Price1h, start, cutoff, start + 120).unwrap(),
            100
        );
        assert_eq!(
            effective_fee_bps(MarketKind::Price1h, start, cutoff, cutoff - 450).unwrap(),
            200
        );
        assert_eq!(
            effective_fee_bps(MarketKind::TrendBinary, start, cutoff, start).unwrap(),
            100
        );
        assert_eq!(
            effective_fee_bps(MarketKind::TrendBinary, start, cutoff, cutoff - 900).unwrap(),
            200
        );
    }

    #[test]
    fn test_calc_seed_and_fpmm_k_invariant() {
        let (ru, rd, vu, vd) = calc_seed(50_000_000, 7_000).unwrap();
        assert_eq!(rd, 50_000_000);
        assert_eq!(vd, 0);
        assert!(ru >= R_MIN);
        assert_eq!(ru + vu, 50_000_000);

        let (out, nru, nrd) = calc_buy(ru, rd, 5_000_000).unwrap();
        assert!(out > 0);
        assert!((nru as u128) * (nrd as u128) >= (ru as u128) * (rd as u128));

        let (gross_back, sru, srd) = calc_sell(nru, nrd, out).unwrap();
        assert!(gross_back <= 5_000_000);
        assert!((sru as u128) * (srd as u128) >= (nru as u128) * (nrd as u128));
    }

    #[test]
    fn test_bond_and_proposer_reward_math() {
        // clamp(max(10, 1% * vol), 10, 250)
        assert_eq!(compute_bond(0).unwrap(), 10_000_000);
        assert_eq!(compute_bond(500_000_000).unwrap(), 10_000_000);
        assert_eq!(compute_bond(5_000_000_000).unwrap(), 50_000_000);
        assert_eq!(compute_bond(50_000_000_000).unwrap(), 250_000_000);

        // min(fee_acc, max(5% * fee_acc, 2 USDC))
        assert_eq!(compute_proposer_reward(0).unwrap(), 0);
        assert_eq!(compute_proposer_reward(1_000_000).unwrap(), 1_000_000);
        assert_eq!(compute_proposer_reward(10_000_000).unwrap(), 2_000_000);
        assert_eq!(compute_proposer_reward(100_000_000).unwrap(), 5_000_000);
    }

    #[test]
    fn test_oracle_sniper_guard_fee_surge_and_circuit_breaker() {
        let start_ts = 1_000_000;
        let end_ts = start_ts + 3_600;
        let start_p = 5_000_000_000_000u64; // $50,000.00 @ -8

        // 1. At-the-money or tiny noise: 0 extra fee
        assert_eq!(
            evaluate_oracle_sniper_guard(
                MarketKind::Price1h,
                OUTCOME_UP,
                50_000_000,
                50_000_000,
                start_p,
                -8,
                5_005_000_000_000, // +0.10% ($50,050)
                -8,
                start_ts,
                end_ts,
                start_ts + 1_800,
            )
            .unwrap(),
            0
        );

        // 2. Moderate ITM lag (BTC +0.55% with 30m left while pool still 50/50): toxicity fee surge > 0
        let surge_bps = evaluate_oracle_sniper_guard(
            MarketKind::Price1h,
            OUTCOME_UP,
            50_000_000,
            50_000_000,
            start_p,
            -8,
            5_027_500_000_000, // +0.55% ($50,275)
            -8,
            start_ts,
            end_ts,
            start_ts + 1_800,
        )
        .unwrap();
        assert!(surge_bps >= 300, "expected toxicity surge, got {surge_bps}");

        // 3. Deep ITM snipe on stale pool (BTC +1.0% late in hour while pool sits at 0.58 UP): must revert!
        // Spot UP = 0.58 means r_down / (r_up + r_down) = 0.58 -> e.g. r_up = 42, r_down = 58
        let snipe_res = evaluate_oracle_sniper_guard(
            MarketKind::Price1h,
            OUTCOME_UP,
            42_000_000,
            58_000_000,
            start_p,
            -8,
            5_050_000_000_000, // +1.00% ($50,500) with 22m left
            -8,
            start_ts,
            end_ts,
            end_ts - 1_320,
        );
        assert!(snipe_res.is_err(), "deep ITM stale-pool snipe must fail");

        // 4. Buying the OTM counter-side (DOWN) at the exact same stale moment is unrestricted (0 extra fee)
        assert_eq!(
            evaluate_oracle_sniper_guard(
                MarketKind::Price1h,
                OUTCOME_DOWN,
                42_000_000,
                58_000_000,
                start_p,
                -8,
                5_050_000_000_000,
                -8,
                start_ts,
                end_ts,
                end_ts - 1_320,
            )
            .unwrap(),
            0
        );
    }
}
