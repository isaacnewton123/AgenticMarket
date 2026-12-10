use anchor_lang::prelude::*;
use anchor_spl::token_interface::TokenAccount;

use crate::constants::{
    BALANCED_PROB_BPS, CONFIG_SEED, MARKET_SEED, MAX_DISPUTE_WINDOW, MAX_EARLY_OPEN_1H,
    MAX_EARLY_OPEN_4H, MAX_SOURCE_TIMEOUT, MAX_TWAP_WINDOW, MIN_DISPUTE_WINDOW, MIN_SOURCE_TIMEOUT,
    MIN_TWAP_WINDOW, OUTCOME_NONE, PERIOD_1H, PERIOD_4H, PRICE_RING_SEED, VAULT_SEED,
};
use crate::error::ErrorCode;
use crate::events::MarketCreated;
use crate::math::{calc_seed, leaky_bucket_debit, max_position_cap};
use crate::pyth::read_verified_price_allowing;
use crate::state::{
    compute_market_id, Config, CreateMarketParams, Market, MarketKind, MarketState,
    PriceCheckpoint, PriceRing,
};

/// Create and seed a new binary Price or Trend market from internal Vault liquidity.
#[derive(Accounts)]
#[instruction(params: CreateMarketParams)]
pub struct CreateMarket<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = authority @ ErrorCode::Unauthorized,
        has_one = vault_token_account @ ErrorCode::InvalidMarketParams,
    )]
    pub config: Box<Account<'info, Config>>,

    #[account(
        seeds = [VAULT_SEED],
        bump = config.vault_bump,
    )]
    pub vault_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(
        init,
        payer = authority,
        space = 8 + Market::INIT_SPACE,
        seeds = [MARKET_SEED, params.market_id.as_ref()],
        bump,
    )]
    pub market: Box<Account<'info, Market>>,

    #[account(
        init,
        payer = authority,
        space = 8 + PriceRing::INIT_SPACE,
        seeds = [PRICE_RING_SEED, market.key().as_ref()],
        bump,
    )]
    pub price_ring: Box<Account<'info, PriceRing>>,

    /// CHECK: Verified in `pyth::read_verified_price` for Price1h/Price4h markets.
    pub pyth_price_update: Option<UncheckedAccount<'info>>,

    pub system_program: Program<'info, System>,
}

/// Validate market parameters, snapshot Pyth BTC/USD (price markets),
/// enforce the 7-day leaky bucket, debit Vault ledger, and initialize Market state.
pub fn handle_create_market(ctx: Context<CreateMarket>, params: CreateMarketParams) -> Result<()> {
    let expected_id = compute_market_id(&params);
    require!(params.market_id == expected_id, ErrorCode::InvalidMarketId);

    let now = Clock::get()?.unix_timestamp;
    require!(
        !ctx.accounts.config.is_globally_paused(now),
        ErrorCode::ProtocolPaused
    );
    require!(
        params.cutoff_time > params.start_time && params.end_time > params.cutoff_time,
        ErrorCode::InvalidTimestamps
    );
    require!(now < params.cutoff_time, ErrorCode::InvalidTimestamps);
    require!(
        params.twap_window >= MIN_TWAP_WINDOW && params.twap_window <= MAX_TWAP_WINDOW,
        ErrorCode::InvalidTimestamps
    );

    let config = &mut ctx.accounts.config;
    require!(
        params.seed <= config.max_seed_per_market,
        ErrorCode::SeedExceedsMaxPerMarket
    );
    require!(
        config.vault_balance >= params.seed,
        ErrorCode::InsufficientVaultBalance
    );

    let (start_price, start_price_expo, market_feed_id) = match params.kind {
        kind @ (MarketKind::Price1h | MarketKind::Price4h) => {
            let (expected_period, max_early_open) = if kind == MarketKind::Price1h {
                (PERIOD_1H, MAX_EARLY_OPEN_1H)
            } else {
                (PERIOD_4H, MAX_EARLY_OPEN_4H)
            };
            require!(
                params.end_time.rem_euclid(expected_period) == 0,
                ErrorCode::InvalidTimestamps
            );
            let canonical_start = params
                .end_time
                .checked_sub(expected_period)
                .ok_or(ErrorCode::MathOverflow)?;
            let earliest_start = canonical_start
                .checked_sub(max_early_open)
                .ok_or(ErrorCode::MathOverflow)?;
            require!(
                params.start_time >= earliest_start && params.start_time <= canonical_start,
                ErrorCode::InvalidTimestamps
            );
            require!(params.dispute_window == 0, ErrorCode::InvalidMarketParams);
            require!(
                params.initial_prob_up_bps == BALANCED_PROB_BPS,
                ErrorCode::InvalidInitialProbability
            );

            let pyth_ai = ctx
                .accounts
                .pyth_price_update
                .as_ref()
                .ok_or_else(|| error!(ErrorCode::MissingPythFeed))?;
            let verified = if config.pyth_sol_feed_id != [0u8; 32] {
                read_verified_price_allowing(
                    &pyth_ai.to_account_info(),
                    &[&config.pyth_btc_feed_id, &config.pyth_sol_feed_id],
                    config.feed_max_staleness,
                    config.max_conf_bps,
                    now,
                )?
            } else {
                read_verified_price_allowing(
                    &pyth_ai.to_account_info(),
                    &[&config.pyth_btc_feed_id],
                    config.feed_max_staleness,
                    config.max_conf_bps,
                    now,
                )?
            };
            (verified.price, verified.exponent, verified.feed_id)
        }
        MarketKind::TrendBinary => {
            require!(
                params.rules_hash != [0u8; 32],
                ErrorCode::InvalidMarketParams
            );
            require!(
                params.dispute_window >= MIN_DISPUTE_WINDOW
                    && params.dispute_window <= MAX_DISPUTE_WINDOW,
                ErrorCode::InvalidMarketParams
            );
            require!(
                params.source_timeout >= MIN_SOURCE_TIMEOUT
                    && params.source_timeout <= MAX_SOURCE_TIMEOUT,
                ErrorCode::InvalidMarketParams
            );
            (0u64, 0i32, [0u8; 32])
        }
    };

    let (reserve_up, reserve_down, vault_shares_up, vault_shares_down) =
        calc_seed(params.seed, params.initial_prob_up_bps)?;
    let max_position = max_position_cap(params.seed)?;

    let (new_used, leak_ts) = leaky_bucket_debit(
        config.leak_used_outflow,
        config.leak_last_updated,
        config.max_outflow_per_window,
        params.seed,
        now,
    )?;

    config.leak_used_outflow = new_used;
    config.leak_last_updated = leak_ts;
    config.vault_balance = config
        .vault_balance
        .checked_sub(params.seed)
        .ok_or(ErrorCode::InsufficientVaultBalance)?;
    config.total_market_collateral = config
        .total_market_collateral
        .checked_add(params.seed)
        .ok_or(ErrorCode::MathOverflow)?;
    let seq = config.next_seq()?;
    config.assert_solvency(ctx.accounts.vault_token_account.amount)?;

    let config_key = config.key();

    let market = &mut ctx.accounts.market;
    market.market_id = params.market_id;
    market.config = config_key;
    market.rules_hash = params.rules_hash;
    market.kind = params.kind;
    market.state = MarketState::Active;
    market.start_time = params.start_time;
    market.cutoff_time = params.cutoff_time;
    market.end_time = params.end_time;
    market.dispute_window = params.dispute_window;
    market.source_timeout = params.source_timeout;
    market.twap_window = params.twap_window;
    market.seed = params.seed;
    market.max_position = max_position;
    market.initial_prob_up_bps = params.initial_prob_up_bps;
    market.reserve_up = reserve_up;
    market.reserve_down = reserve_down;
    market.vault_shares_up = vault_shares_up;
    market.vault_shares_down = vault_shares_down;
    market.shares_outstanding_up = 0;
    market.shares_outstanding_down = 0;
    market.collateral = params.seed;
    market.fees_collected = 0;
    market.volume = 0;
    market.total_net_cost_basis = 0;
    market.void_pool = 0;
    market.void_total_basis = 0;
    market.start_price = start_price;
    market.start_price_expo = start_price_expo;
    market.end_price = 0;
    market.twap_cum_up = 0;
    market.twap_last_ts = params.start_time;
    market.frozen_twap_up = 0;
    market.pause_time = 0;
    market.proposed_outcome = OUTCOME_NONE;
    market.resolved_outcome = OUTCOME_NONE;
    market.proposer = Pubkey::default();
    market.disputer = Pubkey::default();
    market.arbiter = config.arbiter;
    market.proposed_at = 0;
    market.dispute_deadline = 0;
    market.dispute_time = 0;
    market.proposal_bond = 0;
    market.dispute_bond = 0;
    market.is_fallback_proposal = false;
    market.is_rapid_void = false;
    market.arbitrated = false;
    market.swept = false;
    market.bump = ctx.bumps.market;
    market.feed_id = market_feed_id;
    market._reserved = [0u8; 32];
    market.evidence_hash = String::new();
    market.counter_evidence_hash = String::new();

    market.assert_invariants()?;

    let price_ring = &mut ctx.accounts.price_ring;
    price_ring.market = market.key();
    price_ring.config = config_key;
    price_ring.feed_id = market_feed_id;
    price_ring.head = 0;
    price_ring.count = 0;
    price_ring.last_timestamp = 0;
    price_ring.bump = ctx.bumps.price_ring;
    for cp in price_ring.checkpoints.iter_mut() {
        *cp = PriceCheckpoint::default();
    }
    price_ring._reserved = [0u8; 32];

    emit!(MarketCreated {
        seq,
        market_id: market.market_id,
        market: market.key(),
        price_ring: price_ring.key(),
        kind: market.kind,
        start_time: market.start_time,
        cutoff_time: market.cutoff_time,
        end_time: market.end_time,
        seed: market.seed,
        max_position: market.max_position,
        initial_prob_up_bps: market.initial_prob_up_bps,
        reserve_up: market.reserve_up,
        reserve_down: market.reserve_down,
        start_price: market.start_price,
        start_price_expo: market.start_price_expo,
        rules_hash: market.rules_hash,
        timestamp: now,
    });

    Ok(())
}
