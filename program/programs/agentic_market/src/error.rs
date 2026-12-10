use anchor_lang::prelude::*;

/// Custom program error codes for Agentic Market.
#[error_code]
pub enum ErrorCode {
    #[msg("Caller is not authorized to perform this action")]
    Unauthorized,

    #[msg("Protocol is paused for new market launches and buys")]
    ProtocolPaused,

    #[msg("USDC mint decimals must equal 6")]
    InvalidMintDecimals,

    #[msg("USDC mint carries an unsupported Token-2022 extension")]
    UnsupportedMintExtension,

    #[msg("Amount must be greater than zero")]
    ZeroAmount,

    #[msg("Source and destination token accounts must be distinct")]
    DuplicateTokenAccount,

    #[msg("Vault balance delta did not match the checked transfer amount")]
    TransferDeltaMismatch,

    #[msg("Provided market_id does not match hash of immutable market parameters")]
    InvalidMarketId,

    #[msg("Invalid configuration or market parameter")]
    InvalidMarketParams,

    #[msg("Invalid market timestamp ordering or schedule alignment")]
    InvalidTimestamps,

    #[msg("Market seed is below MIN_SEED")]
    InvalidSeed,

    #[msg("Market seed exceeds max_seed_per_market")]
    SeedExceedsMaxPerMarket,

    #[msg("Insufficient available vault balance to seed market")]
    InsufficientVaultBalance,

    #[msg("Rolling 7-day leaky bucket outflow cap exceeded")]
    LeakyBucketExceeded,

    #[msg("Initial probability violates seed-depth bounds")]
    InvalidInitialProbability,

    #[msg("Initial pool reserve falls below minimum R_MIN depth")]
    ReserveBelowMinimum,

    #[msg("Pyth price update account is required for price markets")]
    MissingPythFeed,

    #[msg("Pyth price update account owner does not match Pyth Receiver program")]
    InvalidPythOwner,

    #[msg("Pyth price update account data is malformed or wrong discriminator")]
    InvalidPythData,

    #[msg("Pyth price update is not fully Wormhole-verified")]
    PythNotFullyVerified,

    #[msg("Pyth feed_id does not match configured BTC/USD feed")]
    PythFeedMismatch,

    #[msg("Pyth price update exceeds maximum staleness")]
    PythPriceStale,

    #[msg("Pyth publish_time is unexpectedly in the future")]
    PythPriceInFuture,

    #[msg("Pyth price must be strictly positive with non-positive exponent")]
    PythInvalidPrice,

    #[msg("Pyth confidence interval exceeds maximum allowed ratio")]
    PythConfidenceTooWide,

    #[msg("Market is not in Active state")]
    MarketNotActive,

    #[msg("Market trading has not started yet")]
    TradingNotStarted,

    #[msg("Market trading cutoff has passed")]
    TradingClosed,

    #[msg("Trading cutoff timestamp has not been reached yet")]
    CutoffNotReached,

    #[msg("Outcome index is invalid for this instruction")]
    InvalidOutcome,

    #[msg("Trade amount is below the 1 USDC minimum")]
    BelowMinTradeAmount,

    #[msg("Trader net_cost_basis would exceed market max_position cap")]
    PositionCapExceeded,

    #[msg("Insufficient held shares on selected outcome side")]
    InsufficientShares,

    #[msg("Trade output falls below caller slippage limit")]
    SlippageExceeded,

    #[msg("Position account fields do not match expected market and trader")]
    InvalidPositionAccount,

    #[msg("Checked integer arithmetic overflow or underflow")]
    MathOverflow,

    #[msg("Vault token balance is below tracked internal protocol liabilities")]
    SolvencyInvariantViolated,

    #[msg("Market share conservation invariant violated")]
    MarketConservationViolated,

    #[msg("Evidence CID string must be non-empty and at most 64 bytes")]
    InvalidEvidenceHash,

    #[msg("Price checkpoint timestamp must be strictly newer than the last recorded checkpoint")]
    CheckpointNotNewer,

    #[msg("PriceRing feed_id does not match the configured Pyth feed")]
    PriceRingFeedMismatch,

    #[msg("No adjacent Pyth checkpoints in PriceRing bracket market.end_time")]
    PriceCheckpointNotBracketing,

    #[msg("Proposed outcome contradicts bracketing Pyth price comparison")]
    OutcomeMismatchWithOracle,

    #[msg("Market has not reached resolution time yet")]
    NotYetResolvable,

    #[msg("Market is not in Proposed state")]
    MarketNotProposed,

    #[msg("Market has already been disputed (only 1 dispute round permitted)")]
    AlreadyDisputed,

    #[msg("Market is not in Disputed state")]
    MarketNotDisputed,

    #[msg("Proposer cannot dispute their own proposal")]
    CannotDisputeOwnProposal,

    #[msg("Dispute window has already closed")]
    DisputeWindowClosed,

    #[msg("Dispute window is still open")]
    DisputeWindowOpen,

    #[msg("Disputed market has already been arbitrated")]
    AlreadyArbitrated,

    #[msg("Required permissionless timeout has not been reached yet")]
    TimeoutNotReached,

    #[msg("AMM pool odds lag too far behind live Pyth oracle price for in-the-money buy")]
    OraclePriceDivergence,

    #[msg("Market has not settled into expected Final or Void state")]
    MarketNotSettled,

    #[msg("Market proceeds have already been finalized and swept")]
    MarketAlreadySwept,

    #[msg("Required account for settlement payout was not provided")]
    MissingAccount,

    #[msg("Per-market pause is strictly one-way and cannot be unpaused")]
    PauseIsOneWay,

    #[msg("Protocol is not currently paused")]
    NotPaused,
}
