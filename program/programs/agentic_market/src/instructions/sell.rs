use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::constants::{
    CONFIG_SEED, FULL_EXIT_SENTINEL, MARKET_SEED, MIN_TRADE_AMOUNT, OUTCOME_DOWN, OUTCOME_UP,
    POSITION_SEED, USDC_DECIMALS, VAULT_SEED,
};
use crate::error::ErrorCode;
use crate::events::TradeExecuted;
use crate::math::{advance_twap, calc_sell, compute_fee, effective_fee_bps, spot_price_up};
use crate::state::{Config, Market, Position};

/// Unstoppable exit sell instruction (NO Agent Gate, NEVER gated by `config.paused`).
#[derive(Accounts)]
pub struct Sell<'info> {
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
        mut,
        seeds = [POSITION_SEED, market.key().as_ref(), trader.key().as_ref()],
        bump = position.bump,
        has_one = market @ ErrorCode::InvalidPositionAccount,
        has_one = trader @ ErrorCode::InvalidPositionAccount,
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
}

/// Sell `shares_in` outcome shares (or `u64::MAX` for full exit exempt from min trade).
pub fn handle_sell(
    ctx: Context<Sell>,
    outcome: u8,
    shares_in_arg: u64,
    min_collateral_out: u64,
) -> Result<()> {
    require!(
        outcome == OUTCOME_UP || outcome == OUTCOME_DOWN,
        ErrorCode::InvalidOutcome
    );
    require!(shares_in_arg > 0, ErrorCode::ZeroAmount);
    require_keys_neq!(
        ctx.accounts.trader_usdc.key(),
        ctx.accounts.vault_token_account.key(),
        ErrorCode::DuplicateTokenAccount
    );

    let now = Clock::get()?.unix_timestamp;
    let market_key = ctx.accounts.market.key();
    let trader_key = ctx.accounts.trader.key();

    let market = &mut ctx.accounts.market;
    market
        .state
        .require_tradable_for_sell(now, market.start_time, market.cutoff_time)?;

    let position = &mut ctx.accounts.position;
    let held = if outcome == OUTCOME_UP {
        position.shares_up
    } else {
        position.shares_down
    };
    let shares_in = if shares_in_arg == FULL_EXIT_SENTINEL {
        held
    } else {
        shares_in_arg
    };
    require!(
        shares_in > 0 && shares_in <= held,
        ErrorCode::InsufficientShares
    );
    let is_full_exit = shares_in == held;

    advance_twap(market, now)?;

    let (gross_out, new_r_up, new_r_down) = if outcome == OUTCOME_UP {
        let (out, nru, nrd) = calc_sell(market.reserve_up, market.reserve_down, shares_in)?;
        (out, nru, nrd)
    } else {
        let (out, nrd, nru) = calc_sell(market.reserve_down, market.reserve_up, shares_in)?;
        (out, nru, nrd)
    };

    let fee_bps = effective_fee_bps(market.kind, market.start_time, market.cutoff_time, now)?;
    let fee = compute_fee(gross_out, fee_bps)?;
    let collateral_out = gross_out.saturating_sub(fee);

    if !is_full_exit {
        require!(
            collateral_out >= MIN_TRADE_AMOUNT,
            ErrorCode::BelowMinTradeAmount
        );
    }
    require!(
        collateral_out >= min_collateral_out,
        ErrorCode::SlippageExceeded
    );

    market.reserve_up = new_r_up;
    market.reserve_down = new_r_down;
    market.collateral = market
        .collateral
        .checked_sub(gross_out)
        .ok_or(ErrorCode::MathOverflow)?;
    market.fees_collected = market
        .fees_collected
        .checked_add(fee)
        .ok_or(ErrorCode::MathOverflow)?;
    market.volume = market
        .volume
        .checked_add(gross_out)
        .ok_or(ErrorCode::MathOverflow)?;

    if outcome == OUTCOME_UP {
        market.shares_outstanding_up = market
            .shares_outstanding_up
            .checked_sub(shares_in)
            .ok_or(ErrorCode::MathOverflow)?;
        position.shares_up = held.checked_sub(shares_in).ok_or(ErrorCode::MathOverflow)?;
    } else {
        market.shares_outstanding_down = market
            .shares_outstanding_down
            .checked_sub(shares_in)
            .ok_or(ErrorCode::MathOverflow)?;
        position.shares_down = held.checked_sub(shares_in).ok_or(ErrorCode::MathOverflow)?;
    }
    let basis_reduction = position.net_cost_basis.min(collateral_out);
    position.net_cost_basis = position.net_cost_basis.saturating_sub(basis_reduction);
    market.total_net_cost_basis = market.total_net_cost_basis.saturating_sub(basis_reduction);

    market.assert_invariants()?;

    let config_bump = ctx.accounts.config.bump;
    let config_info = ctx.accounts.config.to_account_info();

    let vault_before = ctx.accounts.vault_token_account.amount;
    if collateral_out > 0 {
        let signer_seeds: &[&[&[u8]]] = &[&[CONFIG_SEED, &[config_bump]]];
        let cpi_accounts = TransferChecked {
            from: ctx.accounts.vault_token_account.to_account_info(),
            mint: ctx.accounts.usdc_mint.to_account_info(),
            to: ctx.accounts.trader_usdc.to_account_info(),
            authority: config_info,
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            cpi_accounts,
            signer_seeds,
        );
        token_interface::transfer_checked(
            cpi_ctx,
            collateral_out,
            ctx.accounts.usdc_mint.decimals,
        )?;
    }

    ctx.accounts.vault_token_account.reload()?;
    let vault_after = ctx.accounts.vault_token_account.amount;
    let delta = vault_before
        .checked_sub(vault_after)
        .ok_or(ErrorCode::TransferDeltaMismatch)?;
    require!(delta == collateral_out, ErrorCode::TransferDeltaMismatch);

    let config = &mut ctx.accounts.config;
    config.total_market_collateral = config
        .total_market_collateral
        .checked_sub(gross_out)
        .ok_or(ErrorCode::MathOverflow)?;
    config.total_fees_collected = config
        .total_fees_collected
        .checked_add(fee)
        .ok_or(ErrorCode::MathOverflow)?;
    let seq = config.next_seq()?;
    config.assert_solvency(vault_after)?;

    let price_up_after = spot_price_up(market.reserve_up, market.reserve_down)?;

    emit!(TradeExecuted {
        seq,
        market_id: market.market_id,
        market: market_key,
        trader: trader_key,
        outcome,
        is_buy: false,
        collateral_amount: collateral_out,
        shares_amount: shares_in,
        fee_amount: fee,
        price_up_after,
        timestamp: now,
    });

    Ok(())
}
