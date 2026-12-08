use anchor_lang::prelude::*;

use crate::constants::{CONFIG_SEED, MARKET_SEED};
use crate::error::ErrorCode;
use crate::events::TradingClosedEvent;
use crate::math::advance_twap;
use crate::state::{Config, Market, MarketState};

/// Permissionless explicit transition `Active -> Closed` once `now >= market.cutoff_time`.
#[derive(Accounts)]
pub struct CloseTrading<'info> {
    pub caller: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
    )]
    pub config: Box<Account<'info, Config>>,

    #[account(
        mut,
        seeds = [MARKET_SEED, market.market_id.as_ref()],
        bump = market.bump,
        has_one = config @ ErrorCode::InvalidMarketParams,
    )]
    pub market: Box<Account<'info, Market>>,
}

/// Advance TWAP up to `cutoff_time` and transition `Market` state from `Active` to `Closed`.
pub fn handle_close_trading(ctx: Context<CloseTrading>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let market_key = ctx.accounts.market.key();
    let market = &mut ctx.accounts.market;

    require!(
        market.state == MarketState::Active,
        ErrorCode::MarketNotActive
    );
    require!(now >= market.cutoff_time, ErrorCode::CutoffNotReached);

    let cutoff = market.cutoff_time;
    advance_twap(market, cutoff)?;
    market.state = MarketState::Closed;

    let seq = ctx.accounts.config.next_seq()?;
    emit!(TradingClosedEvent {
        seq,
        market_id: market.market_id,
        market: market_key,
        timestamp: now,
    });

    Ok(())
}
