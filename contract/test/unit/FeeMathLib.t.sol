// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {FeeMathLib} from "../../src/libraries/FeeMathLib.sol";
import {MarketConstants} from "../../src/types/MarketTypes.sol";

contract FeeMathLibTest is Test {
    function test_CeilDivGuaranteesNonZeroFeeOnDust() public pure {
        // 1 unit at 100 bps (1%) MUST round up to 1 unit, never 0
        assertEq(FeeMathLib.computeFee(1, 100), 1);
        assertEq(FeeMathLib.computeFee(99, 100), 1);
        assertEq(FeeMathLib.computeFee(100, 100), 1);
        assertEq(FeeMathLib.computeFee(101, 100), 2);
        assertEq(FeeMathLib.computeFee(1_000_000, 100), 10_000);
        assertEq(FeeMathLib.computeFee(1_000_000, 300), 30_000);
    }

    function test_OpeningFeeDecayOnPrice1h() public pure {
        uint40 start = 1_764_652_800;
        uint40 cutoff = start + 3300; // 55m

        assertEq(
            FeeMathLib.feeBps(MarketConstants.MARKET_TYPE_PRICE_BTC_1H, start, cutoff, start), 250
        );
        assertEq(
            FeeMathLib.feeBps(MarketConstants.MARKET_TYPE_PRICE_BTC_1H, start, cutoff, start + 60),
            175
        );
        assertEq(
            FeeMathLib.feeBps(MarketConstants.MARKET_TYPE_PRICE_BTC_1H, start, cutoff, start + 120),
            100
        );
    }

    function test_DynamicFeeRampWindows() public pure {
        uint40 start = 1_764_652_800;

        // 1h BTC: ramp over final 15m (900s)
        uint40 cutoff1h = start + 3300;
        assertEq(
            FeeMathLib.dynamicFeeBps(
                MarketConstants.MARKET_TYPE_PRICE_BTC_1H, cutoff1h, cutoff1h - 900
            ),
            100
        );
        assertEq(
            FeeMathLib.dynamicFeeBps(
                MarketConstants.MARKET_TYPE_PRICE_BTC_1H, cutoff1h, cutoff1h - 450
            ),
            200
        );
        assertEq(
            FeeMathLib.dynamicFeeBps(MarketConstants.MARKET_TYPE_PRICE_BTC_1H, cutoff1h, cutoff1h),
            300
        );

        // 4h BTC & Trend: ramp over final 30m (1800s); trend has 0 opening fee
        uint40 cutoff4h = start + 13_500;
        assertEq(
            FeeMathLib.feeBps(MarketConstants.MARKET_TYPE_TREND_BINARY, start, cutoff4h, start), 100
        );
        assertEq(
            FeeMathLib.dynamicFeeBps(
                MarketConstants.MARKET_TYPE_TREND_BINARY, cutoff4h, cutoff4h - 900
            ),
            200
        );
        assertEq(
            FeeMathLib.dynamicFeeBps(MarketConstants.MARKET_TYPE_TREND_BINARY, cutoff4h, cutoff4h),
            300
        );
    }

    function testFuzz_FeeAlwaysWithinBounds(uint8 marketType, uint40 nowTs) public pure {
        marketType = uint8(bound(marketType, 0, 2));
        uint40 start = 1_764_652_800;
        uint40 cutoff = start + 3300;
        nowTs = uint40(bound(nowTs, start, cutoff + 3600));

        uint256 bps = FeeMathLib.feeBps(marketType, start, cutoff, nowTs);
        assertGe(bps, MarketConstants.FEE_MIN_BPS);
        assertLe(bps, MarketConstants.FEE_MAX_BPS);
    }
}
