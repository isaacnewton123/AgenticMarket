// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {EngineErrors} from "../errors/EngineErrors.sol";
import {MarketConstants, MarketKey} from "../types/MarketTypes.sol";

/// @title MarketKeyLib
/// @notice Commit-to-ID hashing and static launch-time validation for `MarketKey`.
library MarketKeyLib {
    /// @notice Computes the canonical `marketId` from a `MarketKey`.
    function hash(MarketKey calldata key) internal pure returns (bytes32) {
        return keccak256(abi.encode(key));
    }

    /// @notice Computes the canonical `marketId` from a memory `MarketKey` (for tests/scripts).
    function hashMemory(MarketKey memory key) internal pure returns (bytes32) {
        return keccak256(abi.encode(key));
    }

    /// @notice Validates static `MarketKey` fields for `BinaryEngine` launch.
    function validateBinary(MarketKey calldata key, uint48 maxSeedPerMarket, uint256 nowTs)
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

        uint40 tradeDuration = key.cutoffTime - key.startTime;
        if (tradeDuration > MarketConstants.MAX_MARKET_DURATION) {
            revert EngineErrors.InvalidTimestamps();
        }

        bool isPrice = key.marketType <= MarketConstants.MARKET_TYPE_PRICE_BTC_4H;
        if (isPrice) {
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
        if (key.maxPosition < MarketConstants.MIN_TRADE_AMOUNT || key.maxPosition > maxAllowedPos) {
            revert EngineErrors.InvalidMaxPosition();
        }

        // Validate probability vector: sum == 10_000, unused tail == 0, adaptive depth bounds
        if (
            uint256(key.initialProbBps[0]) + uint256(key.initialProbBps[1]) != MarketConstants.BPS
                || key.initialProbBps[2] != 0 || key.initialProbBps[3] != 0
                || key.initialProbBps[4] != 0
        ) {
            revert EngineErrors.InvalidSeedDistribution();
        }

        uint16 minProb = key.seed >= MarketConstants.DEEP_SEED_THRESHOLD
            ? MarketConstants.DEEP_MIN_PROB_BPS
            : MarketConstants.LEAN_MIN_PROB_BPS;
        uint16 maxProb = key.seed >= MarketConstants.DEEP_SEED_THRESHOLD
            ? MarketConstants.DEEP_MAX_PROB_BPS
            : MarketConstants.LEAN_MAX_PROB_BPS;

        uint16 p0 = key.initialProbBps[0];
        uint16 p1 = key.initialProbBps[1];
        if (p0 < minProb || p0 > maxProb || p1 < minProb || p1 > maxProb) {
            revert EngineErrors.InvalidSeedDistribution();
        }
    }
}
