// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {EngineErrors} from "../../src/errors/EngineErrors.sol";
import {BinaryFpmmLib} from "../../src/libraries/BinaryFpmmLib.sol";
import {MarketConstants} from "../../src/types/MarketTypes.sol";

contract BinaryFpmmHarness {
    function calcSeed(uint48 seed, uint16 p0, uint16 p1)
        external
        pure
        returns (uint48, uint48, uint40, uint40)
    {
        return BinaryFpmmLib.calcSeed(seed, p0, p1);
    }

    function calcBuy(uint48 r0, uint48 r1, uint8 outcome, uint48 netIn)
        external
        pure
        returns (uint40, uint48, uint48)
    {
        return BinaryFpmmLib.calcBuy(r0, r1, outcome, netIn);
    }

    function calcSell(uint48 r0, uint48 r1, uint8 outcome, uint40 sharesIn)
        external
        pure
        returns (uint48, uint48, uint48)
    {
        return BinaryFpmmLib.calcSell(r0, r1, outcome, sharesIn);
    }
}

contract BinaryFpmmLibTest is Test {
    BinaryFpmmHarness internal harness;

    function setUp() public {
        harness = new BinaryFpmmHarness();
    }

    function test_SeedBalancedAndUnbalanced() public view {
        (uint48 r0, uint48 r1, uint40 v0, uint40 v1) = harness.calcSeed(30_000_000, 5000, 5000);
        assertEq(r0, 30_000_000);
        assertEq(r1, 30_000_000);
        assertEq(v0, 0);
        assertEq(v1, 0);

        // 85% / 15% on 30 USDT lean seed -> r0 = floor(30 * 1500 / 8500) = 5.294117 >= 5 USDT
        (r0, r1, v0, v1) = harness.calcSeed(30_000_000, 8500, 1500);
        assertGe(r0, MarketConstants.R_MIN);
        assertEq(r1, 30_000_000);
        assertEq(uint48(r0) + uint48(v0), 30_000_000);
        assertEq(uint48(r1) + uint48(v1), 30_000_000);
    }

    function test_SeedRevertsBelowRMin() public {
        // 90% / 10% on 30 USDT -> r0 = 3.33 USDT < R_MIN (5 USDT)
        vm.expectRevert(EngineErrors.InvalidSeedDistribution.selector);
        harness.calcSeed(30_000_000, 9000, 1000);
    }

    function testFuzz_BuyNeverDecreasesInvariantAndPreservesConservation(
        uint48 r0,
        uint48 r1,
        uint8 outcome,
        uint48 netIn
    ) public view {
        r0 = uint48(bound(r0, MarketConstants.R_MIN, 10_000_000_000)); // 5 .. 10k USDT
        r1 = uint48(bound(r1, MarketConstants.R_MIN, 10_000_000_000));
        outcome = uint8(bound(outcome, 0, 1));
        netIn = uint48(bound(netIn, 1, 100_000_000_000)); // up to 100k USDT

        (uint40 sharesOut, uint48 nr0, uint48 nr1) = harness.calcBuy(r0, r1, outcome, netIn);

        uint256 kBefore = uint256(r0) * uint256(r1);
        uint256 kAfter = uint256(nr0) * uint256(nr1);
        assertGe(kAfter, kBefore, "k decreased on buy");

        // Conservation: r_i' + sharesOut == r_i + netIn
        if (outcome == 0) {
            assertEq(uint256(nr0) + uint256(sharesOut), uint256(r0) + uint256(netIn));
            assertEq(uint256(nr1), uint256(r1) + uint256(netIn));
        } else {
            assertEq(uint256(nr1) + uint256(sharesOut), uint256(r1) + uint256(netIn));
            assertEq(uint256(nr0), uint256(r0) + uint256(netIn));
        }
    }

    function testFuzz_BuyThenSellRoundTripNeverDrainsPool(
        uint48 r0,
        uint48 r1,
        uint8 outcome,
        uint48 netIn
    ) public view {
        r0 = uint48(bound(r0, MarketConstants.R_MIN, 10_000_000_000));
        r1 = uint48(bound(r1, MarketConstants.R_MIN, 10_000_000_000));
        outcome = uint8(bound(outcome, 0, 1));
        netIn = uint48(bound(netIn, MarketConstants.MIN_TRADE_AMOUNT, 50_000_000_000));

        (uint40 sharesOut, uint48 midR0, uint48 midR1) = harness.calcBuy(r0, r1, outcome, netIn);
        vm.assume(sharesOut > 0);

        (uint48 grossOut, uint48 endR0, uint48 endR1) =
            harness.calcSell(midR0, midR1, outcome, sharesOut);

        assertLe(grossOut, netIn, "round-trip arbitrage extracted collateral");
        assertGe(uint256(endR0) * uint256(endR1), uint256(midR0) * uint256(midR1), "k decreased");
    }
}
