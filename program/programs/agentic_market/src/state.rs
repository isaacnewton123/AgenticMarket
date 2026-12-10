use anchor_lang::prelude::*;
use solana_sha256_hasher::hashv;

use crate::constants::{MAX_EVIDENCE_LEN, OUTCOME_NONE, PAUSE_EXPIRY, PRICE_RING_SIZE, UNIT};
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
    /// Enforce that a market is Active and within `[start_time, cutoff_time)` for buys.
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

    /// Enforce unstoppable sell exits: sells stay open in Active or Paused until cutoff_time.
    pub fn require_tradable_for_sell(
        &self,
        now: i64,
        start_time: i64,
        cutoff_time: i64,
    ) -> Result<()> {
        match self {
            MarketState::Active | MarketState::Paused => {
                require!(now >= start_time, ErrorCode::TradingNotStarted);
                require!(now < cutoff_time, ErrorCode::TradingClosed);
                Ok(())
            }
            _ => err!(ErrorCode::MarketNotActive),
        }
    }
}

/// Single verified Pyth oracle observation inside `PriceRing`.
#[derive(
    AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, PartialEq, Eq, Debug, Default,
)]
pub struct PriceCheckpoint {
    pub timestamp: i64,
    pub price: u64,
    pub expo: i32,
}

/// Keeper-written per-market 64-checkpoint Pyth price history buffer used to bracket market `end_time`.
#[account]
#[derive(InitSpace)]
pub struct PriceRing {
    pub market: Pubkey,
    pub config: Pubkey,
    pub feed_id: [u8; 32],
    pub head: u8,
    pub count: u8,
    pub last_timestamp: i64,
    pub bump: u8,
    pub checkpoints: [PriceCheckpoint; PRICE_RING_SIZE],
    pub _reserved: [u8; 32],
}

impl PriceRing {
    /// Append a verified Pyth checkpoint to the circular 64-entry ring buffer.
    pub fn push(&mut self, checkpoint: PriceCheckpoint) -> Result<()> {
        require!(
            checkpoint.timestamp > self.last_timestamp,
            ErrorCode::CheckpointNotNewer
        );
        let idx = (self.head as usize) % PRICE_RING_SIZE;
        self.checkpoints[idx] = checkpoint;
        self.head = u8::try_from((idx + 1) % PRICE_RING_SIZE)
            .map_err(|_| error!(ErrorCode::MathOverflow))?;
        if (self.count as usize) < PRICE_RING_SIZE {
            self.count = self.count.checked_add(1).ok_or(ErrorCode::MathOverflow)?;
        }
        self.last_timestamp = checkpoint.timestamp;
        Ok(())
    }

    /// Return the adjacent chronological pair `(prev, next)` bracketing `end_time`:
    /// `prev.timestamp <= end_time && next.timestamp > end_time`.
    pub fn find_bracketing(&self, end_time: i64) -> Option<(PriceCheckpoint, PriceCheckpoint)> {
        let count = (self.count as usize).min(PRICE_RING_SIZE);
        if count < 2 {
            return None;
        }
        let start = if count < PRICE_RING_SIZE {
            0usize
        } else {
            (self.head as usize) % PRICE_RING_SIZE
        };
        for offset in 0..(count - 1) {
            let prev = self.checkpoints[(start + offset) % PRICE_RING_SIZE];
            let next = self.checkpoints[(start + offset + 1) % PRICE_RING_SIZE];
            if prev.timestamp <= end_time && next.timestamp > end_time {
                return Some((prev, next));
            }
        }
        None
    }
}

/// Singleton protocol configuration, role pubkeys, and internal solvency ledgers.
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub authority: Pubkey,
    pub keeper: Pubkey,
    pub resolver: Pubkey,
    pub arbiter: Pubkey,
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
    pub price_heartbeat_secs: u64,
    pub max_conf_bps: u16,
    pub paused: bool,
    pub paused_at: i64,
    pub bump: u8,
    pub vault_bump: u8,
    pub event_seq: u64,
    pub guardian: Pubkey,
    pub pyth_sol_feed_id: [u8; 32],
}

impl Config {
    /// Check whether a non-zero 32-byte Pyth feed ID is enabled for price markets.
    pub fn allows_feed_id(&self, feed_id: &[u8; 32]) -> bool {
        if *feed_id == [0u8; 32] {
            return false;
        }
        *feed_id == self.pyth_btc_feed_id
            || (self.pyth_sol_feed_id != [0u8; 32] && *feed_id == self.pyth_sol_feed_id)
    }
    /// Increment and return the monotonic event sequence counter.
    pub fn next_seq(&mut self) -> Result<u64> {
        let next = self
            .event_seq
            .checked_add(1)
            .ok_or(ErrorCode::MathOverflow)?;
        self.event_seq = next;
        Ok(next)
    }

    /// Global protocol pause automatically expires after `PAUSE_EXPIRY` (72 hours).
    pub fn is_globally_paused(&self, now: i64) -> bool {
        self.paused && now < self.paused_at.saturating_add(PAUSE_EXPIRY)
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
    pub total_net_cost_basis: u64,
    pub void_pool: u64,
    pub void_total_basis: u64,
    pub start_price: u64,
    pub start_price_expo: i32,
    pub end_price: u64,
    pub twap_cum_up: u128,
    pub twap_last_ts: i64,
    pub frozen_twap_up: u64,
    pub pause_time: i64,
    pub proposed_outcome: u8,
    pub resolved_outcome: u8,
    pub proposer: Pubkey,
    pub disputer: Pubkey,
    pub arbiter: Pubkey,
    pub proposed_at: i64,
    pub dispute_deadline: i64,
    pub dispute_time: i64,
    pub proposal_bond: u64,
    pub dispute_bond: u64,
    pub is_fallback_proposal: bool,
    pub is_rapid_void: bool,
    pub arbitrated: bool,
    pub swept: bool,
    pub bump: u8,
    pub feed_id: [u8; 32],
    pub _reserved: [u8; 32],
    #[max_len(64)]
    pub evidence_hash: String,
    #[max_len(64)]
    pub counter_evidence_hash: String,
}

impl Market {
    /// Resolve the Pyth feed ID bound to this price market (defaulting zeroed legacy bytes to BTC).
    pub fn expected_feed_id(&self, config: &Config) -> [u8; 32] {
        if self.feed_id == [0u8; 32] {
            config.pyth_btc_feed_id
        } else {
            self.feed_id
        }
    }
    /// Enforce complete-set conservation across pool reserves, vault inventory, and trader shares
    /// prior to final settlement sweep (`!self.swept`).
    pub fn assert_invariants(&self) -> Result<()> {
        if self.swept {
            return Ok(());
        }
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

    /// Check that an IPFS CID / evidence hash string is non-empty and within `MAX_EVIDENCE_LEN`.
    pub fn validate_evidence(evidence: &str) -> Result<()> {
        require!(
            !evidence.is_empty() && evidence.len() <= MAX_EVIDENCE_LEN,
            ErrorCode::InvalidEvidenceHash
        );
        Ok(())
    }

    /// Return default resolution unset byte constant.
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

/// Initialization parameters for the protocol singleton Config and PriceRing.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct InitializeParams {
    pub keeper: Pubkey,
    pub resolver: Pubkey,
    pub arbiter: Pubkey,
    pub pyth_btc_feed_id: [u8; 32],
    pub max_outflow_per_window: u64,
    pub max_seed_per_market: u64,
    pub feed_max_staleness: u64,
    pub price_heartbeat_secs: u64,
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
