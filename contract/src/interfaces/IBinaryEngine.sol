// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {
    BinaryPool,
    BinaryPosition,
    BinaryTwap,
    BondAccount,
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
    event MarketLaunched(bytes32 indexed marketId, uint8 indexed marketType, MarketKey key);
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
        uint40 disputeDeadline
    );
    event OutcomeDisputed(bytes32 indexed marketId, address indexed disputer, uint48 bond);
    event Arbitrated(bytes32 indexed marketId, uint8 ruling);
    event MarketFinalized(bytes32 indexed marketId, uint8 outcome, uint256 endPrice);
    event MarketVoided(bytes32 indexed marketId, uint8 reason, uint256 frozenTwap0);
    event Swept(bytes32 indexed marketId, uint48 toVault, uint48 fees, uint48 proposerReward);
    event Redeemed(bytes32 indexed marketId, address indexed trader, uint48 payout, bool isVoid);
    event BondDeposited(address indexed account, uint48 amount);
    event BondWithdrawn(address indexed account, uint48 amount);
    event BondSettled(
        bytes32 indexed marketId, address indexed winner, address indexed loser, uint48 amount
    );
    event VaultFunded(address indexed from, uint48 amount);
    event VaultWithdrawn(address indexed to, uint48 amount);
    event VaultLimitsUpdated(uint48 maxOutflowPerWindow, uint48 maxSeedPerMarket);
    event RoleUpdated(bytes32 indexed role, address indexed account);

    // ---- Trading (V1 direct wallet USDT) ----
    function buy(
        MarketKey calldata key,
        uint8 outcome,
        uint48 amountIn,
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

    // ---- Redemptions (Exit paths: zero AdapterRegistry calls) ----
    function redeem(MarketKey calldata key) external returns (uint48 payout);
    function redeemVoid(MarketKey calldata key) external returns (uint48 payout);
    function redeemBatch(MarketKey[] calldata keys) external returns (uint48 totalPayout);

    // ---- Market Lifecycle ----
    function launchMarket(MarketKey calldata key, uint80 startRoundId) external;
    function launchMarketBatch(MarketKey[] calldata keys, uint80[] calldata startRoundIds) external;
    function resolveAndSweep(MarketKey calldata key, uint80 endRoundId) external;
    function batchResolveAndSweep(MarketKey[] calldata keys, uint80[] calldata endRoundIds) external;

    function pause(MarketKey calldata key) external;
    function propose(MarketKey calldata key, uint8 outcome) external;
    function dispute(MarketKey calldata key) external;
    function arbitrate(MarketKey calldata key, uint8 ruling) external;
    function finalizeAndSweep(MarketKey calldata key) external;
    function voidIfStale(MarketKey calldata key) external;
    function voidIfSourceTimeout(MarketKey calldata key) external;
    function voidIfPauseExpired(MarketKey calldata key) external;
    function voidIfArbiterTimeout(MarketKey calldata key) external;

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
}
