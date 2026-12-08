use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::constants::{CONFIG_SEED, MARKET_SEED, POSITION_SEED, USDC_DECIMALS, VAULT_SEED};
use crate::error::ErrorCode;
use crate::events::PositionRedeemed;
use crate::math::mul_div_down;
use crate::state::{Config, Market, MarketState, Position};

/// Unstoppable post-Void redemption: refunds `Position.net_cost_basis` (no fee).
#[derive(Accounts)]
pub struct RedeemVoid<'info> {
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
        mut,
        close = trader,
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

/// Burn position, close PDA for rent refund, and transfer cost-basis refund (never paused).
pub fn handle_redeem_void(ctx: Context<RedeemVoid>) -> Result<()> {
    require_keys_neq!(
        ctx.accounts.trader_usdc.key(),
        ctx.accounts.vault_token_account.key(),
        ErrorCode::DuplicateTokenAccount
    );

    let now = Clock::get()?.unix_timestamp;
    let market_key = ctx.accounts.market.key();
    let trader_key = ctx.accounts.trader.key();

    let (payout, market_id) = {
        let market = &mut ctx.accounts.market;
        require!(
            market.state == MarketState::Void && market.swept,
            ErrorCode::MarketNotSettled
        );

        let pos = &ctx.accounts.position;
        let basis = pos.net_cost_basis;
        let raw_payout = if basis == 0 || market.void_total_basis == 0 {
            0
        } else if market.void_pool == market.void_total_basis {
            basis
        } else {
            mul_div_down(basis, market.void_pool, market.void_total_basis)?
        };
        let payout = raw_payout.min(market.collateral);

        market.shares_outstanding_up = market
            .shares_outstanding_up
            .checked_sub(pos.shares_up)
            .ok_or(ErrorCode::MathOverflow)?;
        market.shares_outstanding_down = market
            .shares_outstanding_down
            .checked_sub(pos.shares_down)
            .ok_or(ErrorCode::MathOverflow)?;
        market.total_net_cost_basis = market.total_net_cost_basis.saturating_sub(basis);
        market.collateral = market
            .collateral
            .checked_sub(payout)
            .ok_or(ErrorCode::MathOverflow)?;

        (payout, market.market_id)
    };

    let config_bump = ctx.accounts.config.bump;
    let config_info = ctx.accounts.config.to_account_info();
    {
        let config = &mut ctx.accounts.config;
        config.total_market_collateral = config
            .total_market_collateral
            .checked_sub(payout)
            .ok_or(ErrorCode::MathOverflow)?;
    }

    let vault_before = ctx.accounts.vault_token_account.amount;
    if payout > 0 {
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
        token_interface::transfer_checked(cpi_ctx, payout, ctx.accounts.usdc_mint.decimals)?;
    }

    ctx.accounts.vault_token_account.reload()?;
    let vault_after = ctx.accounts.vault_token_account.amount;
    let delta = vault_before
        .checked_sub(vault_after)
        .ok_or(ErrorCode::TransferDeltaMismatch)?;
    require!(delta == payout, ErrorCode::TransferDeltaMismatch);

    let config = &mut ctx.accounts.config;
    config.assert_solvency(vault_after)?;
    let seq = config.next_seq()?;

    emit!(PositionRedeemed {
        seq,
        market_id,
        market: market_key,
        trader: trader_key,
        payout,
        is_void: true,
        timestamp: now,
    });

    Ok(())
}
