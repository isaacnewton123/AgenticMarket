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

    /// Create and seed a Price or Trend binary market from internal Vault liquidity.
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
}
