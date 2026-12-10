use anchor_lang::prelude::*;

use crate::state::MarketKind;

/// Emitted when the global Config singleton and PDA-owned USDC vault are initialized.
#[event]
pub struct ConfigInitialized {
    pub seq: u64,
    pub config: Pubkey,
    pub authority: Pubkey,
    pub keeper: Pubkey,
    pub resolver: Pubkey,
    pub arbiter: Pubkey,
    pub usdc_mint: Pubkey,
    pub vault_token_account: Pubkey,
    pub max_outflow_per_window: u64,
    pub max_seed_per_market: u64,
    pub price_heartbeat_secs: u64,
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

/// Emitted when a new Price or Trend market (and its PriceRing PDA) is created and seeded from Vault liquidity.
#[event]
pub struct MarketCreated {
    pub seq: u64,
    pub market_id: [u8; 32],
    pub market: Pubkey,
    pub price_ring: Pubkey,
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

/// Emitted whenever the keeper records a verified Pyth checkpoint into a market's PriceRing.
#[event]
pub struct PriceCheckpointPosted {
    pub seq: u64,
    pub market_id: [u8; 32],
    pub market: Pubkey,
    pub feed_id: [u8; 32],
    pub timestamp: i64,
    pub price: u64,
    pub expo: i32,
    pub ring_count: u8,
}

/// Emitted when an Active market is explicitly transitioned to Closed at/after cutoff_time.
#[event]
pub struct TradingClosedEvent {
    pub seq: u64,
    pub market_id: [u8; 32],
    pub market: Pubkey,
    pub timestamp: i64,
}

/// Emitted when an outcome or VOID proposal + bond is submitted.
#[event]
pub struct OutcomeProposed {
    pub seq: u64,
    pub market_id: [u8; 32],
    pub market: Pubkey,
    pub proposer: Pubkey,
    pub outcome: u8,
    pub bond: u64,
    pub dispute_deadline: i64,
    pub is_fallback: bool,
    pub end_price: u64,
    pub evidence_hash: String,
    pub timestamp: i64,
}

/// Emitted when a Proposed market is challenged by a single-round Dispute + equal bond.
#[event]
pub struct OutcomeDisputed {
    pub seq: u64,
    pub market_id: [u8; 32],
    pub market: Pubkey,
    pub disputer: Pubkey,
    pub bond: u64,
    pub counter_evidence_hash: String,
    pub timestamp: i64,
}

/// Emitted when the arbiter rules on a Disputed market and settles bonds.
#[event]
pub struct MarketArbitrated {
    pub seq: u64,
    pub market_id: [u8; 32],
    pub market: Pubkey,
    pub arbiter: Pubkey,
    pub ruling_outcome: u8,
    pub refund_both_bonds: bool,
    pub winner_payout: u64,
    pub vault_cut: u64,
    pub timestamp: i64,
}

/// Emitted when a market is locked in Final state with a winning binary outcome.
#[event]
pub struct MarketFinalized {
    pub seq: u64,
    pub market_id: [u8; 32],
    pub market: Pubkey,
    pub outcome: u8,
    pub end_price: u64,
    pub timestamp: i64,
}

/// Emitted when a market settles as Void with frozen TWAP and cost-basis pool info.
#[event]
pub struct MarketVoided {
    pub seq: u64,
    pub market_id: [u8; 32],
    pub market: Pubkey,
    pub frozen_twap_up: u64,
    pub void_pool: u64,
    pub void_total_basis: u64,
    pub timestamp: i64,
}

/// Emitted when settled market proceeds, fees, and fallback proposer rewards are swept.
#[event]
pub struct MarketSwept {
    pub seq: u64,
    pub market_id: [u8; 32],
    pub market: Pubkey,
    pub to_vault: u64,
    pub net_fees: u64,
    pub proposer_reward: u64,
    pub timestamp: i64,
}

/// Emitted when a trader redeems winning shares (`Final`) or cost basis (`Void`).
#[event]
pub struct PositionRedeemed {
    pub seq: u64,
    pub market_id: [u8; 32],
    pub market: Pubkey,
    pub trader: Pubkey,
    pub payout: u64,
    pub is_void: bool,
    pub timestamp: i64,
}

/// Emitted when an individual market is paused (one-way for trading; 72h expiry).
#[event]
pub struct MarketPausedEvent {
    pub seq: u64,
    pub market_id: [u8; 32],
    pub market: Pubkey,
    pub pause_time: i64,
}

/// Emitted when global protocol Config pause is activated (max 72h auto-expiry).
#[event]
pub struct ProtocolPausedEvent {
    pub seq: u64,
    pub paused_at: i64,
}

/// Emitted when global protocol Config pause is explicitly cleared.
#[event]
pub struct ProtocolUnpausedEvent {
    pub seq: u64,
    pub timestamp: i64,
}

/// Emitted when protocol role pubkeys are rotated by Config.authority.
#[event]
pub struct RolesUpdatedEvent {
    pub seq: u64,
    pub authority: Pubkey,
    pub keeper: Pubkey,
    pub resolver: Pubkey,
    pub arbiter: Pubkey,
    pub guardian: Pubkey,
    pub timestamp: i64,
}

/// Emitted when configured Pyth price feed IDs (`BTC/USD`, `SOL/USD`) are updated by Config.authority.
#[event]
pub struct PriceFeedsUpdatedEvent {
    pub seq: u64,
    pub authority: Pubkey,
    pub pyth_btc_feed_id: [u8; 32],
    pub pyth_sol_feed_id: [u8; 32],
    pub timestamp: i64,
}
