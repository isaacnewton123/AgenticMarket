use anchor_lang::prelude::*;

use crate::state::MarketKind;

/// Emitted when the global Config singleton and USDC vault are initialized.
#[event]
pub struct ConfigInitialized {
    pub seq: u64,
    pub config: Pubkey,
    pub authority: Pubkey,
    pub usdc_mint: Pubkey,
    pub vault_token_account: Pubkey,
    pub max_outflow_per_window: u64,
    pub max_seed_per_market: u64,
    pub timestamp: i64,
}

/// Emitted whenever USDC is deposited into the protocol Vault ledger.
#[event]
pub struct VaultFunded {
    pub seq: u64,
    pub funder: Pubkey,
    pub amount: u64,
    pub new_vault_balance: u64,
    pub timestamp: i64,
}

/// Emitted when a new Price or Trend market is created and seeded from Vault liquidity.
#[event]
pub struct MarketCreated {
    pub seq: u64,
    pub market_id: [u8; 32],
    pub market: Pubkey,
    pub kind: MarketKind,
    pub start_time: i64,
    pub cutoff_time: i64,
    pub end_time: i64,
    pub seed: u64,
    pub max_position: u64,
    pub initial_prob_up_bps: u16,
    pub reserve_up: u64,
    pub reserve_down: u64,
    pub start_price: u64,
    pub start_price_expo: i32,
    pub rules_hash: [u8; 32],
    pub timestamp: i64,
}

/// Emitted on every buy or sell execution for indexer state reconstruction.
#[event]
pub struct TradeExecuted {
    pub seq: u64,
    pub market_id: [u8; 32],
    pub market: Pubkey,
    pub trader: Pubkey,
    pub outcome: u8,
    pub is_buy: bool,
    pub collateral_amount: u64,
    pub shares_amount: u64,
    pub fee_amount: u64,
    pub price_up_after: u64,
    pub timestamp: i64,
}
