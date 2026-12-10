use anchor_lang::prelude::*;

use crate::constants::CONFIG_SEED;
use crate::error::ErrorCode;
use crate::events::PriceFeedsUpdatedEvent;
use crate::state::Config;

/// Parameters for authority-only Pyth feed ID configuration (`BTC/USD`, `SOL/USD`).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct UpdatePriceFeedsParams {
    pub pyth_btc_feed_id: Option<[u8; 32]>,
    pub pyth_sol_feed_id: Option<[u8; 32]>,
}

/// Authority-only instruction to update configured Pyth price feed IDs on Config.
#[derive(Accounts)]
pub struct UpdatePriceFeeds<'info> {
    pub authority: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = authority @ ErrorCode::Unauthorized,
    )]
    pub config: Box<Account<'info, Config>>,
}

/// Update one or both configured 32-byte Pyth feed IDs (`BTC/USD` and/or `SOL/USD`).
pub fn handle_update_price_feeds(
    ctx: Context<UpdatePriceFeeds>,
    params: UpdatePriceFeedsParams,
) -> Result<()> {
    require!(
        params.pyth_btc_feed_id.is_some() || params.pyth_sol_feed_id.is_some(),
        ErrorCode::InvalidMarketParams
    );

    let config = &mut ctx.accounts.config;

    if let Some(btc_id) = params.pyth_btc_feed_id {
        require!(btc_id != [0u8; 32], ErrorCode::InvalidMarketParams);
        config.pyth_btc_feed_id = btc_id;
    }
    if let Some(sol_id) = params.pyth_sol_feed_id {
        require!(sol_id != [0u8; 32], ErrorCode::InvalidMarketParams);
        config.pyth_sol_feed_id = sol_id;
    }

    let now = Clock::get()?.unix_timestamp;
    let seq = config.next_seq()?;

    emit!(PriceFeedsUpdatedEvent {
        seq,
        authority: config.authority,
        pyth_btc_feed_id: config.pyth_btc_feed_id,
        pyth_sol_feed_id: config.pyth_sol_feed_id,
        timestamp: now,
    });

    Ok(())
}
