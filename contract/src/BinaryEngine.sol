// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {EngineBase} from "./EngineBase.sol";
import {EngineErrors} from "./errors/EngineErrors.sol";
import {IAggregatorV3} from "./interfaces/IAggregatorV3.sol";
import {IBinaryEngine} from "./interfaces/IBinaryEngine.sol";
import {BinaryFpmmLib} from "./libraries/BinaryFpmmLib.sol";
import {BinaryTwapLib} from "./libraries/BinaryTwapLib.sol";
import {FeeMathLib} from "./libraries/FeeMathLib.sol";
import {MarketKeyLib} from "./libraries/MarketKeyLib.sol";
import {
    BinaryPool,
    BinaryPosition,
    BinaryTwap,
    MarketKey,
    MarketStatus,
    Resolution
} from "./types/MarketTypes.sol";

/// @title BinaryEngine
/// @notice V5.0 Immutable Singleton for BTC 1h/4h Chainlink price markets and binary trend markets.
/// @dev Scaffolding milestone: storage layout, immutables, and view layer are locked here;
///      full lifecycle/trading execution & 11-invariant suite follow in Prompt 04.
contract BinaryEngine is EngineBase, IBinaryEngine {
    address public immutable BTC_USD_FEED;
    uint8 public immutable FEED_DECIMALS;
    uint40 public immutable FEED_MAX_STALENESS;

    // ---- Single-Slot Packed Storage ----
    mapping(bytes32 => BinaryPool) internal _pools; // 1 slot per market
    mapping(bytes32 => BinaryTwap) internal _twaps; // 1 slot per market
    mapping(bytes32 => uint256[32]) internal _rings; // 32 slots (64 checkpoints, 2/slot)
    mapping(bytes32 => mapping(address => BinaryPosition)) internal _positions; // 1 slot per trader

    error NotImplementedYet();

    constructor(
        address usdt_,
        address adapterRegistry_,
        address btcUsdFeed_,
        uint40 feedMaxStaleness_,
        address governance_,
        address keeper_,
        address guardian_,
        address resolver_,
        address arbiter_,
        uint48 maxOutflowPerWindow_,
        uint48 maxSeedPerMarket_
    )
        EngineBase(
            usdt_,
            adapterRegistry_,
            governance_,
            keeper_,
            guardian_,
            resolver_,
            arbiter_,
            maxOutflowPerWindow_,
            maxSeedPerMarket_
        )
    {
        if (btcUsdFeed_ == address(0)) revert EngineErrors.ZeroAddress();
        BTC_USD_FEED = btcUsdFeed_;
        FEED_DECIMALS = IAggregatorV3(btcUsdFeed_).decimals();
        FEED_MAX_STALENESS = feedMaxStaleness_;
    }

    // ---- Views (Fresh-RPC /quote helpers) ----

    function getPool(MarketKey calldata key) external view returns (BinaryPool memory) {
        return _pools[MarketKeyLib.hash(key)];
    }

    function getTwap(MarketKey calldata key) external view returns (BinaryTwap memory) {
        return _twaps[MarketKeyLib.hash(key)];
    }

    function getPosition(MarketKey calldata key, address trader)
        external
        view
        returns (BinaryPosition memory)
    {
        return _positions[MarketKeyLib.hash(key)][trader];
    }

    function spotPrice0(MarketKey calldata key) external view returns (uint256) {
        BinaryPool memory p = _pools[MarketKeyLib.hash(key)];
        return BinaryFpmmLib.spotPrice0(p.reserve0, p.reserve1);
    }

    function twapPrice0(MarketKey calldata key) external view returns (uint256) {
        bytes32 id = MarketKeyLib.hash(key);
        BinaryPool memory p = _pools[id];
        BinaryTwap memory t = _twaps[id];
        if (p.status == uint8(MarketStatus.Void)) return uint256(t.cum0);
        uint256 spot = BinaryFpmmLib.spotPrice0(p.reserve0, p.reserve1);
        return BinaryTwapLib.computeTwap0(
            t,
            _rings[id],
            key.startTime,
            key.cutoffTime,
            p.pauseTime,
            key.twapWindow,
            key.initialProbBps[0],
            spot,
            block.timestamp
        );
    }

    function currentFeeBps(MarketKey calldata key) external view returns (uint256) {
        return FeeMathLib.feeBps(key.marketType, key.startTime, key.cutoffTime, block.timestamp);
    }

    function resolution(MarketKey calldata key) external view returns (Resolution memory) {
        return _resolutions[MarketKeyLib.hash(key)];
    }

    // ---- Skeletons (Implemented in Prompt 04) ----

    function buy(MarketKey calldata, uint8, uint48, uint40, uint40) external pure returns (uint40) {
        revert NotImplementedYet();
    }

    function sell(MarketKey calldata, uint8, uint40, uint48, uint40)
        external
        pure
        returns (uint48)
    {
        revert NotImplementedYet();
    }

    function redeem(MarketKey calldata) external pure returns (uint48) {
        revert NotImplementedYet();
    }

    function redeemVoid(MarketKey calldata) external pure returns (uint48) {
        revert NotImplementedYet();
    }

    function redeemBatch(MarketKey[] calldata) external pure returns (uint48) {
        revert NotImplementedYet();
    }

    function launchMarket(MarketKey calldata, uint80) external pure {
        revert NotImplementedYet();
    }

    function launchMarketBatch(MarketKey[] calldata, uint80[] calldata) external pure {
        revert NotImplementedYet();
    }

    function resolveAndSweep(MarketKey calldata, uint80) external pure {
        revert NotImplementedYet();
    }

    function batchResolveAndSweep(MarketKey[] calldata, uint80[] calldata) external pure {
        revert NotImplementedYet();
    }

    function pause(MarketKey calldata) external pure {
        revert NotImplementedYet();
    }

    function propose(MarketKey calldata, uint8) external pure {
        revert NotImplementedYet();
    }

    function dispute(MarketKey calldata) external pure {
        revert NotImplementedYet();
    }

    function arbitrate(MarketKey calldata, uint8) external pure {
        revert NotImplementedYet();
    }

    function finalizeAndSweep(MarketKey calldata) external pure {
        revert NotImplementedYet();
    }

    function voidIfStale(MarketKey calldata) external pure {
        revert NotImplementedYet();
    }

    function voidIfSourceTimeout(MarketKey calldata) external pure {
        revert NotImplementedYet();
    }

    function voidIfPauseExpired(MarketKey calldata) external pure {
        revert NotImplementedYet();
    }

    function voidIfArbiterTimeout(MarketKey calldata) external pure {
        revert NotImplementedYet();
    }
}
