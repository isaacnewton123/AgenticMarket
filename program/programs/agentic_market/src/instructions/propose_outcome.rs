use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::constants::{
    CONFIG_SEED, DEFAULT_DISPUTE_WINDOW, FALLBACK_PROPOSE_DELAY, MARKET_SEED, OUTCOME_DOWN,
    OUTCOME_UP, OUTCOME_VOID, PRICE_RING_SEED, RAPID_VOID_WINDOW, USDC_DECIMALS, VAULT_SEED,
};
use crate::error::ErrorCode;
use crate::events::OutcomeProposed;
use crate::math::{advance_twap, compute_bond};
use crate::state::{Config, Market, MarketKind, MarketState, PriceRing};

/// Propose a binary outcome (`0`/`1`) or `VOID` (`2`) backed by a symmetric USDC proposal bond.
#[derive(Accounts)]
pub struct ProposeOutcome<'info> {
    pub proposer: Signer<'info>,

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
        token::authority = proposer,
        token::token_program = token_program,
    )]
    pub proposer_usdc: Box<InterfaceAccount<'info, TokenAccount>>,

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
        seeds = [PRICE_RING_SEED, market.key().as_ref()],
        bump = price_ring.bump,
    )]
    pub price_ring: Option<Box<Account<'info, PriceRing>>>,

    pub token_program: Interface<'info, TokenInterface>,
}

/// Submit an outcome/VOID proposal with IPFS evidence CID and lock the Proposal Bond.
pub fn handle_propose_outcome(
    ctx: Context<ProposeOutcome>,
    outcome: u8,
    evidence_hash: String,
) -> Result<()> {
    require!(
        outcome == OUTCOME_UP || outcome == OUTCOME_DOWN || outcome == OUTCOME_VOID,
        ErrorCode::InvalidOutcome
    );
    Market::validate_evidence(&evidence_hash)?;
    require_keys_neq!(
        ctx.accounts.proposer_usdc.key(),
        ctx.accounts.vault_token_account.key(),
        ErrorCode::DuplicateTokenAccount
    );

    let now = Clock::get()?.unix_timestamp;
    let market_key = ctx.accounts.market.key();
    let config_key = ctx.accounts.config.key();
    let proposer_key = ctx.accounts.proposer.key();

    let market = &mut ctx.accounts.market;
    let from_paused = market.state == MarketState::Paused;
    require!(
        matches!(
            market.state,
            MarketState::Active | MarketState::Closed | MarketState::Paused
        ),
        ErrorCode::MarketNotActive
    );

    let rapid_void = from_paused && outcome == OUTCOME_VOID;
    if !rapid_void {
        require!(now >= market.end_time, ErrorCode::NotYetResolvable);
        if from_paused {
            require!(
                market.kind == MarketKind::TrendBinary,
                ErrorCode::InvalidMarketParams
            );
        }
    }

    let anchor = if rapid_void {
        market.pause_time
    } else {
        market.end_time
    };
    let fallback_at = anchor
        .checked_add(FALLBACK_PROPOSE_DELAY)
        .ok_or(ErrorCode::MathOverflow)?;
    let is_fallback = now >= fallback_at;
    if !is_fallback {
        require_keys_eq!(
            proposer_key,
            ctx.accounts.config.resolver,
            ErrorCode::Unauthorized
        );
    }

    let mut end_price: u64 = 0;
    if matches!(market.kind, MarketKind::Price1h | MarketKind::Price4h) && outcome != OUTCOME_VOID {
        let ring = ctx
            .accounts
            .price_ring
            .as_ref()
            .ok_or_else(|| error!(ErrorCode::MissingAccount))?;
        require_keys_eq!(ring.market, market_key, ErrorCode::InvalidMarketParams);
        require_keys_eq!(ring.config, config_key, ErrorCode::InvalidMarketParams);
        let expected_feed_id = market.expected_feed_id(&ctx.accounts.config);
        require!(
            ring.feed_id == expected_feed_id,
            ErrorCode::PriceRingFeedMismatch
        );

        let (prev, _next) = ring
            .find_bracketing(market.end_time)
            .ok_or_else(|| error!(ErrorCode::PriceCheckpointNotBracketing))?;

        let max_age = ctx
            .accounts
            .config
            .price_heartbeat_secs
            .checked_mul(2)
            .and_then(|v| i64::try_from(v).ok())
            .ok_or(ErrorCode::MathOverflow)?;
        let age = market
            .end_time
            .checked_sub(prev.timestamp)
            .ok_or(ErrorCode::MathOverflow)?;
        require!(age >= 0 && age <= max_age, ErrorCode::PythPriceStale);
        require!(
            prev.price > 0 && prev.expo == market.start_price_expo,
            ErrorCode::PythInvalidPrice
        );

        let expected_outcome = if prev.price >= market.start_price {
            OUTCOME_UP
        } else {
            OUTCOME_DOWN
        };
        require!(
            outcome == expected_outcome,
            ErrorCode::OutcomeMismatchWithOracle
        );
        end_price = prev.price;
    }

    let bond = compute_bond(market.volume)?;
    let window = if rapid_void {
        RAPID_VOID_WINDOW
    } else if market.dispute_window > 0 {
        market.dispute_window
    } else {
        DEFAULT_DISPUTE_WINDOW
    };
    let dispute_deadline = now.checked_add(window).ok_or(ErrorCode::MathOverflow)?;

    advance_twap(market, now)?;

    let vault_before = ctx.accounts.vault_token_account.amount;
    let cpi_accounts = TransferChecked {
        from: ctx.accounts.proposer_usdc.to_account_info(),
        mint: ctx.accounts.usdc_mint.to_account_info(),
        to: ctx.accounts.vault_token_account.to_account_info(),
        authority: ctx.accounts.proposer.to_account_info(),
    };
    let cpi_ctx = CpiContext::new(ctx.accounts.token_program.key(), cpi_accounts);
    token_interface::transfer_checked(cpi_ctx, bond, ctx.accounts.usdc_mint.decimals)?;

    ctx.accounts.vault_token_account.reload()?;
    let vault_after = ctx.accounts.vault_token_account.amount;
    let delta = vault_after
        .checked_sub(vault_before)
        .ok_or(ErrorCode::TransferDeltaMismatch)?;
    require!(delta == bond, ErrorCode::TransferDeltaMismatch);

    market.state = MarketState::Proposed;
    market.proposed_outcome = outcome;
    market.proposer = proposer_key;
    market.proposal_bond = bond;
    market.proposed_at = now;
    market.dispute_deadline = dispute_deadline;
    market.is_fallback_proposal = is_fallback;
    market.is_rapid_void = rapid_void;
    market.end_price = end_price;
    market.evidence_hash = evidence_hash.clone();

    let config = &mut ctx.accounts.config;
    config.bond_balance = config
        .bond_balance
        .checked_add(bond)
        .ok_or(ErrorCode::MathOverflow)?;
    let seq = config.next_seq()?;
    config.assert_solvency(vault_after)?;

    emit!(OutcomeProposed {
        seq,
        market_id: market.market_id,
        market: market_key,
        proposer: proposer_key,
        outcome,
        bond,
        dispute_deadline,
        is_fallback,
        end_price,
        evidence_hash,
        timestamp: now,
    });

    Ok(())
}
