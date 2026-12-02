// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {EngineErrors} from "../../src/errors/EngineErrors.sol";
import {LeakyBucketLib} from "../../src/libraries/LeakyBucketLib.sol";
import {MarketConstants, VaultState} from "../../src/types/MarketTypes.sol";

contract LeakyBucketHarness {
    function debit(VaultState memory v, uint48 amount, uint256 nowTs)
        external
        pure
        returns (VaultState memory)
    {
        return LeakyBucketLib.debit(v, amount, nowTs);
    }

    function credit(VaultState memory v, uint48 amount, uint256 nowTs)
        external
        pure
        returns (VaultState memory)
    {
        return LeakyBucketLib.credit(v, amount, nowTs);
    }
}

contract LeakyBucketLibTest is Test {
    LeakyBucketHarness internal harness;

    function setUp() public {
        harness = new LeakyBucketHarness();
    }

    function _baseVault(uint40 startTs) internal pure returns (VaultState memory) {
        return VaultState({
            vaultBalance: 10_000_000_000, // 10k USDT
            bucketLevel: 0,
            lastLeakTime: startTs,
            maxOutflowPerWindow: 2_500_000_000, // 25% = 2,500 USDT / 7d
            maxSeedPerMarket: 500_000_000
        });
    }

    function test_PreventsBoundaryDoubleDrain() public {
        uint40 t0 = 1_764_652_800;
        VaultState memory v = _baseVault(t0);

        // Drain full 7-day budget at t0
        v = harness.debit(v, 2_500_000_000, t0);
        assertEq(v.bucketLevel, 2_500_000_000);

        // 1 second later: practically zero capacity (no fixed-window reset cliff)
        uint48 avail1s = LeakyBucketLib.availableOutflow(v, t0 + 1);
        assertLt(avail1s, 5000); // < 0.005 USDT

        vm.expectRevert(
            abi.encodeWithSelector(EngineErrors.OutflowLimitExceeded.selector, 10_000, avail1s)
        );
        harness.debit(v, 10_000, t0 + 1);

        // Halfway through 7 days (3.5 days): ~50% recovered
        uint256 halfWindow = t0 + MarketConstants.LEAK_WINDOW / 2;
        uint48 availHalf = LeakyBucketLib.availableOutflow(v, halfWindow);
        assertEq(availHalf, 1_250_000_000);

        // Full 7 days: 100% recovered
        assertEq(
            LeakyBucketLib.availableOutflow(v, t0 + MarketConstants.LEAK_WINDOW), 2_500_000_000
        );
    }

    function test_CreditSaturatesAtZero() public view {
        uint40 t0 = 1_764_652_800;
        VaultState memory v = _baseVault(t0);
        v = harness.debit(v, 100_000_000, t0);
        v = harness.credit(v, 250_000_000, t0 + 60);
        assertEq(v.bucketLevel, 0);
    }

    function testFuzz_NetOutflowBoundedByMaxPlusLinearLeak(uint48 d1, uint48 d2, uint32 dt)
        public
        view
    {
        uint40 t0 = 1_764_652_800;
        VaultState memory v = _baseVault(t0);
        uint48 cap = v.maxOutflowPerWindow;

        d1 = uint48(bound(d1, 0, cap));
        dt = uint32(bound(dt, 0, MarketConstants.LEAK_WINDOW));

        v = harness.debit(v, d1, t0);
        uint48 avail = LeakyBucketLib.availableOutflow(v, t0 + dt);
        d2 = uint48(bound(d2, 0, avail));
        v = harness.debit(v, d2, t0 + dt);

        assertLe(v.bucketLevel, cap);
        uint256 maxLeaked = (uint256(cap) * uint256(dt)) / MarketConstants.LEAK_WINDOW;
        assertLe(uint256(d1) + uint256(d2), uint256(cap) + maxLeaked);
    }
}
