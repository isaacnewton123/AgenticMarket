// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title MarketTypes
/// @notice Canonical V5.0 structs, enums, and locked constants for Agentic Market.
/// @dev Every hot-path struct is explicitly packed to fit in a single 256-bit EVM storage slot.

library MarketConstants {
    // ---- Units & Scaling ----
    uint48 internal constant UNIT = 1_000_000; // 1 USDT in 6-decimal internal units
    uint256 internal constant WEI_PER_UNIT = 1e12; // 18-dec USDT BEP-20 boundary factor
    uint256 internal constant PRICE_SCALE = 1e9; // Fixed-point scale for prices & TWAPs
    uint256 internal constant BPS = 10_000;

    // ---- Market Types ----
    uint8 internal constant MARKET_TYPE_PRICE_BTC_1H = 0;
    uint8 internal constant MARKET_TYPE_PRICE_BTC_4H = 1;
    uint8 internal constant MARKET_TYPE_TREND_BINARY = 2;
    uint8 internal constant MARKET_TYPE_TREND_MULTI = 3;

    // ---- Sentinels & Outcome Bounds ----
    uint8 internal constant OUTCOME_UP = 0;
    uint8 internal constant OUTCOME_DOWN = 1;
    uint8 internal constant VOID_OUTCOME = 255;
    uint8 internal constant MAX_OUTCOMES = 5;

    // ---- Trade & Position Bounds (OD-5) ----
    uint48 internal constant MIN_TRADE_AMOUNT = 1_000_000; // 1 USDT
    uint256 internal constant MAX_POSITION_MULT_BPS = 15_000; // 1.5x seed
    uint40 internal constant HARD_MAX_POSITION = 500_000_000; // 500 USDT

    // ---- Seeding Bounds (OD-6) ----
    uint48 internal constant MIN_SEED = 30_000_000; // 30 USDT lean seed
    uint48 internal constant DEEP_SEED_THRESHOLD = 100_000_000; // 100 USDT
    uint48 internal constant R_MIN = 5_000_000; // 5 USDT min reserve per outcome
    uint16 internal constant LEAN_MIN_PROB_BPS = 1500; // 15%
    uint16 internal constant LEAN_MAX_PROB_BPS = 8500; // 85%
    uint16 internal constant DEEP_MIN_PROB_BPS = 1000; // 10%
    uint16 internal constant DEEP_MAX_PROB_BPS = 9000; // 90%

    // ---- Fees (OD-3) ----
    uint256 internal constant FEE_MIN_BPS = 100; // 1.00%
    uint256 internal constant FEE_MAX_BPS = 300; // 3.00%
    uint256 internal constant OPENING_FEE_START_BPS = 250; // 2.50%
    uint256 internal constant OPENING_FEE_DURATION = 120; // 2 minutes
    uint256 internal constant DYNAMIC_RAMP_1H = 900; // final 15 minutes
    uint256 internal constant DYNAMIC_RAMP_4H_AND_TREND = 1800; // final 30 minutes

    // ---- TWAP Ring Buffer (OD-8) ----
    uint32 internal constant CHECKPOINT_INTERVAL = 120; // 2 minutes
    uint8 internal constant RING_SIZE = 64; // 64 checkpoints (32 packed slots in BinaryEngine)
    uint32 internal constant MIN_TWAP_WINDOW = 600; // 10 minutes
    uint32 internal constant MAX_TWAP_WINDOW = 7200; // 2 hours

    // ---- Schedules & Timeouts (OD-2, OD-8, OD-9) ----
    uint40 internal constant PERIOD_1H = 3600;
    uint40 internal constant PERIOD_4H = 14_400;
    uint40 internal constant MAX_MARKET_DURATION = 365 days;
    uint32 internal constant MIN_DISPUTE_WINDOW = 6 hours;
    uint32 internal constant MAX_DISPUTE_WINDOW = 72 hours;
    uint32 internal constant RAPID_VOID_WINDOW = 6 hours;
    uint32 internal constant MIN_SOURCE_TIMEOUT = 12 hours;
    uint32 internal constant MAX_SOURCE_TIMEOUT = 7 days;
    uint40 internal constant PAUSE_EXPIRY = 72 hours;
    uint40 internal constant ARBITER_TIMEOUT = 7 days;
    uint40 internal constant LEAK_WINDOW = 7 days;

    // ---- Bonds & Rewards (OD-7) ----
    uint256 internal constant BOND_BPS = 100; // 1%
    uint48 internal constant BOND_FLOOR = 10_000_000; // 10 USDT
    uint48 internal constant BOND_CAP = 250_000_000; // 250 USDT
    uint48 internal constant PROPOSER_REWARD_TARGET = 2_000_000; // 2 USDT

    // ---- Pool Flags ----
    uint8 internal constant FLAG_SWEPT = 1 << 0;
    uint8 internal constant FLAG_RAPID_VOID = 1 << 1;
    uint8 internal constant FLAG_FALLBACK_PROPOSAL = 1 << 2;

    // ---- Fallback Proposal Delay ----
    uint40 internal constant FALLBACK_PROPOSE_DELAY = 12 hours;
    uint256 internal constant FALLBACK_REWARD_BPS = 500; // 5% of feeAcc
}

/// @notice Lifecycle states of a market. TradingClosed is virtual (Active && now >= cutoffTime).
enum MarketStatus {
    None,
    Active,
    Paused,
    Proposed,
    Disputed,
    Final,
    Void
}

/// @notice Reason code emitted in `MarketVoided`.
enum VoidReason {
    Proposal,
    Arbiter,
    StaleFeed,
    SourceTimeout,
    PauseExpired,
    ArbiterTimeout
}

/// @notice Commit-to-ID canonical market key. Never stored on-chain; hashed into `marketId`.
struct MarketKey {
    uint8 marketType;
    uint8 outcomeCount;
    uint40 startTime;
    uint40 cutoffTime;
    uint40 estimatedEndTime;
    uint32 disputeWindow;
    uint32 sourceTimeout;
    uint32 twapWindow;
    uint48 seed;
    uint40 maxPosition;
    uint16[5] initialProbBps;
    uint256 startPrice;
    bytes32 rulesHash;
}

/// @notice HOT — exactly 1 storage slot (256 bits) for BinaryEngine pool state.
struct BinaryPool {
    uint48 reserve0; // bits 0..47
    uint48 reserve1; // bits 48..95
    uint48 collateral; // bits 96..143
    uint48 feeAcc; // bits 144..191
    uint40 pauseTime; // bits 192..231
    uint8 status; // bits 232..239
    uint8 flags; // bits 240..247
    uint8 outcome; // bits 248..255
}

/// @notice HOT — exactly 1 storage slot (256 bits) for BinaryEngine TWAP header & vault shares.
struct BinaryTwap {
    uint96 cum0; // bits 0..95 (overwritten with frozen TWAP0 on Void)
    uint32 lastUpdateOff; // bits 96..127 (offset from key.startTime)
    uint32 lastCkptOff; // bits 128..159 (offset of newest checkpoint)
    uint8 ringHead; // bits 160..167 (next write index 0..63)
    uint8 ringCount; // bits 168..175 (saturates at 64)
    uint40 vaultShares0; // bits 176..215 (immutable after launch)
    uint40 vaultShares1; // bits 216..255 (immutable after launch)
}

/// @notice HOT — exactly 1 storage slot (120 bits used) for a trader's binary position.
struct BinaryPosition {
    uint40 shares0; // bits 0..39
    uint40 shares1; // bits 40..79
    uint40 netCostBasis; // bits 80..119 (saturating)
}

/// @notice HOT — exactly 1 storage slot (232 bits used) for Vault float & O(1) Leaky Bucket.
struct VaultState {
    uint48 vaultBalance; // bits 0..47
    uint48 bucketLevel; // bits 48..95
    uint40 lastLeakTime; // bits 96..135
    uint48 maxOutflowPerWindow; // bits 136..183
    uint48 maxSeedPerMarket; // bits 184..231
}

/// @notice HOT — exactly 1 storage slot (96 bits used) for V1 Resolver/Disputer bond ledger.
struct BondAccount {
    uint48 bondFree; // bits 0..47
    uint48 bondLocked; // bits 48..95
}

/// @notice COLD — exactly 1 storage slot (256 bits) for trend market proposal state.
struct Resolution {
    address proposer; // bits 0..159
    uint8 proposedOutcome; // bits 160..167
    uint40 proposalTime; // bits 168..207
    uint48 bond; // bits 208..255
}

/// @notice COLD — exactly 1 storage slot (208 bits used) for single-round dispute state.
struct Dispute {
    address disputer; // bits 0..159
    uint40 disputeTime; // bits 160..199
    uint8 ruling; // bits 200..207
}
