// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {EngineErrors} from "../errors/EngineErrors.sol";
import {MarketConstants, MarketKey} from "../types/MarketTypes.sol";

/// @title MarketKeyLib
/// @notice Commit-to-ID hashing and static launch-time validation for `MarketKey`.
library MarketKeyLib {
    bytes32 private constant MARKET_CREATED_TOPIC0 = keccak256(
        "MarketCreated(bytes32,uint8,(uint8,uint8,uint40,uint40,uint40,uint32,uint32,uint32,uint48,uint40,uint16[5],uint256,bytes32))"
    );

    /// @notice Computes the canonical `marketId` from a static `MarketKey` in calldata.
    /// @dev `MarketKey` has 17 static 32-byte words (0x220 bytes), byte-identical to `abi.encode(key)`.
    function hash(MarketKey calldata key) internal pure returns (bytes32 id) {
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            calldatacopy(ptr, key, 0x220)
            id := keccak256(ptr, 0x220)
        }
    }

    /// @notice Computes the canonical `marketId` from a memory `MarketKey` without ABI encoder bloat.
    function hashMemory(MarketKey memory key) internal pure returns (bytes32 id) {
        uint256 ptr = _packMemoryKey(key);
        assembly ("memory-safe") {
            id := keccak256(ptr, 0x220)
        }
    }

    /// @notice Emits `MarketCreated(id, key.marketType, key)` using direct memory layout (zero ABI encoder bloat).
    function emitMarketCreated(bytes32 id, MarketKey memory key) internal {
        bytes32 topic0 = MARKET_CREATED_TOPIC0;
        uint8 mType = key.marketType;
        uint256 ptr = _packMemoryKey(key);
        assembly ("memory-safe") {
            log3(ptr, 0x220, topic0, id, mType)
        }
    }

    function _packMemoryKey(MarketKey memory key) private pure returns (uint256 dst) {
        assembly ("memory-safe") {
            dst := mload(0x40)
            for { let i := 0 } lt(i, 320) { i := add(i, 32) } {
                mstore(add(dst, i), mload(add(key, i)))
            }
            let arr := mload(add(key, 320))
            for { let i := 0 } lt(i, 160) { i := add(i, 32) } {
                mstore(add(dst, add(320, i)), mload(add(arr, i)))
            }
            mstore(add(dst, 480), mload(add(key, 352)))
            mstore(add(dst, 512), mload(add(key, 384)))
        }
    }

    /// @notice Validates static `MarketKey` fields for `BinaryEngine` launch.
    function validateBinary(MarketKey memory key, uint48 maxSeedPerMarket, uint256 nowTs)
        internal
        pure
    {
        if (key.marketType > MarketConstants.MARKET_TYPE_TREND_BINARY) {
            revert EngineErrors.InvalidMarketType();
        }
        if (key.outcomeCount != 2) revert EngineErrors.InvalidOutcomeCount();
        if (
            key.startTime == 0 || key.startTime > nowTs || key.cutoffTime <= key.startTime
                || key.estimatedEndTime < key.cutoffTime
        ) {
            revert EngineErrors.InvalidTimestamps();
        }

        unchecked {
            uint40 tradeDuration = key.cutoffTime - key.startTime;
            if (tradeDuration > MarketConstants.MAX_MARKET_DURATION) {
                revert EngineErrors.InvalidTimestamps();
            }

            if (key.marketType <= MarketConstants.MARKET_TYPE_PRICE_BTC_4H) {
                uint40 expectedPeriod = key.marketType == MarketConstants.MARKET_TYPE_PRICE_BTC_1H
                    ? MarketConstants.PERIOD_1H
                    : MarketConstants.PERIOD_4H;
                if (
                    key.estimatedEndTime - key.startTime != expectedPeriod
                        || key.startTime % expectedPeriod != 0 || key.disputeWindow != 0
                        || key.startPrice == 0
                ) {
                    revert EngineErrors.InvalidPriceSchedule();
                }
                if (key.initialProbBps[0] != 5000 || key.initialProbBps[1] != 5000) {
                    revert EngineErrors.InvalidSeedDistribution();
                }
            } else {
                if (
                    key.rulesHash == bytes32(0) || key.startPrice != 0
                        || key.disputeWindow < MarketConstants.MIN_DISPUTE_WINDOW
                        || key.disputeWindow > MarketConstants.MAX_DISPUTE_WINDOW
                ) {
                    revert EngineErrors.InvalidTrendParams();
                }
            }

            if (
                key.twapWindow < MarketConstants.MIN_TWAP_WINDOW
                    || key.twapWindow > MarketConstants.MAX_TWAP_WINDOW
                    || key.twapWindow > tradeDuration
            ) {
                revert EngineErrors.InvalidTwapWindow();
            }

            if (
                key.sourceTimeout < MarketConstants.MIN_SOURCE_TIMEOUT
                    || key.sourceTimeout > MarketConstants.MAX_SOURCE_TIMEOUT
            ) {
                revert EngineErrors.InvalidSourceTimeout();
            }

            if (
                key.seed < MarketConstants.MIN_SEED || key.seed > maxSeedPerMarket
                    || key.seed > type(uint40).max
            ) {
                revert EngineErrors.InvalidSeed();
            }

            uint256 maxAllowedPos =
                (uint256(key.seed) * MarketConstants.MAX_POSITION_MULT_BPS) / MarketConstants.BPS;
            if (maxAllowedPos > MarketConstants.HARD_MAX_POSITION) {
                maxAllowedPos = MarketConstants.HARD_MAX_POSITION;
            }
            if (
                key.maxPosition < MarketConstants.MIN_TRADE_AMOUNT
                    || key.maxPosition > maxAllowedPos
            ) {
                revert EngineErrors.InvalidMaxPosition();
            }

            uint16 p0 = key.initialProbBps[0];
            uint16 p1 = key.initialProbBps[1];
            if (
                uint256(p0) + uint256(p1) != MarketConstants.BPS || key.initialProbBps[2] != 0
                    || key.initialProbBps[3] != 0 || key.initialProbBps[4] != 0
            ) {
                revert EngineErrors.InvalidSeedDistribution();
            }

            uint16 minProb = key.seed >= MarketConstants.DEEP_SEED_THRESHOLD
                ? MarketConstants.DEEP_MIN_PROB_BPS
                : MarketConstants.LEAN_MIN_PROB_BPS;
            uint16 maxProb = key.seed >= MarketConstants.DEEP_SEED_THRESHOLD
                ? MarketConstants.DEEP_MAX_PROB_BPS
                : MarketConstants.LEAN_MAX_PROB_BPS;

            if (p0 < minProb || p0 > maxProb || p1 < minProb || p1 > maxProb) {
                revert EngineErrors.InvalidSeedDistribution();
            }
        }
    }
}
