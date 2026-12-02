// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {MarketConstants} from "../types/MarketTypes.sol";

/// @title FeeMathLib
/// @notice Locked V1 (OD-3) symmetric dynamic fee ramp + price-market opening fee decay.
/// @dev All fee amounts use `ceilDiv` (`mulDivUp`) so dust trades can never be fee-free.
library FeeMathLib {
    /// @notice Returns the effective fee rate in basis points (`100..300`) at `nowTs`.
    function feeBps(uint8 marketType, uint40 startTime, uint40 cutoffTime, uint256 nowTs)
        internal
        pure
        returns (uint256)
    {
        uint256 dyn = dynamicFeeBps(marketType, cutoffTime, nowTs);
        uint256 open = openingFeeBps(marketType, startTime, nowTs);
        return dyn > open ? dyn : open;
    }

    /// @notice Symmetric linear ramp: 100 bps -> 300 bps over final 15m (1h BTC) or 30m (4h/trend).
    function dynamicFeeBps(uint8 marketType, uint40 cutoffTime, uint256 nowTs)
        internal
        pure
        returns (uint256)
    {
        unchecked {
            uint256 rampWindow = marketType == MarketConstants.MARKET_TYPE_PRICE_BTC_1H
                ? MarketConstants.DYNAMIC_RAMP_1H
                : MarketConstants.DYNAMIC_RAMP_4H_AND_TREND;

            uint256 cutoff = uint256(cutoffTime);
            if (nowTs >= cutoff) return MarketConstants.FEE_MAX_BPS;

            uint256 rampStart = cutoff > rampWindow ? cutoff - rampWindow : 0;
            if (nowTs <= rampStart) return MarketConstants.FEE_MIN_BPS;

            return MarketConstants.FEE_MIN_BPS
                + ((MarketConstants.FEE_MAX_BPS - MarketConstants.FEE_MIN_BPS)
                    * (nowTs - rampStart)) / rampWindow;
        }
    }

    /// @notice Opening fee for price markets only: 250 bps -> 100 bps linear decay over 120s.
    function openingFeeBps(uint8 marketType, uint40 startTime, uint256 nowTs)
        internal
        pure
        returns (uint256)
    {
        if (marketType > MarketConstants.MARKET_TYPE_PRICE_BTC_4H) return 0;

        unchecked {
            uint256 start = uint256(startTime);
            if (nowTs <= start) return MarketConstants.OPENING_FEE_START_BPS;

            uint256 elapsed = nowTs - start;
            if (elapsed >= MarketConstants.OPENING_FEE_DURATION) return 0;

            return MarketConstants.OPENING_FEE_START_BPS
                - ((MarketConstants.OPENING_FEE_START_BPS - MarketConstants.FEE_MIN_BPS) * elapsed)
                / MarketConstants.OPENING_FEE_DURATION;
        }
    }

    /// @notice Computes fee in 6-decimal units using strict ceiling division (`ceilDiv`).
    function computeFee(uint48 amount, uint256 bps) internal pure returns (uint48) {
        if (amount == 0 || bps == 0) return 0;
        return uint48(FixedPointMathLib.mulDivUp(uint256(amount), bps, MarketConstants.BPS));
    }
}
