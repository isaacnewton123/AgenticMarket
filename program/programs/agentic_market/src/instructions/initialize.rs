use anchor_lang::prelude::*;
use anchor_spl::token_2022::spl_token_2022::extension::{
    BaseStateWithExtensions, ExtensionType, StateWithExtensions,
};
use anchor_spl::token_2022::spl_token_2022::state::Mint as SplMint2022;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::constants::{
    CONFIG_SEED, MAX_ALLOWED_CONF_BPS, MIN_SEED, PRICE_RING_SEED, USDC_DECIMALS, VAULT_SEED,
};
use crate::error::ErrorCode;
use crate::events::ConfigInitialized;
use crate::state::{Config, InitializeParams, PriceCheckpoint, PriceRing};

/// Initialize the singleton protocol Config PDA, PDA-owned SPL USDC vault, and PriceRing.
#[derive(Accounts)]
#[instruction(params: InitializeParams)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        init,
        payer = authority,
        space = 8 + Config::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump,
    )]
    pub config: Box<Account<'info, Config>>,

    #[account(
        constraint = usdc_mint.decimals == USDC_DECIMALS @ ErrorCode::InvalidMintDecimals,
    )]
    pub usdc_mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        init,
        payer = authority,
        seeds = [VAULT_SEED],
        bump,
        token::mint = usdc_mint,
        token::authority = config,
        token::token_program = token_program,
    )]
    pub vault_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(
        init,
        payer = authority,
        space = 8 + PriceRing::INIT_SPACE,
        seeds = [PRICE_RING_SEED, params.pyth_btc_feed_id.as_ref()],
        bump,
    )]
    pub price_ring: Box<Account<'info, PriceRing>>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

/// Validate USDC mint/extension constraints and persist initial Config & PriceRing state.
pub fn handle_initialize(ctx: Context<Initialize>, params: InitializeParams) -> Result<()> {
    require!(
        params.feed_max_staleness > 0,
        ErrorCode::InvalidMarketParams
    );
    require!(
        params.price_heartbeat_secs > 0,
        ErrorCode::InvalidMarketParams
    );
    require!(
        params.pyth_btc_feed_id != [0u8; 32],
        ErrorCode::InvalidMarketParams
    );
    require!(
        params.max_conf_bps > 0 && params.max_conf_bps <= MAX_ALLOWED_CONF_BPS,
        ErrorCode::InvalidMarketParams
    );
    require!(
        params.max_seed_per_market >= MIN_SEED,
        ErrorCode::InvalidMarketParams
    );
    require!(
        params.max_outflow_per_window >= params.max_seed_per_market,
        ErrorCode::InvalidMarketParams
    );

    // Reject Token-2022 mints with extensions that violate 1:1 custody or immutability.
    if ctx.accounts.token_program.key() == anchor_spl::token_2022::ID {
        let mint_info = ctx.accounts.usdc_mint.to_account_info();
        let mint_data = mint_info
            .try_borrow_data()
            .map_err(|_| error!(ErrorCode::UnsupportedMintExtension))?;
        let mint_ext = StateWithExtensions::<SplMint2022>::unpack(&mint_data)
            .map_err(|_| error!(ErrorCode::UnsupportedMintExtension))?;
        let ext_types = mint_ext
            .get_extension_types()
            .map_err(|_| error!(ErrorCode::UnsupportedMintExtension))?;
        for ext in ext_types {
            match ext {
                ExtensionType::TransferFeeConfig
                | ExtensionType::PermanentDelegate
                | ExtensionType::NonTransferable
                | ExtensionType::MintCloseAuthority
                | ExtensionType::ConfidentialTransferMint
                | ExtensionType::ConfidentialTransferFeeConfig
                | ExtensionType::TransferHook => {
                    return err!(ErrorCode::UnsupportedMintExtension);
                }
                _ => {}
            }
        }
    }

    let now = Clock::get()?.unix_timestamp;
    let authority_key = ctx.accounts.authority.key();
    let keeper = if params.keeper == Pubkey::default() {
        authority_key
    } else {
        params.keeper
    };
    let resolver = if params.resolver == Pubkey::default() {
        authority_key
    } else {
        params.resolver
    };
    let arbiter = if params.arbiter == Pubkey::default() {
        authority_key
    } else {
        params.arbiter
    };

    let config = &mut ctx.accounts.config;
    config.authority = authority_key;
    config.keeper = keeper;
    config.resolver = resolver;
    config.arbiter = arbiter;
    config.usdc_mint = ctx.accounts.usdc_mint.key();
    config.vault_token_account = ctx.accounts.vault_token_account.key();
    config.pyth_btc_feed_id = params.pyth_btc_feed_id;
    config.vault_balance = 0;
    config.bond_balance = 0;
    config.total_fees_collected = 0;
    config.total_market_collateral = 0;
    config.max_outflow_per_window = params.max_outflow_per_window;
    config.max_seed_per_market = params.max_seed_per_market;
    config.leak_used_outflow = 0;
    config.leak_last_updated = now;
    config.feed_max_staleness = params.feed_max_staleness;
    config.price_heartbeat_secs = params.price_heartbeat_secs;
    config.max_conf_bps = params.max_conf_bps;
    config.paused = false;
    config.paused_at = 0;
    config.bump = ctx.bumps.config;
    config.vault_bump = ctx.bumps.vault_token_account;
    config.event_seq = 0;
    config._reserved = [0u8; 64];

    let price_ring = &mut ctx.accounts.price_ring;
    price_ring.config = config.key();
    price_ring.feed_id = params.pyth_btc_feed_id;
    price_ring.head = 0;
    price_ring.count = 0;
    price_ring.last_timestamp = 0;
    price_ring.bump = ctx.bumps.price_ring;
    for cp in price_ring.checkpoints.iter_mut() {
        *cp = PriceCheckpoint::default();
    }
    price_ring._reserved = [0u8; 32];

    let seq = config.next_seq()?;
    config.assert_solvency(ctx.accounts.vault_token_account.amount)?;

    emit!(ConfigInitialized {
        seq,
        config: config.key(),
        authority: config.authority,
        keeper: config.keeper,
        resolver: config.resolver,
        arbiter: config.arbiter,
        usdc_mint: config.usdc_mint,
        vault_token_account: config.vault_token_account,
        price_ring: price_ring.key(),
        max_outflow_per_window: config.max_outflow_per_window,
        max_seed_per_market: config.max_seed_per_market,
        price_heartbeat_secs: config.price_heartbeat_secs,
        timestamp: now,
    });

    Ok(())
}
