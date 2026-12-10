use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::constants::{
    CONFIG_SEED, MARKET_SEED, MAX_TOXICITY_FEE_BPS, MIN_TRADE_AMOUNT, OUTCOME_DOWN, OUTCOME_UP,
    POSITION_SEED, USDC_DECIMALS, VAULT_SEED,
};
use crate::error::ErrorCode;
use crate::events::TradeExecuted;
use crate::math::{
    advance_twap, calc_buy, compute_fee, effective_fee_bps, evaluate_oracle_sniper_guard,
    spot_price_up,
};
use crate::pyth::read_verified_price;
use crate::state::{Config, Market, MarketKind, Position};

/// Open permissionless buy instruction (NO Agent Gate on Solana).
#[derive(Accounts)]
pub struct Buy<'info> {
    #[account(mut)]
    pub trader: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = usdc_mint @ ErrorCode::InvalidMintDecimals,
        has_one = vault_token_account @ ErrorCode::InvalidMarketParams,
    )]
    pub config: Box<Account<'info, Config>>,

    #[account(
        mut,
        seeds = [MARKET_SEED, market.market_id.as_ref()],
        bump = market.bump,
        has_one = config @ ErrorCode::InvalidMarketParams,
    )]
    pub market: Box<Account<'info, Market>>,

    #[account(
        init_if_needed,
        payer = trader,
        space = 8 + Position::INIT_SPACE,
        seeds = [POSITION_SEED, market.key().as_ref(), trader.key().as_ref()],
        bump,
    )]
    pub position: Box<Account<'info, Position>>,

    #[account(
        address = config.usdc_mint @ ErrorCode::InvalidMintDecimals,
        constraint = usdc_mint.decimals == USDC_DECIMALS @ ErrorCode::InvalidMintDecimals,
    )]
    pub usdc_mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        mut,
        token::mint = usdc_mint,
        token::authority = trader,
        token::token_program = token_program,
    )]
    pub trader_usdc: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(
        mut,
        seeds = [VAULT_SEED],
        bump = config.vault_bump,
        token::mint = usdc_mint,
        token::authority = config,
        token::token_program = token_program,
    )]
    pub vault_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,

    /// CHECK: Verified in `pyth::read_verified_price` for `Price1h` / `Price4h` buys.
    pub pyth_price_update: Option<UncheckedAccount<'info>>,
}

/// Buy outcome shares (`0` = UP, `1` = DOWN) using SPL USDC with exact FPMM & fee math.
pub fn handle_buy(
    ctx: Context<Buy>,
    outcome: u8,
    collateral_in: u64,
    min_shares_out: u64,
) -> Result<()> {
    require!(
        outcome == OUTCOME_UP || outcome == OUTCOME_DOWN,
        ErrorCode::InvalidOutcome
    );
    require!(
        collateral_in >= MIN_TRADE_AMOUNT,
        ErrorCode::BelowMinTradeAmount
    );
    require_keys_neq!(
        ctx.accounts.trader_usdc.key(),
        ctx.accounts.vault_token_account.key(),
        ErrorCode::DuplicateTokenAccount
    );

    let now = Clock::get()?.unix_timestamp;
    require!(
        !ctx.accounts.config.is_globally_paused(now),
        ErrorCode::ProtocolPaused
    );
    let market_key = ctx.accounts.market.key();
    let trader_key = ctx.accounts.trader.key();

    let market = &mut ctx.accounts.market;
    market
        .state
        .require_tradable(now, market.start_time, market.cutoff_time)?;

    let position = &mut ctx.accounts.position;
    if position.market == Pubkey::default() {
        position.market = market_key;
        position.trader = trader_key;
        position.shares_up = 0;
        position.shares_down = 0;
        position.net_cost_basis = 0;
        position.bump = ctx.bumps.position;
        position._reserved = [0u8; 32];
    } else {
        require_keys_eq!(
            position.market,
            market_key,
            ErrorCode::InvalidPositionAccount
        );
        require_keys_eq!(
            position.trader,
            trader_key,
            ErrorCode::InvalidPositionAccount
        );
        require!(
            position.bump == ctx.bumps.position,
            ErrorCode::InvalidPositionAccount
        );
    }

    let next_cost_basis = position
        .net_cost_basis
        .checked_add(collateral_in)
        .ok_or(ErrorCode::MathOverflow)?;
    require!(
        next_cost_basis <= market.max_position,
        ErrorCode::PositionCapExceeded
    );

    let base_fee_bps = effective_fee_bps(market.kind, market.start_time, market.cutoff_time, now)?;
    let surge_fee_bps = if matches!(market.kind, MarketKind::Price1h | MarketKind::Price4h) {
        let pyth_acc = ctx
            .accounts
            .pyth_price_update
            .as_ref()
            .ok_or(ErrorCode::MissingPythFeed)?;
        let max_staleness = ctx
            .accounts
            .config
            .feed_max_staleness
            .max(ctx.accounts.config.price_heartbeat_secs.saturating_mul(2));
        let expected_feed_id = market.expected_feed_id(&ctx.accounts.config);
        let verified = read_verified_price(
            &pyth_acc.to_account_info(),
            &expected_feed_id,
            max_staleness,
            ctx.accounts.config.max_conf_bps,
            now,
        )?;
        evaluate_oracle_sniper_guard(
            market.kind,
            outcome,
            market.reserve_up,
            market.reserve_down,
            market.start_price,
            market.start_price_expo,
            verified.price,
            verified.exponent,
            market.start_time,
            market.end_time,
            now,
        )?
    } else {
        0
    };
    let fee_bps = base_fee_bps
        .saturating_add(surge_fee_bps)
        .min(MAX_TOXICITY_FEE_BPS);
    let fee = compute_fee(collateral_in, fee_bps)?;
    let net_in = collateral_in
        .checked_sub(fee)
        .ok_or(ErrorCode::MathOverflow)?;
    require!(net_in > 0, ErrorCode::ZeroAmount);

    advance_twap(market, now)?;

    let (shares_out, new_r_up, new_r_down) = if outcome == OUTCOME_UP {
        let (out, nru, nrd) = calc_buy(market.reserve_up, market.reserve_down, net_in)?;
        (out, nru, nrd)
    } else {
        let (out, nrd, nru) = calc_buy(market.reserve_down, market.reserve_up, net_in)?;
        (out, nru, nrd)
    };
    require!(shares_out >= min_shares_out, ErrorCode::SlippageExceeded);

    let vault_before = ctx.accounts.vault_token_account.amount;
    let cpi_accounts = TransferChecked {
        from: ctx.accounts.trader_usdc.to_account_info(),
        mint: ctx.accounts.usdc_mint.to_account_info(),
        to: ctx.accounts.vault_token_account.to_account_info(),
        authority: ctx.accounts.trader.to_account_info(),
    };
    let cpi_ctx = CpiContext::new(ctx.accounts.token_program.key(), cpi_accounts);
    token_interface::transfer_checked(cpi_ctx, collateral_in, ctx.accounts.usdc_mint.decimals)?;

    ctx.accounts.vault_token_account.reload()?;
    let vault_after = ctx.accounts.vault_token_account.amount;
    let delta = vault_after
        .checked_sub(vault_before)
        .ok_or(ErrorCode::TransferDeltaMismatch)?;
    require!(delta == collateral_in, ErrorCode::TransferDeltaMismatch);

    market.reserve_up = new_r_up;
    market.reserve_down = new_r_down;
    market.collateral = market
        .collateral
        .checked_add(net_in)
        .ok_or(ErrorCode::MathOverflow)?;
    market.fees_collected = market
        .fees_collected
        .checked_add(fee)
        .ok_or(ErrorCode::MathOverflow)?;
    market.volume = market
        .volume
        .checked_add(collateral_in)
        .ok_or(ErrorCode::MathOverflow)?;

    if outcome == OUTCOME_UP {
        market.shares_outstanding_up = market
            .shares_outstanding_up
            .checked_add(shares_out)
            .ok_or(ErrorCode::MathOverflow)?;
        position.shares_up = position
            .shares_up
            .checked_add(shares_out)
            .ok_or(ErrorCode::MathOverflow)?;
    } else {
        market.shares_outstanding_down = market
            .shares_outstanding_down
            .checked_add(shares_out)
            .ok_or(ErrorCode::MathOverflow)?;
        position.shares_down = position
            .shares_down
            .checked_add(shares_out)
            .ok_or(ErrorCode::MathOverflow)?;
    }
    position.net_cost_basis = next_cost_basis;
    market.total_net_cost_basis = market
        .total_net_cost_basis
        .checked_add(collateral_in)
        .ok_or(ErrorCode::MathOverflow)?;

    let config = &mut ctx.accounts.config;
    config.total_market_collateral = config
        .total_market_collateral
        .checked_add(net_in)
        .ok_or(ErrorCode::MathOverflow)?;
    config.total_fees_collected = config
        .total_fees_collected
        .checked_add(fee)
        .ok_or(ErrorCode::MathOverflow)?;
    let seq = config.next_seq()?;

    market.assert_invariants()?;
    config.assert_solvency(vault_after)?;

    let price_up_after = spot_price_up(market.reserve_up, market.reserve_down)?;

    emit!(TradeExecuted {
        seq,
        market_id: market.market_id,
        market: market_key,
        trader: trader_key,
        outcome,
        is_buy: true,
        collateral_amount: collateral_in,
        shares_amount: shares_out,
        fee_amount: fee,
        price_up_after,
        timestamp: now,
    });

    Ok(())
}
