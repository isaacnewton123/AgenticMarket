// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title EngineErrors
/// @notice Custom errors shared across Agentic Market V5.0 contracts. Zero revert strings.
library EngineErrors {
    // ---- Key & Lifecycle ----
    error MarketNotInitialized(bytes32 marketId);
    error MarketAlreadyExists(bytes32 marketId);
    error InvalidMarketType();
    error InvalidOutcomeCount();
    error InvalidTimestamps();
    error InvalidPriceSchedule();
    error InvalidTrendParams();
    error InvalidTwapWindow();
    error InvalidSourceTimeout();
    error InvalidSeed();
    error InvalidMaxPosition();
    error InvalidSeedDistribution();
    error MarketNotActive(uint8 status);
    error TradingClosed();
    error TradingNotStarted();
    error MarketNotSettled(bytes32 marketId);
    error InvalidOutcome(uint8 outcome);
    error LengthMismatch();

    // ---- Trading ----
    error DeadlineExpired();
    error BelowMinTradeAmount(uint48 amount);
    error MaxPositionExceeded(uint256 newBasis, uint40 cap);
    error SlippageExceeded(uint256 actualOut, uint256 minOut);
    error InsufficientShares();
    error NotVerifiedAgent(address account);
    error Overflow();

    // ---- Vault, Leaky Bucket & Bonds ----
    error InsufficientVault();
    error OutflowLimitExceeded(uint48 requested, uint48 available);
    error InsufficientBond(uint48 required, uint48 available);
    error ZeroAmount();

    // ---- Resolution & Disputes ----
    error NotYetResolvable();
    error ProposalWindowClosed();
    error AlreadyProposed();
    error AlreadyDisputed();
    error DisputeWindowOpen();
    error DisputeWindowClosed();
    error TimeoutNotReached();
    error NotDisputed();

    // ---- Chainlink ----
    error InvalidStartRound();
    error StartPriceMismatch();
    error StaleFeed();
    error RoundNotBracketing();
    error InvalidAnswer();
    error InvalidCollateralDecimals();

    // ---- Access Control & Registry ----
    error Unauthorized(bytes32 role);
    error ZeroAddress();
    error MaxAdaptersReached();
    error ChangeNotScheduled();
    error ChangeAlreadyScheduled();
    error TimelockNotElapsed(uint40 readyAt);
    error AdapterStateUnchanged();
}
