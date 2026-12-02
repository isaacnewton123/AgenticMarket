// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {BinaryTwapLib} from "../../src/libraries/BinaryTwapLib.sol";
import {MarketKeyLib} from "../../src/libraries/MarketKeyLib.sol";
import {BinaryTwap, MarketConstants, MarketKey} from "../../src/types/MarketTypes.sol";

contract BinaryTwapLibTest is Test {
    BinaryTwap internal twap;
    uint256[32] internal ring;

    uint40 internal constant START = 1_764_652_800; // aligned to 4h / 1h
    uint40 internal constant CUTOFF = START + 3300; // 55m
    uint32 internal constant TWAP_WINDOW = 1800; // 30m

    function setUp() public {
        twap = BinaryTwapLib.init(ring, 0, 0);
    }

    function test_VirtualStopTimeFrozenSevenDaysAfterCutoff() public {
        // Trade at t+600s moving price from 0.50 -> 0.70, then idle until cutoff
        twap = BinaryTwapLib.update(twap, ring, START, CUTOFF, 500_000_000, START + 600);
        // Trade at t+2100s moving price from 0.70 -> 0.80
        twap = BinaryTwapLib.update(twap, ring, START, CUTOFF, 700_000_000, START + 2100);

        uint256 twapAtCutoff = BinaryTwapLib.computeTwap0(
            twap, ring, START, CUTOFF, 0, TWAP_WINDOW, 5000, 800_000_000, CUTOFF
        );
        uint256 twapSevenDaysLater = BinaryTwapLib.computeTwap0(
            twap, ring, START, CUTOFF, 0, TWAP_WINDOW, 5000, 800_000_000, CUTOFF + 7 days
        );

        assertEq(twapAtCutoff, twapSevenDaysLater, "TWAP drifted after cutoffTime");
        assertGt(twapAtCutoff, 700_000_000);
        assertLt(twapAtCutoff, 800_000_000);
    }

    function test_PauseTimeTruncatesTwapAndResistsOneBlockFrontRun() public {
        // Steady 0.50 for 2000s, then 1-block (3s) whale push to 0.99 right before pause
        for (uint40 t = START + 120; t <= START + 2000; t += 120) {
            twap = BinaryTwapLib.update(twap, ring, START, CUTOFF, 500_000_000, t);
        }
        uint40 whaleTs = START + 2000;
        uint40 pauseTs = whaleTs + 3;
        twap = BinaryTwapLib.update(twap, ring, START, CUTOFF, 500_000_000, whaleTs);

        uint256 frozenTwap = BinaryTwapLib.computeTwap0(
            twap, ring, START, CUTOFF, pauseTs, TWAP_WINDOW, 5000, 990_000_000, pauseTs + 72 hours
        );

        // 3s at 0.99 over >= 1800s window moves TWAP by < 0.001 (< 1_000_000 out of 1e9)
        assertLt(frozenTwap, 502_000_000, "1-block front-run moved TWAP too much");
        assertGe(frozenTwap, 500_000_000);
    }

    function test_RingWraparoundPast64Checkpoints() public {
        uint40 longCutoff = START + 20_000;
        // Write 90 checkpoints spaced by 120s (> 64 ring capacity)
        for (uint40 i = 1; i <= 90; i++) {
            uint256 price = i <= 50 ? 400_000_000 : 800_000_000;
            twap = BinaryTwapLib.update(twap, ring, START, longCutoff, price, START + i * 120);
        }

        assertEq(twap.ringCount, MarketConstants.RING_SIZE);
        // Last 1800s (15 checkpoints) were all at 0.80 -> TWAP over 1800s MUST equal 0.80
        uint256 latestTs = START + 90 * 120;
        uint256 result = BinaryTwapLib.computeTwap0(
            twap, ring, START, longCutoff, 0, TWAP_WINDOW, 5000, 800_000_000, latestTs
        );
        assertEq(result, 800_000_000);
    }

    function test_MarketKeyOneBitMutationChangesId() public pure {
        MarketKey memory k1 = MarketKey({
            marketType: MarketConstants.MARKET_TYPE_PRICE_BTC_1H,
            outcomeCount: 2,
            startTime: START,
            cutoffTime: CUTOFF,
            estimatedEndTime: START + 3600,
            disputeWindow: 0,
            sourceTimeout: 86_400,
            twapWindow: TWAP_WINDOW,
            seed: 30_000_000,
            maxPosition: 45_000_000,
            initialProbBps: [uint16(5000), uint16(5000), 0, 0, 0],
            startPrice: 95_000e8,
            rulesHash: bytes32(uint256(1))
        });
        bytes32 id1 = MarketKeyLib.hashMemory(k1);
        k1.cutoffTime += 1;
        bytes32 id2 = MarketKeyLib.hashMemory(k1);

        assertTrue(id1 != id2);
    }
}
