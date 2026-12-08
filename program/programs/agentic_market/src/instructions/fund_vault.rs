use anchor_lang::prelude::*;
use anchor_spl::token_interface::{
    self, Mint, TokenAccount, TokenInterface, TransferChecked,
};

use crate::constants::{CONFIG_SEED, USDC_DECIMALS, VAULT_SEED};
use crate::error::ErrorCode;
use crate::events::VaultFunded;
use crate::state::Config;

/// Deposit SPL USDC into the protocol Vault and credit `Config.vault_balance`.
#[derive(Accounts)]
pub struct FundVault<'info> {
    pub funder: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = usdc_mint @ ErrorCode::InvalidMintDecimals,
        has_one = vault_token_account @ ErrorCode::InvalidMarketParams,
    )]
    pub config: Box<Account<'info, Config>>,

    #[account(
        address = config.usdc_mint @ ErrorCode::InvalidMintDecimals,
        constraint = usdc_mint.decimals == USDC_DECIMALS @ ErrorCode::InvalidMintDecimals,
    )]
    pub usdc_mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        mut,
        token::mint = usdc_mint,
        token::authority = funder,
        token::token_program = token_program,
    )]
    pub funder_usdc: Box<InterfaceAccount<'info, TokenAccount>>,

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

/// Transfer `amount` USDC from funder into Vault and verify exact delta + INV-1 solvency.
pub fn handle_fund_vault(ctx: Context<FundVault>, amount: u64) -> Result<()> {
    require!(amount > 0, ErrorCode::ZeroAmount);
    require_keys_neq!(
        ctx.accounts.funder_usdc.key(),
        ctx.accounts.vault_token_account.key(),
        ErrorCode::DuplicateTokenAccount
    );

    let vault_before = ctx.accounts.vault_token_account.amount;

    let cpi_accounts = TransferChecked {
        from: ctx.accounts.funder_usdc.to_account_info(),
        mint: ctx.accounts.usdc_mint.to_account_info(),
        to: ctx.accounts.vault_token_account.to_account_info(),
        authority: ctx.accounts.funder.to_account_info(),
    };
    let cpi_ctx = CpiContext::new(ctx.accounts.token_program.key(), cpi_accounts);
    token_interface::transfer_checked(cpi_ctx, amount, ctx.accounts.usdc_mint.decimals)?;

    ctx.accounts.vault_token_account.reload()?;
    let vault_after = ctx.accounts.vault_token_account.amount;
    let delta = vault_after
        .checked_sub(vault_before)
        .ok_or(ErrorCode::TransferDeltaMismatch)?;
    require!(delta == amount, ErrorCode::TransferDeltaMismatch);

    let now = Clock::get()?.unix_timestamp;
    let config = &mut ctx.accounts.config;
    config.vault_balance = config
        .vault_balance
        .checked_add(amount)
        .ok_or(ErrorCode::MathOverflow)?;
    let new_vault_balance = config.vault_balance;
    let seq = config.next_seq()?;
    config.assert_solvency(vault_after)?;

    emit!(VaultFunded {
        seq,
        funder: ctx.accounts.funder.key(),
        amount,
        new_vault_balance,
        timestamp: now,
    });

    Ok(())
}
