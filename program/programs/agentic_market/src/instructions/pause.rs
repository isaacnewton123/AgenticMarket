use anchor_lang::prelude::*;

use crate::constants::{CONFIG_SEED, MARKET_SEED};
use crate::error::ErrorCode;
use crate::events::{MarketPausedEvent, ProtocolPausedEvent, ProtocolUnpausedEvent};
use crate::math::advance_twap;
use crate::state::{Config, Market, MarketState};

/// Authority or Guardian pause: pauses an individual `Market` (one-way, 72h max before VOID)
/// when `market` is supplied, or pauses global `Config` (72h max auto-expiry) when omitted.
#[derive(Accounts)]
pub struct Pause<'info> {
    pub authority: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = authority.key() == config.authority
            || (config.guardian != Pubkey::default() && authority.key() == config.guardian)
            @ ErrorCode::Unauthorized,
    )]
    pub config: Box<Account<'info, Config>>,

    #[account(
        mut,
        seeds = [MARKET_SEED, market.market_id.as_ref()],
        bump = market.bump,
        has_one = config @ ErrorCode::InvalidMarketParams,
    )]
    pub market: Option<Box<Account<'info, Market>>>,
}

/// Authority-only global unpause. Passing a `Paused` market is rejected (`PauseIsOneWay`).
#[derive(Accounts)]
pub struct Unpause<'info> {
    pub authority: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = authority @ ErrorCode::Unauthorized,
    )]
    pub config: Box<Account<'info, Config>>,

    #[account(
        seeds = [MARKET_SEED, market.market_id.as_ref()],
        bump = market.bump,
        has_one = config @ ErrorCode::InvalidMarketParams,
    )]
    pub market: Option<Box<Account<'info, Market>>>,
}

/// Pause either a single Active market (one-way) or global protocol buys/launches (72h max).
pub fn handle_pause(ctx: Context<Pause>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let seq = ctx.accounts.config.next_seq()?;

    if let Some(market) = ctx.accounts.market.as_deref_mut() {
        require!(
            market.state == MarketState::Active,
            ErrorCode::MarketNotActive
        );
        advance_twap(market, now)?;
        market.state = MarketState::Paused;
        market.pause_time = now;

        emit!(MarketPausedEvent {
            seq,
            market_id: market.market_id,
            market: market.key(),
            pause_time: now,
        });
    } else {
        let config = &mut ctx.accounts.config;
        config.paused = true;
        config.paused_at = now;

        emit!(ProtocolPausedEvent {
            seq,
            paused_at: now
        });
    }

    Ok(())
}

/// Clear global protocol pause. Rejects attempts to unpause a per-market `Paused` market.
pub fn handle_unpause(ctx: Context<Unpause>) -> Result<()> {
    if ctx.accounts.market.is_some() {
        return err!(ErrorCode::PauseIsOneWay);
    }

    let now = Clock::get()?.unix_timestamp;
    let config = &mut ctx.accounts.config;
    require!(config.paused, ErrorCode::NotPaused);

    config.paused = false;
    config.paused_at = 0;
    let seq = config.next_seq()?;

    emit!(ProtocolUnpausedEvent {
        seq,
        timestamp: now
    });
    Ok(())
}
