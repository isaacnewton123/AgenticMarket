use anchor_lang::prelude::*;

use crate::constants::{CONFIG_SEED, PRICE_RING_SEED};
use crate::error::ErrorCode;
use crate::events::PriceCheckpointPosted;
use crate::pyth::read_verified_price;
use crate::state::{Config, PriceCheckpoint, PriceRing};

/// Append a verified Pyth BTC/USD price checkpoint into the 64-entry PriceRing.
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
        mut,
        seeds = [PRICE_RING_SEED, price_ring.feed_id.as_ref()],
        bump = price_ring.bump,
        has_one = config @ ErrorCode::InvalidMarketParams,
    )]
    pub price_ring: Box<Account<'info, PriceRing>>,

    /// CHECK: Owner, discriminator, Wormhole verification level, feed_id,
    /// staleness, and confidence interval are strictly checked in `pyth::read_verified_price`.
    pub pyth_price_update: UncheckedAccount<'info>,
}

/// Read, validate, and store one fresh Pyth price observation into `PriceRing`.
pub fn handle_post_price_checkpoint(ctx: Context<PostPriceCheckpoint>) -> Result<()> {
    let config = &mut ctx.accounts.config;
    let price_ring = &mut ctx.accounts.price_ring;

    require!(
        price_ring.feed_id == config.pyth_btc_feed_id,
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
        feed_id: price_ring.feed_id,
        timestamp: cp.timestamp,
        price: cp.price,
        expo: cp.expo,
        ring_count: price_ring.count,
    });

    Ok(())
}
