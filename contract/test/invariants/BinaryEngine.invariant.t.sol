// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {AdapterRegistry} from "../../src/AdapterRegistry.sol";
import {BinaryEngine} from "../../src/BinaryEngine.sol";
import {MarketConstants, VaultState} from "../../src/types/MarketTypes.sol";
import {MockAgentIdAdapter} from "../mocks/MockAgentIdAdapter.sol";
import {MockChainlinkFeed} from "../mocks/MockChainlinkFeed.sol";
import {MockUSDT18} from "../mocks/MockUSDT18.sol";
import {BinaryEngineHandler} from "./BinaryEngineHandler.sol";

/// @title BinaryEngineInvariantTest
/// @notice Stateful invariant suite mapping INV-1 through INV-11 (expanded in Prompt 04).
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

    function setUp() public {
        usdt = new MockUSDT18();
        adapter = new MockAgentIdAdapter();
        address[] memory adapters = new address[](1);
        adapters[0] = address(adapter);
        registry = new AdapterRegistry(gov, adapters);
        feed = new MockChainlinkFeed(8);

        engine = new BinaryEngine(
            address(usdt),
            address(registry),
            address(feed),
            7200, // 2 * 1h heartbeat
            gov,
            keeper,
            guardian,
            resolver,
            arbiter,
            2_500_000_000, // 2,500 USDT 7d outflow cap
            500_000_000 // 500 USDT max seed
        );

        handler = new BinaryEngineHandler(engine, usdt, gov);
        targetContract(address(handler));
    }

    /// @notice INV-1: Global Cross-Market Solvency & Exact 1e12 Boundary Alignment.
    function invariant_INV1_GlobalCrossMarketSolvency() public view {
        VaultState memory v = engine.vaultState();
        uint256 accountedUnits = uint256(v.vaultBalance) + handler.ghostTotalBonds();
        uint256 engineUsdt = usdt.balanceOf(address(engine));

        assertGe(engineUsdt, accountedUnits * MarketConstants.WEI_PER_UNIT, "INV-1 solvency breach");
        assertEq(engineUsdt % MarketConstants.WEI_PER_UNIT, 0, "INV-5 1-wei drift");
    }

    /// @notice INV-10: O(1) Leaky Bucket never exceeds maxOutflowPerWindow.
    function invariant_INV10_VaultLeakyBucketBound() public view {
        VaultState memory v = engine.vaultState();
        assertLe(v.bucketLevel, v.maxOutflowPerWindow, "INV-10 bucket overflow");
    }
}
