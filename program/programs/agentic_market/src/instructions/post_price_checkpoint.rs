use anchor_lang::prelude::*;

use crate::constants::{CONFIG_SEED, MARKET_SEED, PRICE_RING_SEED};
use crate::error::ErrorCode;
use crate::events::PriceCheckpointPosted;
use crate::pyth::read_verified_price;
use crate::state::{Config, Market, MarketState, PriceCheckpoint, PriceRing};

/// Append a verified Pyth price checkpoint (`BTC/USD` or `SOL/USD`) into a market's 64-entry PriceRing.
#[derive(Accounts)]
pub struct PostPriceCheckpoint<'info> {
    pub keeper: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = keeper @ ErrorCode::Unauthorized,
    )]
    pub config: Box<Account<'info, Config>>,

    #[account(
        seeds = [MARKET_SEED, market.market_id.as_ref()],
        bump = market.bump,
        has_one = config @ ErrorCode::InvalidMarketParams,
    )]
    pub market: Box<Account<'info, Market>>,

    #[account(
        mut,
        seeds = [PRICE_RING_SEED, market.key().as_ref()],
        bump = price_ring.bump,
        has_one = market @ ErrorCode::InvalidMarketParams,
        has_one = config @ ErrorCode::InvalidMarketParams,
    )]
    pub price_ring: Box<Account<'info, PriceRing>>,

    /// CHECK: Owner, discriminator, Wormhole verification level, feed_id,
    /// staleness, and confidence interval are strictly checked in `pyth::read_verified_price`.
    pub pyth_price_update: UncheckedAccount<'info>,
}

/// Read, validate, and store one fresh Pyth price observation into the market's `PriceRing`
/// while the market is `Active` or `Closed` (so the post-`end_time` bracketing point can land).
pub fn handle_post_price_checkpoint(ctx: Context<PostPriceCheckpoint>) -> Result<()> {
    let config = &mut ctx.accounts.config;
    let market = &ctx.accounts.market;
    let price_ring = &mut ctx.accounts.price_ring;

    require!(
        matches!(market.state, MarketState::Active | MarketState::Closed),
        ErrorCode::MarketNotActive
    );
    let expected_feed_id = market.expected_feed_id(config);
    require!(
        price_ring.feed_id == expected_feed_id,
        ErrorCode::PriceRingFeedMismatch
    );

    let now = Clock::get()?.unix_timestamp;
    let verified = read_verified_price(
        &ctx.accounts.pyth_price_update.to_account_info(),
        &price_ring.feed_id,
        config.feed_max_staleness,
        config.max_conf_bps,
        now,
    )?;

    let cp = PriceCheckpoint {
        timestamp: verified.publish_time,
        price: verified.price,
        expo: verified.exponent,
    };
    price_ring.push(cp)?;

    let seq = config.next_seq()?;
    emit!(PriceCheckpointPosted {
        seq,
        market_id: market.market_id,
        market: market.key(),
        feed_id: price_ring.feed_id,
        timestamp: cp.timestamp,
        price: cp.price,
        expo: cp.expo,
        ring_count: price_ring.count,
    });

    Ok(())
}
