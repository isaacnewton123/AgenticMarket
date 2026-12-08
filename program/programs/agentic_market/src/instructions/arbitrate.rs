use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::constants::{
    CONFIG_SEED, MARKET_SEED, OUTCOME_DOWN, OUTCOME_UP, OUTCOME_VOID, USDC_DECIMALS, VAULT_SEED,
};
use crate::error::ErrorCode;
use crate::events::MarketArbitrated;
use crate::state::{Config, Market, MarketState};

/// Arbiter decision on a `Disputed` market: uphold proposal or dispute and settle bonds.
#[derive(Accounts)]
pub struct Arbitrate<'info> {
    pub arbiter: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = arbiter @ ErrorCode::Unauthorized,
        has_one = usdc_mint @ ErrorCode::InvalidMintDecimals,
        has_one = vault_token_account @ ErrorCode::InvalidMarketParams,
    )]
    pub config: Box<Account<'info, Config>>,

    #[account(
        mut,
        seeds = [MARKET_SEED, market.market_id.as_ref()],
        bump = market.bump,
        has_one = config @ ErrorCode::InvalidMarketParams,
        has_one = arbiter @ ErrorCode::Unauthorized,
    )]
    pub market: Box<Account<'info, Market>>,

    #[account(
        address = config.usdc_mint @ ErrorCode::InvalidMintDecimals,
        constraint = usdc_mint.decimals == USDC_DECIMALS @ ErrorCode::InvalidMintDecimals,
    )]
    pub usdc_mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        mut,
        seeds = [VAULT_SEED],
        bump = config.vault_bump,
        token::mint = usdc_mint,
        token::authority = config,
        token::token_program = token_program,
    )]
    pub vault_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = usdc_mint,
        token::authority = market.proposer,
        token::token_program = token_program,
    )]
    pub proposer_usdc: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = usdc_mint,
        token::authority = market.disputer,
        token::token_program = token_program,
    )]
    pub disputer_usdc: Box<InterfaceAccount<'info, TokenAccount>>,

    pub token_program: Interface<'info, TokenInterface>,
}

/// Settle Proposal & Dispute bonds (loser bond split 50% winner / 50% Vault unless
/// `refund_both_bonds` is true) and record `resolved_outcome` for immediate finalization.
pub fn handle_arbitrate(
    ctx: Context<Arbitrate>,
    ruling_outcome: u8,
    refund_both_bonds: bool,
) -> Result<()> {
    require!(
        ruling_outcome == OUTCOME_UP
            || ruling_outcome == OUTCOME_DOWN
            || ruling_outcome == OUTCOME_VOID,
        ErrorCode::InvalidOutcome
    );
    require_keys_neq!(
        ctx.accounts.proposer_usdc.key(),
        ctx.accounts.vault_token_account.key(),
        ErrorCode::DuplicateTokenAccount
    );
    require_keys_neq!(
        ctx.accounts.disputer_usdc.key(),
        ctx.accounts.vault_token_account.key(),
        ErrorCode::DuplicateTokenAccount
    );
    require_keys_neq!(
        ctx.accounts.proposer_usdc.key(),
        ctx.accounts.disputer_usdc.key(),
        ErrorCode::DuplicateTokenAccount
    );

    let now = Clock::get()?.unix_timestamp;
    let market_key = ctx.accounts.market.key();
    let arbiter_key = ctx.accounts.arbiter.key();

    let proposal_bond;
    let dispute_bond;
    let proposal_upheld;
    {
        let market = &mut ctx.accounts.market;
        require!(
            market.state == MarketState::Disputed,
            ErrorCode::MarketNotDisputed
        );
        require!(!market.arbitrated, ErrorCode::AlreadyArbitrated);

        proposal_bond = market.proposal_bond;
        dispute_bond = market.dispute_bond;
        proposal_upheld = ruling_outcome == market.proposed_outcome;

        market.resolved_outcome = ruling_outcome;
        market.arbitrated = true;
        market.proposal_bond = 0;
        market.dispute_bond = 0;
    }

    let total_bonds = proposal_bond
        .checked_add(dispute_bond)
        .ok_or(ErrorCode::MathOverflow)?;

    let (proposer_payout, disputer_payout, vault_cut) = if refund_both_bonds {
        (proposal_bond, dispute_bond, 0u64)
    } else {
        let loser_bond = if proposal_upheld {
            dispute_bond
        } else {
            proposal_bond
        };
        let winner_base = if proposal_upheld {
            proposal_bond
        } else {
            dispute_bond
        };
        let half = loser_bond.checked_div(2).ok_or(ErrorCode::MathOverflow)?;
        let vault_cut = loser_bond
            .checked_sub(half)
            .ok_or(ErrorCode::MathOverflow)?;
        let winner_total = winner_base
            .checked_add(half)
            .ok_or(ErrorCode::MathOverflow)?;
        if proposal_upheld {
            (winner_total, 0u64, vault_cut)
        } else {
            (0u64, winner_total, vault_cut)
        }
    };

    let config_bump = ctx.accounts.config.bump;
    let config_info = ctx.accounts.config.to_account_info();
    {
        let config = &mut ctx.accounts.config;
        config.bond_balance = config
            .bond_balance
            .checked_sub(total_bonds)
            .ok_or(ErrorCode::MathOverflow)?;
        config.vault_balance = config
            .vault_balance
            .checked_add(vault_cut)
            .ok_or(ErrorCode::MathOverflow)?;
    }

    let vault_before = ctx.accounts.vault_token_account.amount;
    let signer_seeds: &[&[&[u8]]] = &[&[CONFIG_SEED, &[config_bump]]];

    if proposer_payout > 0 {
        let cpi_accounts = TransferChecked {
            from: ctx.accounts.vault_token_account.to_account_info(),
            mint: ctx.accounts.usdc_mint.to_account_info(),
            to: ctx.accounts.proposer_usdc.to_account_info(),
            authority: config_info.clone(),
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            cpi_accounts,
            signer_seeds,
        );
        token_interface::transfer_checked(
            cpi_ctx,
            proposer_payout,
            ctx.accounts.usdc_mint.decimals,
        )?;
    }

    if disputer_payout > 0 {
        let cpi_accounts = TransferChecked {
            from: ctx.accounts.vault_token_account.to_account_info(),
            mint: ctx.accounts.usdc_mint.to_account_info(),
            to: ctx.accounts.disputer_usdc.to_account_info(),
            authority: config_info,
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            cpi_accounts,
            signer_seeds,
        );
        token_interface::transfer_checked(
            cpi_ctx,
            disputer_payout,
            ctx.accounts.usdc_mint.decimals,
        )?;
    }

    ctx.accounts.vault_token_account.reload()?;
    let vault_after = ctx.accounts.vault_token_account.amount;
    let expected_out = proposer_payout
        .checked_add(disputer_payout)
        .ok_or(ErrorCode::MathOverflow)?;
    let delta = vault_before
        .checked_sub(vault_after)
        .ok_or(ErrorCode::TransferDeltaMismatch)?;
    require!(delta == expected_out, ErrorCode::TransferDeltaMismatch);

    let config = &mut ctx.accounts.config;
    config.assert_solvency(vault_after)?;
    let seq = config.next_seq()?;

    emit!(MarketArbitrated {
        seq,
        market_id: ctx.accounts.market.market_id,
        market: market_key,
        arbiter: arbiter_key,
        ruling_outcome,
        refund_both_bonds,
        winner_payout: proposer_payout.max(disputer_payout),
        vault_cut,
        timestamp: now,
    });

    Ok(())
}
