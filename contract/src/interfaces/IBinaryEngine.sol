// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {
    BinaryPool,
    BinaryPosition,
    BinaryTwap,
    BondAccount,
    Dispute,
    MarketKey,
    Resolution,
    VaultState
} from "../types/MarketTypes.sol";

/// @title IEngineBase
/// @notice Shared Vault and Bond ledger interface inherited by EngineBase and Engine interfaces.
interface IEngineBase {
    function depositBond(uint48 amount) external;
    function withdrawBond(uint48 amount) external;
    function fundVault(uint48 amount) external;
    function withdrawVault(address to, uint48 amount) external;
    function vaultState() external view returns (VaultState memory);
    function bondAccount(address account) external view returns (BondAccount memory);
}

/// @title IBinaryEngine
/// @notice External interface for the V5.0 immutable BinaryEngine singleton (V1 direct USDT settlement).
interface IBinaryEngine is IEngineBase {
    // ---- Events ----
    event MarketCreated(bytes32 indexed marketId, uint8 indexed marketType, MarketKey key);
    event Trade(
        bytes32 indexed marketId,
        address indexed trader,
        uint8 outcome,
        bool isBuy,
        uint48 collateral,
        uint40 shares,
        uint48 fee,
        uint256 price0After
    );
    event MarketPaused(bytes32 indexed marketId, uint40 pauseTime);
    event OutcomeProposed(
        bytes32 indexed marketId,
        address indexed proposer,
        uint8 outcome,
        uint48 bond,
        uint40 disputeDeadline,
        bool isFallback,
        bytes32 evidenceHash
    );
    event OutcomeDisputed(
        bytes32 indexed marketId, address indexed disputer, uint48 bond, bytes32 counterEvidenceHash
    );
    event Arbitrated(
        bytes32 indexed marketId, uint8 ruling, bool refundBothBonds, bytes32 rulingHash
    );
    event MarketFinalized(bytes32 indexed marketId, uint8 outcome, uint256 endPrice);
    event MarketVoided(bytes32 indexed marketId, uint8 reason, uint256 frozenTwap0);
    event Swept(bytes32 indexed marketId, uint48 toVault, uint48 fees, uint48 proposerReward);
    event Redeemed(bytes32 indexed marketId, address indexed trader, uint48 payout, bool isVoid);
    event BondSettled(
        bytes32 indexed marketId,
        address indexed winner,
        address indexed loser,
        uint48 amount,
        uint48 vaultSlash
    );

    // ---- Market Launch (Single & Batch) ----
    function launchPriceMarket(MarketKey calldata key) external;
    function launchPriceMarketBatch(MarketKey[] calldata keys) external;
    function launchTrendMarket(MarketKey calldata key) external;
    function launchTrendMarketBatch(MarketKey[] calldata keys) external;

    // ---- Trading (V1 direct wallet USDT) ----
    function buy(
        MarketKey calldata key,
        uint8 outcome,
        uint48 collateralIn,
        uint40 minSharesOut,
        uint40 deadline
    ) external returns (uint40 sharesOut);

    function sell(
        MarketKey calldata key,
        uint8 outcome,
        uint40 sharesIn,
        uint48 minCollateralOut,
        uint40 deadline
    ) external returns (uint48 collateralOut);

    // ---- Price Market Resolution (Permissionless 2-call Chainlink) ----
    function resolvePriceMarketAndSweep(MarketKey calldata key, uint80 roundId, bool isRollover)
        external;
    function batchResolvePriceMarketAndSweep(
        MarketKey[] calldata keys,
        uint80[] calldata roundIds,
        bool[] calldata isRollovers
    ) external;
    function voidIfStale(MarketKey calldata key) external;

    // ---- Trend Resolution, Rapid Void, Dispute & Liveness ----
    function pause(MarketKey calldata key) external;
    function propose(MarketKey calldata key, uint8 proposedOutcome, bytes32 evidenceHash) external;
    function dispute(MarketKey calldata key, bytes32 counterEvidenceHash) external;
    function finalizeAndSweep(MarketKey calldata key) external;
    function arbitrateAndSweep(
        MarketKey calldata key,
        uint8 rulingOutcome,
        bool refundBothBonds,
        bytes32 rulingHash
    ) external;
    function voidIfSourceTimeout(MarketKey calldata key) external;
    function voidIfPauseExpired(MarketKey calldata key) external;
    function voidIfArbiterTimeout(MarketKey calldata key) external;
    function sweep(MarketKey calldata key) external;

    // ---- Unstoppable Redemptions (Exit paths: zero AdapterRegistry calls) ----
    function redeem(MarketKey calldata key) external returns (uint48 payout);
    function redeemVoid(MarketKey calldata key) external returns (uint48 payout);
    function redeemBatch(MarketKey[] calldata keys) external returns (uint48 totalPayout);

    // ---- Views (Fresh-RPC /quote helpers) ----
    function getPool(MarketKey calldata key) external view returns (BinaryPool memory);
    function getTwap(MarketKey calldata key) external view returns (BinaryTwap memory);
    function getPosition(MarketKey calldata key, address trader)
        external
        view
        returns (BinaryPosition memory);
    function spotPrice0(MarketKey calldata key) external view returns (uint256);
    function twapPrice0(MarketKey calldata key) external view returns (uint256);
    function currentFeeBps(MarketKey calldata key) external view returns (uint256);
    function resolution(MarketKey calldata key) external view returns (Resolution memory);
    function disputeInfo(MarketKey calldata key) external view returns (Dispute memory);
}
