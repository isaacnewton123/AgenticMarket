use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::constants::{
    ARBITER_TIMEOUT, CONFIG_SEED, MARKET_SEED, OUTCOME_DOWN, OUTCOME_UP, OUTCOME_VOID,
    PAUSE_EXPIRY, USDC_DECIMALS, VAULT_SEED,
};
use crate::error::ErrorCode;
use crate::events::{MarketFinalized, MarketSwept, MarketVoided};
use crate::math::{compute_frozen_twap_up, compute_proposer_reward, leaky_bucket_credit};
use crate::state::{Config, Market, MarketState};

/// Permissionless settlement finalization, bond release, fallback reward, and Vault sweep.
///
/// Handles all four terminal transitions:
/// 1. `Proposed` unchallenged past `dispute_deadline`.
/// 2. `Disputed` after `arbitrate` (`market.arbitrated == true`).
/// 3. `Disputed` 7-day Arbiter dead-man switch (`now >= dispute_time + ARBITER_TIMEOUT`) -> `Void` (bonds refunded).
/// 4. `Paused` 72-hour auto-expiry (`now >= pause_time + PAUSE_EXPIRY`) -> `Void`.
#[derive(Accounts)]
pub struct FinalizeAndSweep<'info> {
    pub caller: Signer<'info>,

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
        seeds = [VAULT_SEED],
        bump = config.vault_bump,
        token::mint = usdc_mint,
        token::authority = config,
        token::token_program = token_program,
    )]
    pub vault_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(mut)]
    pub proposer_usdc: Option<Box<InterfaceAccount<'info, TokenAccount>>>,

    #[account(mut)]
    pub disputer_usdc: Option<Box<InterfaceAccount<'info, TokenAccount>>>,

    pub token_program: Interface<'info, TokenInterface>,
}

/// Finalize market outcome (`Final` or `Void`), release bonds, pay fallback proposer reward
/// strictly from `fees_collected`, and sweep Vault-owned proceeds into `Config.vault_balance`.
pub fn handle_finalize_and_sweep(ctx: Context<FinalizeAndSweep>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let market_key = ctx.accounts.market.key();
    let vault_key = ctx.accounts.vault_token_account.key();
    let usdc_mint_key = ctx.accounts.usdc_mint.key();
    let usdc_decimals = ctx.accounts.usdc_mint.decimals;

    let (
        final_outcome,
        proposer_bond_refund,
        disputer_bond_refund,
        proposer_reward,
        orig_fees,
        net_fees,
        to_vault_collateral,
        to_vault_total,
        frozen_twap_up,
        void_pool,
        void_total_basis,
        proposer_key,
        disputer_key,
        market_id,
        end_price,
    ) = {
        let market = &mut ctx.accounts.market;
        require!(!market.swept, ErrorCode::MarketAlreadySwept);

        let (final_outcome, p_bond, d_bond, reward) = match market.state {
            MarketState::Proposed => {
                require!(now > market.dispute_deadline, ErrorCode::DisputeWindowOpen);
                let reward = if market.is_fallback_proposal {
                    compute_proposer_reward(market.fees_collected)?
                } else {
                    0
                };
                (market.proposed_outcome, market.proposal_bond, 0u64, reward)
            }
            MarketState::Disputed => {
                if market.arbitrated {
                    (market.resolved_outcome, 0u64, 0u64, 0u64)
                } else {
                    let deadline = market
                        .dispute_time
                        .checked_add(ARBITER_TIMEOUT)
                        .ok_or(ErrorCode::MathOverflow)?;
                    require!(now >= deadline, ErrorCode::TimeoutNotReached);
                    (
                        OUTCOME_VOID,
                        market.proposal_bond,
                        market.dispute_bond,
                        0u64,
                    )
                }
            }
            MarketState::Paused => {
                let expiry = market
                    .pause_time
                    .checked_add(PAUSE_EXPIRY)
                    .ok_or(ErrorCode::MathOverflow)?;
                require!(now >= expiry, ErrorCode::TimeoutNotReached);
                (OUTCOME_VOID, 0u64, 0u64, 0u64)
            }
            _ => return err!(ErrorCode::MarketNotSettled),
        };

        require!(
            final_outcome == OUTCOME_UP
                || final_outcome == OUTCOME_DOWN
                || final_outcome == OUTCOME_VOID,
            ErrorCode::InvalidOutcome
        );

        let orig_fees = market.fees_collected;
        let net_fees = orig_fees
            .checked_sub(reward)
            .ok_or(ErrorCode::MathOverflow)?;

        market.proposal_bond = 0;
        market.dispute_bond = 0;
        market.fees_collected = 0;
        market.resolved_outcome = final_outcome;
        market.swept = true;

        if final_outcome == OUTCOME_VOID {
            let twap = compute_frozen_twap_up(market, now)?;
            let available = market
                .collateral
                .checked_add(net_fees)
                .ok_or(ErrorCode::MathOverflow)?;
            let total_basis = market.total_net_cost_basis;
            let void_pool = if total_basis == 0 {
                0
            } else {
                total_basis.min(available)
            };
            let to_vault_total = available
                .checked_sub(void_pool)
                .ok_or(ErrorCode::MathOverflow)?;
            let old_collateral = market.collateral;

            market.state = MarketState::Void;
            market.frozen_twap_up = twap;
            market.void_pool = void_pool;
            market.void_total_basis = total_basis;
            market.collateral = void_pool;

            (
                final_outcome,
                p_bond,
                d_bond,
                reward,
                orig_fees,
                net_fees,
                old_collateral,
                to_vault_total,
                twap,
                void_pool,
                total_basis,
                market.proposer,
                market.disputer,
                market.market_id,
                market.end_price,
            )
        } else {
            let vault_share_collateral = if final_outcome == OUTCOME_UP {
                market
                    .reserve_up
                    .checked_add(market.vault_shares_up)
                    .ok_or(ErrorCode::MathOverflow)?
            } else {
                market
                    .reserve_down
                    .checked_add(market.vault_shares_down)
                    .ok_or(ErrorCode::MathOverflow)?
            };
            let to_vault_total = vault_share_collateral
                .checked_add(net_fees)
                .ok_or(ErrorCode::MathOverflow)?;

            market.state = MarketState::Final;
            market.collateral = market
                .collateral
                .checked_sub(vault_share_collateral)
                .ok_or(ErrorCode::MathOverflow)?;

            (
                final_outcome,
                p_bond,
                d_bond,
                reward,
                orig_fees,
                net_fees,
                vault_share_collateral,
                to_vault_total,
                0u64,
                0u64,
                0u64,
                market.proposer,
                market.disputer,
                market.market_id,
                market.end_price,
            )
        }
    };

    let proposer_payout = proposer_bond_refund
        .checked_add(proposer_reward)
        .ok_or(ErrorCode::MathOverflow)?;
    let disputer_payout = disputer_bond_refund;

    if proposer_payout > 0 {
        let p_acc = ctx
            .accounts
            .proposer_usdc
            .as_ref()
            .ok_or_else(|| error!(ErrorCode::MissingAccount))?;
        require_keys_eq!(
            *p_acc.to_account_info().owner,
            ctx.accounts.token_program.key(),
            ErrorCode::InvalidMarketParams
        );
        require_keys_eq!(p_acc.mint, usdc_mint_key, ErrorCode::InvalidMintDecimals);
        require_keys_eq!(p_acc.owner, proposer_key, ErrorCode::Unauthorized);
        require_keys_neq!(p_acc.key(), vault_key, ErrorCode::DuplicateTokenAccount);
    }
    if disputer_payout > 0 {
        let d_acc = ctx
            .accounts
            .disputer_usdc
            .as_ref()
            .ok_or_else(|| error!(ErrorCode::MissingAccount))?;
        require_keys_eq!(
            *d_acc.to_account_info().owner,
            ctx.accounts.token_program.key(),
            ErrorCode::InvalidMarketParams
        );
        require_keys_eq!(d_acc.mint, usdc_mint_key, ErrorCode::InvalidMintDecimals);
        require_keys_eq!(d_acc.owner, disputer_key, ErrorCode::Unauthorized);
        require_keys_neq!(d_acc.key(), vault_key, ErrorCode::DuplicateTokenAccount);
    }

    let total_bond_unlock = proposer_bond_refund
        .checked_add(disputer_bond_refund)
        .ok_or(ErrorCode::MathOverflow)?;

    let config_bump = ctx.accounts.config.bump;
    let config_info = ctx.accounts.config.to_account_info();
    {
        let config = &mut ctx.accounts.config;
        config.bond_balance = config
            .bond_balance
            .checked_sub(total_bond_unlock)
            .ok_or(ErrorCode::MathOverflow)?;
        config.total_fees_collected = config
            .total_fees_collected
            .checked_sub(orig_fees)
            .ok_or(ErrorCode::MathOverflow)?;

        if final_outcome == OUTCOME_VOID {
            config.total_market_collateral = config
                .total_market_collateral
                .checked_sub(to_vault_collateral)
                .and_then(|v| v.checked_add(void_pool))
                .ok_or(ErrorCode::MathOverflow)?;
        } else {
            config.total_market_collateral = config
                .total_market_collateral
                .checked_sub(to_vault_collateral)
                .ok_or(ErrorCode::MathOverflow)?;
        }

        config.vault_balance = config
            .vault_balance
            .checked_add(to_vault_total)
            .ok_or(ErrorCode::MathOverflow)?;

        let leak_credit = if final_outcome == OUTCOME_VOID {
            to_vault_total.min(to_vault_collateral)
        } else {
            to_vault_collateral
        };
        let (new_used, leak_ts) = leaky_bucket_credit(
            config.leak_used_outflow,
            config.leak_last_updated,
            config.max_outflow_per_window,
            leak_credit,
            now,
        )?;
        config.leak_used_outflow = new_used;
        config.leak_last_updated = leak_ts;
    }

    let vault_before = ctx.accounts.vault_token_account.amount;
    let signer_seeds: &[&[&[u8]]] = &[&[CONFIG_SEED, &[config_bump]]];

    if proposer_payout > 0 {
        let p_acc = ctx
            .accounts
            .proposer_usdc
            .as_ref()
            .ok_or_else(|| error!(ErrorCode::MissingAccount))?;
        let cpi_accounts = TransferChecked {
            from: ctx.accounts.vault_token_account.to_account_info(),
            mint: ctx.accounts.usdc_mint.to_account_info(),
            to: p_acc.to_account_info(),
            authority: config_info.clone(),
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            cpi_accounts,
            signer_seeds,
        );
        token_interface::transfer_checked(cpi_ctx, proposer_payout, usdc_decimals)?;
    }

    if disputer_payout > 0 {
        let d_acc = ctx
            .accounts
            .disputer_usdc
            .as_ref()
            .ok_or_else(|| error!(ErrorCode::MissingAccount))?;
        let cpi_accounts = TransferChecked {
            from: ctx.accounts.vault_token_account.to_account_info(),
            mint: ctx.accounts.usdc_mint.to_account_info(),
            to: d_acc.to_account_info(),
            authority: config_info,
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            cpi_accounts,
            signer_seeds,
        );
        token_interface::transfer_checked(cpi_ctx, disputer_payout, usdc_decimals)?;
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

    let seq_outcome = config.next_seq()?;
    if final_outcome == OUTCOME_VOID {
        emit!(MarketVoided {
            seq: seq_outcome,
            market_id,
            market: market_key,
            frozen_twap_up,
            void_pool,
            void_total_basis,
            timestamp: now,
        });
    } else {
        emit!(MarketFinalized {
            seq: seq_outcome,
            market_id,
            market: market_key,
            outcome: final_outcome,
            end_price,
            timestamp: now,
        });
    }

    let seq_sweep = config.next_seq()?;
    emit!(MarketSwept {
        seq: seq_sweep,
        market_id,
        market: market_key,
        to_vault: to_vault_total,
        net_fees,
        proposer_reward,
        timestamp: now,
    });

    Ok(())
}
