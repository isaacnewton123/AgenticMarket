use anchor_lang::prelude::*;
use solana_sha256_hasher::hashv;

use crate::constants::{OUTCOME_NONE, UNIT};
use crate::error::ErrorCode;

/// Market classification mirroring V5.0 BinaryEngine market types.
#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, PartialEq, Eq, Debug)]
pub enum MarketKind {
    Price1h,
    Price4h,
    TrendBinary,
}

/// Explicit market lifecycle state enum (SPEC-v5.md §3).
#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, PartialEq, Eq, Debug)]
pub enum MarketState {
    Active,
    Closed,
    Paused,
    Proposed,
    Disputed,
    Final,
    Void,
}

impl MarketState {
    /// Enforce that the market is Active and the current unix timestamp lies in `[start_time, cutoff_time)`.
    pub fn require_tradable(&self, now: i64, start_time: i64, cutoff_time: i64) -> Result<()> {
        match self {
            MarketState::Active => {
                require!(now >= start_time, ErrorCode::TradingNotStarted);
                require!(now < cutoff_time, ErrorCode::TradingClosed);
                Ok(())
            }
            _ => err!(ErrorCode::MarketNotActive),
        }
    }
}

/// Singleton protocol configuration and internal solvency ledgers.
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub authority: Pubkey,
    pub usdc_mint: Pubkey,
    pub vault_token_account: Pubkey,
    pub pyth_btc_feed_id: [u8; 32],
    pub vault_balance: u64,
    pub bond_balance: u64,
    pub total_fees_collected: u64,
    pub total_market_collateral: u64,
    pub max_outflow_per_window: u64,
    pub max_seed_per_market: u64,
    pub leak_used_outflow: u64,
    pub leak_last_updated: i64,
    pub feed_max_staleness: u64,
    pub max_conf_bps: u16,
    pub paused: bool,
    pub bump: u8,
    pub vault_bump: u8,
    pub event_seq: u64,
    pub _reserved: [u8; 64],
}

impl Config {
    /// Increment and return the monotonic event sequence counter.
    pub fn next_seq(&mut self) -> Result<u64> {
        let next = self.event_seq.checked_add(1).ok_or(ErrorCode::MathOverflow)?;
        self.event_seq = next;
        Ok(next)
    }

    /// Verify Global Solvency (INV-1): actual SPL vault tokens >= sum of tracked protocol liabilities.
    pub fn assert_solvency(&self, vault_token_amount: u64) -> Result<()> {
        let total_liabilities = self
            .vault_balance
            .checked_add(self.bond_balance)
            .and_then(|v| v.checked_add(self.total_market_collateral))
            .and_then(|v| v.checked_add(self.total_fees_collected))
            .ok_or(ErrorCode::MathOverflow)?;
        require!(
            vault_token_amount >= total_liabilities,
            ErrorCode::SolvencyInvariantViolated
        );
        Ok(())
    }
}

/// Per-market PDA state keyed by the Commit-to-ID `market_id` digest.
#[account]
#[derive(InitSpace)]
pub struct Market {
    pub market_id: [u8; 32],
    pub config: Pubkey,
    pub rules_hash: [u8; 32],
    pub kind: MarketKind,
    pub state: MarketState,
    pub start_time: i64,
    pub cutoff_time: i64,
    pub end_time: i64,
    pub dispute_window: i64,
    pub source_timeout: i64,
    pub twap_window: i64,
    pub seed: u64,
    pub max_position: u64,
    pub initial_prob_up_bps: u16,
    pub reserve_up: u64,
    pub reserve_down: u64,
    pub vault_shares_up: u64,
    pub vault_shares_down: u64,
    pub shares_outstanding_up: u64,
    pub shares_outstanding_down: u64,
    pub collateral: u64,
    pub fees_collected: u64,
    pub volume: u64,
    pub start_price: u64,
    pub start_price_expo: i32,
    pub end_price: u64,
    pub twap_cum_up: u128,
    pub twap_last_ts: i64,
    pub pause_time: i64,
    pub proposed_outcome: u8,
    pub resolved_outcome: u8,
    pub proposer: Pubkey,
    pub disputer: Pubkey,
    pub propose_time: i64,
    pub dispute_time: i64,
    pub proposer_bond: u64,
    pub disputer_bond: u64,
    pub evidence_hash: [u8; 32],
    pub bump: u8,
    pub _reserved: [u8; 64],
}

impl Market {
    /// Enforce complete-set conservation across pool reserves, vault inventory, and trader shares.
    pub fn assert_invariants(&self) -> Result<()> {
        require!(
            self.reserve_up >= UNIT / 1_000_000 && self.reserve_down >= UNIT / 1_000_000,
            ErrorCode::MarketConservationViolated
        );

        let sum_up = self
            .reserve_up
            .checked_add(self.vault_shares_up)
            .and_then(|v| v.checked_add(self.shares_outstanding_up))
            .ok_or(ErrorCode::MathOverflow)?;
        let sum_down = self
            .reserve_down
            .checked_add(self.vault_shares_down)
            .and_then(|v| v.checked_add(self.shares_outstanding_down))
            .ok_or(ErrorCode::MathOverflow)?;

        require!(
            sum_up == self.collateral && sum_down == self.collateral,
            ErrorCode::MarketConservationViolated
        );
        Ok(())
    }

    /// Return default resolution unset byte constant for clarity.
    pub fn unset_outcome() -> u8 {
        OUTCOME_NONE
    }
}

/// Non-transferable per-market trader position PDA.
#[account]
#[derive(InitSpace)]
pub struct Position {
    pub market: Pubkey,
    pub trader: Pubkey,
    pub shares_up: u64,
    pub shares_down: u64,
    pub net_cost_basis: u64,
    pub bump: u8,
    pub _reserved: [u8; 32],
}

/// Initialization parameters for the protocol singleton Config.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct InitializeParams {
    pub pyth_btc_feed_id: [u8; 32],
    pub max_outflow_per_window: u64,
    pub max_seed_per_market: u64,
    pub feed_max_staleness: u64,
    pub max_conf_bps: u16,
}

/// Immutable market creation parameters bound into the Commit-to-ID digest.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct CreateMarketParams {
    pub market_id: [u8; 32],
    pub kind: MarketKind,
    pub start_time: i64,
    pub cutoff_time: i64,
    pub end_time: i64,
    pub dispute_window: i64,
    pub source_timeout: i64,
    pub twap_window: i64,
    pub seed: u64,
    pub initial_prob_up_bps: u16,
    pub rules_hash: [u8; 32],
}

/// Deterministic SHA-256 Commit-to-ID hash over all immutable market specification parameters.
pub fn compute_market_id(params: &CreateMarketParams) -> [u8; 32] {
    let kind_byte = [match params.kind {
        MarketKind::Price1h => 0u8,
        MarketKind::Price4h => 1u8,
        MarketKind::TrendBinary => 2u8,
    }];

    let slices: [&[u8]; 11] = [
        b"agentic_market:v5:market_id",
        &kind_byte,
        &params.start_time.to_le_bytes(),
        &params.cutoff_time.to_le_bytes(),
        &params.end_time.to_le_bytes(),
        &params.dispute_window.to_le_bytes(),
        &params.source_timeout.to_le_bytes(),
        &params.twap_window.to_le_bytes(),
        &params.seed.to_le_bytes(),
        &params.initial_prob_up_bps.to_le_bytes(),
        &params.rules_hash,
    ];
    hashv(&slices).to_bytes()
}
