use anchor_lang::prelude::*;

use crate::constants::CONFIG_SEED;
use crate::error::ErrorCode;
use crate::events::RolesUpdatedEvent;
use crate::state::Config;

/// Parameters for authority-only role rotation across operational worker keys.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct UpdateRolesParams {
    pub keeper: Option<Pubkey>,
    pub resolver: Option<Pubkey>,
    pub arbiter: Option<Pubkey>,
    pub guardian: Option<Pubkey>,
}

/// Authority-only instruction to rotate operational worker pubkeys on Config.
#[derive(Accounts)]
pub struct UpdateRoles<'info> {
    pub authority: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = authority @ ErrorCode::Unauthorized,
    )]
    pub config: Box<Account<'info, Config>>,
}

/// Rotate one or more operational role pubkeys (`keeper`, `resolver`, `arbiter`, `guardian`).
pub fn handle_update_roles(ctx: Context<UpdateRoles>, params: UpdateRolesParams) -> Result<()> {
    require!(
        params.keeper.is_some()
            || params.resolver.is_some()
            || params.arbiter.is_some()
            || params.guardian.is_some(),
        ErrorCode::InvalidMarketParams
    );

    let config = &mut ctx.accounts.config;

    if let Some(keeper) = params.keeper {
        require!(keeper != Pubkey::default(), ErrorCode::InvalidMarketParams);
        config.keeper = keeper;
    }
    if let Some(resolver) = params.resolver {
        require!(
            resolver != Pubkey::default(),
            ErrorCode::InvalidMarketParams
        );
        config.resolver = resolver;
    }
    if let Some(arbiter) = params.arbiter {
        require!(arbiter != Pubkey::default(), ErrorCode::InvalidMarketParams);
        config.arbiter = arbiter;
    }
    if let Some(guardian) = params.guardian {
        require!(
            guardian != Pubkey::default(),
            ErrorCode::InvalidMarketParams
        );
        config.guardian = guardian;
    }

    let now = Clock::get()?.unix_timestamp;
    let seq = config.next_seq()?;

    emit!(RolesUpdatedEvent {
        seq,
        authority: config.authority,
        keeper: config.keeper,
        resolver: config.resolver,
        arbiter: config.arbiter,
        guardian: config.guardian,
        timestamp: now,
    });

    Ok(())
}
