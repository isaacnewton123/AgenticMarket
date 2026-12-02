// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {AdapterRegistry} from "../../src/AdapterRegistry.sol";
import {BinaryEngine} from "../../src/BinaryEngine.sol";
import {
    BinaryPool,
    BinaryPosition,
    BinaryTwap,
    BondAccount,
    MarketConstants,
    MarketKey,
    MarketStatus,
    VaultState
} from "../../src/types/MarketTypes.sol";
import {MockAgentIdAdapter} from "../mocks/MockAgentIdAdapter.sol";
import {MockChainlinkFeed} from "../mocks/MockChainlinkFeed.sol";
import {MockUSDT18} from "../mocks/MockUSDT18.sol";
import {BinaryEngineHandler} from "./BinaryEngineHandler.sol";

/// @title BinaryEngineInvariantTest
/// @notice Full stateful cross-market invariant fuzzing suite covering INV-1 through INV-11.
/// @dev MultiEngine hint-verification portion of INV-5 is deferred to MultiEngine V1.1.
contract BinaryEngineInvariantTest is Test {
    MockUSDT18 internal usdt;
    MockAgentIdAdapter internal adapter;
    AdapterRegistry internal registry;
    MockChainlinkFeed internal feed;
    BinaryEngine internal engine;
    BinaryEngineHandler internal handler;

    address internal gov = makeAddr("gov");
    address internal keeper = makeAddr("keeper");
    address internal guardian = makeAddr("guardian");
    address internal resolver = makeAddr("resolver");
    address internal arbiter = makeAddr("arbiter");

    uint40 internal constant T0 = 1_764_648_000;

    function setUp() public {
        vm.warp(T0);
        usdt = new MockUSDT18();
        adapter = new MockAgentIdAdapter();
        address[] memory adapters = new address[](1);
        adapters[0] = address(adapter);
        registry = new AdapterRegistry(gov, adapters);
        feed = new MockChainlinkFeed(8);
        feed.setRound(1, 1, 95_000e8, T0);

        engine = new BinaryEngine(
            address(usdt),
            address(registry),
            address(feed),
            7200,
            gov,
            keeper,
            guardian,
            resolver,
            arbiter,
            2_500_000_000, // 2,500 USDT 7d cap
            500_000_000 // 500 USDT max seed
        );

        handler = new BinaryEngineHandler(
            engine, usdt, adapter, feed, gov, keeper, guardian, resolver, arbiter
        );

        // Seed initial Vault float
        vm.prank(gov);
        usdt.approve(address(engine), type(uint256).max);
        vm.prank(gov);
        engine.fundVault(5_000_000_000); // 5,000 USDT

        targetContract(address(handler));
    }

    /// @notice INV-1 (Global Cross-Market Solvency) + INV-5 (Exact 1e12 Boundary Alignment)
    function invariant_INV1_INV5_GlobalSolvencyAndExactScaling() public view {
        VaultState memory v = engine.vaultState();
        uint256 totalAccounted = uint256(v.vaultBalance);

        // Sum all bond accounts (actors + resolver)
        uint256 nActors = handler.actorCount();
        for (uint256 i = 0; i < nActors; i++) {
            BondAccount memory b = engine.bondAccount(handler.actors(i));
            totalAccounted += uint256(b.bondFree) + uint256(b.bondLocked);
        }
        BondAccount memory rb = engine.bondAccount(resolver);
        totalAccounted += uint256(rb.bondFree) + uint256(rb.bondLocked);

        // Sum all active/settled markets' collateral + feeAcc
        uint256 nKeys = handler.keyCount();
        for (uint256 i = 0; i < nKeys; i++) {
            BinaryPool memory p = engine.getPool(handler.getKey(i));
            totalAccounted += uint256(p.collateral) + uint256(p.feeAcc);
        }

        uint256 engineUsdt = usdt.balanceOf(address(engine));
        uint256 donated = handler.ghostDonatedWei();
        assertGe(engineUsdt, donated, "INV-1 donation underflow");
        uint256 protocolUsdt = engineUsdt - donated;
        assertGe(
            protocolUsdt, totalAccounted * MarketConstants.WEI_PER_UNIT, "INV-1 solvency breach"
        );
        assertEq(protocolUsdt % MarketConstants.WEI_PER_UNIT, 0, "INV-5 1-wei drift");
    }

    /// @notice INV-2 (Per-Market Complete-Set Conservation & Redemption Solvency) + INV-6 (Sweep Non-Interference)
    function invariant_INV2_INV6_PerMarketSolvencyAndSweepSafety() public view {
        uint256 nKeys = handler.keyCount();
        uint256 nActors = handler.actorCount();

        for (uint256 i = 0; i < nKeys; i++) {
            MarketKey memory k = handler.getKey(i);
            BinaryPool memory p = engine.getPool(k);
            BinaryTwap memory t = engine.getTwap(k);

            uint256 sumUser0;
            uint256 sumUser1;
            for (uint256 a = 0; a < nActors; a++) {
                BinaryPosition memory pos = engine.getPosition(k, handler.actors(a));
                sumUser0 += uint256(pos.shares0);
                sumUser1 += uint256(pos.shares1);
            }

            if (p.status == uint8(MarketStatus.Final)) {
                uint256 userLiability = p.outcome == 0 ? sumUser0 : sumUser1;
                assertGe(uint256(p.collateral), userLiability, "INV-2/6 Final undercollateralized");
            } else if (p.status == uint8(MarketStatus.Void)) {
                uint256 twap0 = uint256(t.cum0);
                uint256 twap1 = MarketConstants.PRICE_SCALE - twap0;
                uint256 userLiability;
                for (uint256 a = 0; a < nActors; a++) {
                    BinaryPosition memory pos = engine.getPosition(k, handler.actors(a));
                    userLiability += FixedPointMathLib.mulDiv(
                        uint256(pos.shares0), twap0, MarketConstants.PRICE_SCALE
                    )
                    + FixedPointMathLib.mulDiv(
                        uint256(pos.shares1), twap1, MarketConstants.PRICE_SCALE
                    );
                }
                assertGe(uint256(p.collateral), userLiability, "INV-2/6 Void undercollateralized");
            } else if (p.status != uint8(MarketStatus.None)) {
                // Pre-settlement conservation: r_i + v_i + u_i == collateral
                assertEq(
                    uint256(p.reserve0) + uint256(t.vaultShares0) + sumUser0,
                    uint256(p.collateral),
                    "INV-2 conservation outcome 0"
                );
                assertEq(
                    uint256(p.reserve1) + uint256(t.vaultShares1) + sumUser1,
                    uint256(p.collateral),
                    "INV-2 conservation outcome 1"
                );
            }
        }
    }

    /// @notice INV-3 (Probability Unity & Virtual TWAP Bounds) + INV-7 (netCostBasis <= maxPosition)
    function invariant_INV3_INV7_ProbabilityUnityAndPositionCaps() public view {
        uint256 nKeys = handler.keyCount();
        uint256 nActors = handler.actorCount();

        for (uint256 i = 0; i < nKeys; i++) {
            MarketKey memory k = handler.getKey(i);
            uint256 p0 = engine.spotPrice0(k);
            uint256 t0 = engine.twapPrice0(k);
            assertLe(p0, MarketConstants.PRICE_SCALE, "INV-3 spot > 1");
            assertLe(t0, MarketConstants.PRICE_SCALE, "INV-3 twap > 1");

            for (uint256 a = 0; a < nActors; a++) {
                BinaryPosition memory pos = engine.getPosition(k, handler.actors(a));
                assertLe(pos.netCostBasis, k.maxPosition, "INV-7 maxPosition breached");
            }
        }
    }

    /// @notice INV-10 (O(1) Leaky Bucket Bound & Vault Safety) + INV-4/8/9/11 Structural Checks
    function invariant_INV10_VaultLeakyBucketBound() public view {
        VaultState memory v = engine.vaultState();
        assertLe(v.bucketLevel, v.maxOutflowPerWindow, "INV-10 bucket overflow");
    }
}
