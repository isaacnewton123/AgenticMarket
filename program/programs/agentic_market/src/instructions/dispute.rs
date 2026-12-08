use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::constants::{CONFIG_SEED, MARKET_SEED, USDC_DECIMALS, VAULT_SEED};
use crate::error::ErrorCode;
use crate::events::OutcomeDisputed;
use crate::state::{Config, Market, MarketState};

/// Challenge a Proposed outcome by posting an equal Dispute Bond (single round only).
#[derive(Accounts)]
pub struct Dispute<'info> {
    pub disputer: Signer<'info>,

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
        address = config.usdc_mint @ ErrorCode::InvalidMintDecimals,
        constraint = usdc_mint.decimals == USDC_DECIMALS @ ErrorCode::InvalidMintDecimals,
    )]
    pub usdc_mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        mut,
        token::mint = usdc_mint,
        token::authority = disputer,
        token::token_program = token_program,
    )]
    pub disputer_usdc: Box<InterfaceAccount<'info, TokenAccount>>,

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

/// Lock an equal Dispute Bond and move `Market` from `Proposed` to `Disputed`.
pub fn handle_dispute(ctx: Context<Dispute>, counter_evidence_hash: String) -> Result<()> {
    Market::validate_evidence(&counter_evidence_hash)?;
    require_keys_neq!(
        ctx.accounts.disputer_usdc.key(),
        ctx.accounts.vault_token_account.key(),
        ErrorCode::DuplicateTokenAccount
    );

    let now = Clock::get()?.unix_timestamp;
    let market_key = ctx.accounts.market.key();
    let disputer_key = ctx.accounts.disputer.key();
    let market = &mut ctx.accounts.market;

    if market.state == MarketState::Disputed {
        return err!(ErrorCode::AlreadyDisputed);
    }
    require!(
        market.state == MarketState::Proposed,
        ErrorCode::MarketNotProposed
    );
    require_keys_neq!(
        disputer_key,
        market.proposer,
        ErrorCode::CannotDisputeOwnProposal
    );
    require!(
        now <= market.dispute_deadline,
        ErrorCode::DisputeWindowClosed
    );

    let bond = market.proposal_bond;
    require!(bond > 0, ErrorCode::InvalidMarketParams);

    let vault_before = ctx.accounts.vault_token_account.amount;
    let cpi_accounts = TransferChecked {
        from: ctx.accounts.disputer_usdc.to_account_info(),
        mint: ctx.accounts.usdc_mint.to_account_info(),
        to: ctx.accounts.vault_token_account.to_account_info(),
        authority: ctx.accounts.disputer.to_account_info(),
    };
    let cpi_ctx = CpiContext::new(ctx.accounts.token_program.key(), cpi_accounts);
    token_interface::transfer_checked(cpi_ctx, bond, ctx.accounts.usdc_mint.decimals)?;

    ctx.accounts.vault_token_account.reload()?;
    let vault_after = ctx.accounts.vault_token_account.amount;
    let delta = vault_after
        .checked_sub(vault_before)
        .ok_or(ErrorCode::TransferDeltaMismatch)?;
    require!(delta == bond, ErrorCode::TransferDeltaMismatch);

    market.state = MarketState::Disputed;
    market.disputer = disputer_key;
    market.dispute_bond = bond;
    market.dispute_time = now;
    market.counter_evidence_hash = counter_evidence_hash.clone();

    let config = &mut ctx.accounts.config;
    config.bond_balance = config
        .bond_balance
        .checked_add(bond)
        .ok_or(ErrorCode::MathOverflow)?;
    let seq = config.next_seq()?;
    config.assert_solvency(vault_after)?;

    emit!(OutcomeDisputed {
        seq,
        market_id: market.market_id,
        market: market_key,
        disputer: disputer_key,
        bond,
        counter_evidence_hash,
        timestamp: now,
    });

    Ok(())
}
