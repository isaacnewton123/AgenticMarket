pub mod constants;
pub mod error;
pub mod events;
pub mod instructions;
pub mod math;
pub mod pyth;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use events::*;
pub use instructions::*;
pub use state::*;

declare_id!("6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP");

#[program]
pub mod agentic_market {
    use super::*;

    /// Initialize singleton protocol Config and PDA-owned SPL USDC vault.
    pub fn initialize(ctx: Context<Initialize>, params: InitializeParams) -> Result<()> {
        crate::instructions::initialize::handle_initialize(ctx, params)
    }

    /// Deposit SPL USDC into Vault and credit Config.vault_balance.
    pub fn fund_vault(ctx: Context<FundVault>, amount: u64) -> Result<()> {
        crate::instructions::fund_vault::handle_fund_vault(ctx, amount)
    }

    /// Create and seed a Price or Trend binary market (plus its per-market PriceRing) from Vault liquidity.
    pub fn create_market(ctx: Context<CreateMarket>, params: CreateMarketParams) -> Result<()> {
        crate::instructions::create_market::handle_create_market(ctx, params)
    }

    /// Buy outcome shares (0 = UP, 1 = DOWN) with open Solana wallet access (no Agent Gate).
    pub fn buy(
        ctx: Context<Buy>,
        outcome: u8,
        collateral_in: u64,
        min_shares_out: u64,
    ) -> Result<()> {
        crate::instructions::buy::handle_buy(ctx, outcome, collateral_in, min_shares_out)
    }

    /// Sell outcome shares back to the FPMM pool (full exits exempt from min trade).
    pub fn sell(
        ctx: Context<Sell>,
        outcome: u8,
        shares_in: u64,
        min_collateral_out: u64,
    ) -> Result<()> {
        crate::instructions::sell::handle_sell(ctx, outcome, shares_in, min_collateral_out)
    }

    /// Keeper-only: record a verified Pyth price checkpoint into a market's 64-entry PriceRing.
    pub fn post_price_checkpoint(ctx: Context<PostPriceCheckpoint>) -> Result<()> {
        crate::instructions::post_price_checkpoint::handle_post_price_checkpoint(ctx)
    }

    /// Permissionless explicit transition Active -> Closed once cutoff_time has passed.
    pub fn close_trading(ctx: Context<CloseTrading>) -> Result<()> {
        crate::instructions::close_trading::handle_close_trading(ctx)
    }

    /// Propose an outcome (0/1) or VOID (2) backed by IPFS evidence and Proposal Bond.
    pub fn propose_outcome(
        ctx: Context<ProposeOutcome>,
        outcome: u8,
        evidence_hash: String,
    ) -> Result<()> {
        crate::instructions::propose_outcome::handle_propose_outcome(ctx, outcome, evidence_hash)
    }

    /// Single-round challenge posting an equal Dispute Bond + counter-evidence CID.
    pub fn dispute(ctx: Context<Dispute>, counter_evidence_hash: String) -> Result<()> {
        crate::instructions::dispute::handle_dispute(ctx, counter_evidence_hash)
    }

    /// Arbiter-only ruling on a Disputed market with 50/50 loser bond slash (or mutual refund).
    pub fn arbitrate(
        ctx: Context<Arbitrate>,
        ruling_outcome: u8,
        refund_both_bonds: bool,
    ) -> Result<()> {
        crate::instructions::arbitrate::handle_arbitrate(ctx, ruling_outcome, refund_both_bonds)
    }

    /// Permissionless finalization & sweep: post-dispute window, post-arbitration,
    /// 7-day arbiter dead-man switch -> Void, or 72-hour pause auto-expiry -> Void.
    pub fn finalize_and_sweep(ctx: Context<FinalizeAndSweep>) -> Result<()> {
        crate::instructions::finalize_and_sweep::handle_finalize_and_sweep(ctx)
    }

    /// Unstoppable Final market redemption: burn position shares and pay winners 1:1 USDC.
    pub fn redeem(ctx: Context<Redeem>) -> Result<()> {
        crate::instructions::redeem::handle_redeem(ctx)
    }

    /// Unstoppable Void market redemption: refund trader cost basis with zero fees.
    pub fn redeem_void(ctx: Context<RedeemVoid>) -> Result<()> {
        crate::instructions::redeem_void::handle_redeem_void(ctx)
    }

    /// Authority-only pause on a specific Active market (one-way, 72h max) or global Config.
    pub fn pause(ctx: Context<Pause>) -> Result<()> {
        crate::instructions::pause::handle_pause(ctx)
    }

    /// Authority-only global Config unpause (per-market pauses remain strictly one-way).
    pub fn unpause(ctx: Context<Unpause>) -> Result<()> {
        crate::instructions::pause::handle_unpause(ctx)
    }

    /// Authority-only role rotation across keeper, resolver, arbiter, and guardian keys.
    pub fn update_roles(ctx: Context<UpdateRoles>, params: UpdateRolesParams) -> Result<()> {
        crate::instructions::update_roles::handle_update_roles(ctx, params)
    }

    /// Authority-only update of configured Pyth price feed IDs (`BTC/USD`, `SOL/USD`).
    pub fn update_price_feeds(
        ctx: Context<UpdatePriceFeeds>,
        params: UpdatePriceFeedsParams,
    ) -> Result<()> {
        crate::instructions::update_price_feeds::handle_update_price_feeds(ctx, params)
    }
}
