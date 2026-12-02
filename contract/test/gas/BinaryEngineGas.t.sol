// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {AdapterRegistry} from "../../src/AdapterRegistry.sol";
import {BinaryEngine} from "../../src/BinaryEngine.sol";
import {MarketConstants, MarketKey} from "../../src/types/MarketTypes.sol";
import {MockAgentIdAdapter} from "../mocks/MockAgentIdAdapter.sol";
import {MockChainlinkFeed} from "../mocks/MockChainlinkFeed.sol";
import {MockUSDT18} from "../mocks/MockUSDT18.sol";

/// @title BinaryEngineGasTest
/// @notice Dedicated V5.0 §12 gas benchmarks (`forge snapshot --snap .gas-snapshot`).
contract BinaryEngineGasTest is Test {
    MockUSDT18 internal usdt;
    MockAgentIdAdapter internal adapter;
    AdapterRegistry internal registry;
    MockChainlinkFeed internal feed;
    BinaryEngine internal engine;

    address internal gov = makeAddr("gov");
    address internal keeper = makeAddr("keeper");
    address internal guardian = makeAddr("guardian");
    address internal resolver = makeAddr("resolver");
    address internal arbiter = makeAddr("arbiter");
    address internal alice = makeAddr("alice");

    uint40 internal constant T0 = 1_764_648_000;
    uint256 internal constant BTC_START = 95_000e8;

    MarketKey internal liveKey;
    MarketKey[] internal settledKeys;

    function setUp() public {
        vm.warp(T0);
        usdt = new MockUSDT18();
        adapter = new MockAgentIdAdapter();
        address[] memory adapters = new address[](1);
        adapters[0] = address(adapter);
        registry = new AdapterRegistry(gov, adapters);
        feed = new MockChainlinkFeed(8);
        feed.setRound(1, 1, int256(BTC_START), T0);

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
            2_500_000_000,
            500_000_000
        );

        adapter.setVerified(alice, true);
        usdt.mint(gov, 100_000 * 1e18);
        usdt.mint(alice, 100_000 * 1e18);
        vm.prank(gov);
        usdt.approve(address(engine), type(uint256).max);
        vm.prank(alice);
        usdt.approve(address(engine), type(uint256).max);
        vm.prank(gov);
        engine.fundVault(10_000_000_000);

        liveKey = _priceKey(T0, 1);
        vm.prank(keeper);
        engine.launchPriceMarket(liveKey);

        // Pre-warm Alice's position & engine USDT balance for warm trade benchmarks
        vm.warp(T0 + 200);
        vm.prank(alice);
        engine.buy(liveKey, 0, 5_000_000, 1, T0 + 1000);
    }

    function _priceKey(uint40 start, uint256 nonce) internal pure returns (MarketKey memory) {
        return MarketKey({
            marketType: MarketConstants.MARKET_TYPE_PRICE_BTC_1H,
            outcomeCount: 2,
            startTime: start,
            cutoffTime: start + 3300,
            estimatedEndTime: start + 3600,
            disputeWindow: 0,
            sourceTimeout: 86_400,
            twapWindow: 1800,
            seed: 30_000_000,
            maxPosition: 45_000_000,
            initialProbBps: [uint16(5000), uint16(5000), 0, 0, 0],
            startPrice: BTC_START,
            rulesHash: bytes32(nonce)
        });
    }

    function test_Gas_LaunchPriceMarket_Single() public {
        MarketKey memory k = _priceKey(T0, 10);
        vm.prank(keeper);
        uint256 g0 = gasleft();
        engine.launchPriceMarket(k);
        emit log_named_uint("launchPriceMarket (single)", g0 - gasleft());
    }

    function test_Gas_LaunchPriceMarket_Batch4() public {
        MarketKey[] memory batch = new MarketKey[](4);
        for (uint256 i = 0; i < 4; i++) {
            batch[i] = _priceKey(T0, 20 + i);
        }
        vm.prank(keeper);
        uint256 g0 = gasleft();
        engine.launchPriceMarketBatch(batch);
        emit log_named_uint("launchPriceMarketBatch (4 avg)", (g0 - gasleft()) / 4);
    }

    function test_Gas_Buy_Warm() public {
        vm.prank(alice);
        uint256 g0 = gasleft();
        engine.buy(liveKey, 0, 5_000_000, 1, T0 + 1000);
        emit log_named_uint("buy (warm)", g0 - gasleft());
    }

    function test_Gas_Sell_Warm() public {
        vm.prank(alice);
        uint256 g0 = gasleft();
        engine.sell(liveKey, 0, 4_000_000, 0, T0 + 1000);
        emit log_named_uint("sell (warm)", g0 - gasleft());
    }

    function test_Gas_ResolvePriceMarketAndSweep() public {
        uint80 rEnd = feed.setRound(1, 2, int256(BTC_START + 100e8), liveKey.estimatedEndTime);
        feed.setRound(1, 3, int256(BTC_START + 200e8), liveKey.estimatedEndTime + 5);
        vm.warp(liveKey.estimatedEndTime + 5);

        uint256 g0 = gasleft();
        engine.resolvePriceMarketAndSweep(liveKey, rEnd, false);
        emit log_named_uint("resolvePriceMarketAndSweep", g0 - gasleft());
    }

    function test_Gas_Redeem_Single_And_Batch5() public {
        // Settle liveKey for single redeem
        uint80 rEnd = feed.setRound(1, 2, int256(BTC_START + 100e8), liveKey.estimatedEndTime);
        feed.setRound(1, 3, int256(BTC_START + 200e8), liveKey.estimatedEndTime + 5);
        vm.warp(liveKey.estimatedEndTime + 5);
        engine.resolvePriceMarketAndSweep(liveKey, rEnd, false);

        vm.prank(alice);
        uint256 g0 = gasleft();
        engine.redeem(liveKey);
        emit log_named_uint("redeem (single, incl. delete refund)", g0 - gasleft());

        // Launch 5 markets, Alice buys all 5, resolve all 5, then redeemBatch(5)
        uint40 tNext = T0 + 7200;
        vm.warp(tNext);
        feed.setRound(1, 4, int256(BTC_START), tNext);

        MarketKey[] memory batch = new MarketKey[](5);
        for (uint256 i = 0; i < 5; i++) {
            batch[i] = _priceKey(tNext, 100 + i);
        }
        vm.prank(keeper);
        engine.launchPriceMarketBatch(batch);

        vm.warp(tNext + 200);
        vm.startPrank(alice);
        for (uint256 i = 0; i < 5; i++) {
            engine.buy(batch[i], 0, 5_000_000, 1, tNext + 1000);
        }
        vm.stopPrank();

        uint80 r2 = feed.setRound(1, 5, int256(BTC_START + 100e8), batch[0].estimatedEndTime);
        feed.setRound(1, 6, int256(BTC_START + 200e8), batch[0].estimatedEndTime + 5);
        vm.warp(batch[0].estimatedEndTime + 5);
        uint80[] memory rIds = new uint80[](5);
        bool[] memory roll = new bool[](5);
        for (uint256 i = 0; i < 5; i++) {
            rIds[i] = r2;
        }
        engine.batchResolvePriceMarketAndSweep(batch, rIds, roll);

        vm.prank(alice);
        uint256 gb0 = gasleft();
        engine.redeemBatch(batch);
        uint256 batchGas = gb0 - gasleft();
        emit log_named_uint("redeemBatch (5 markets total)", batchGas);
        emit log_named_uint("redeemBatch (per market avg)", batchGas / 5);
    }
}
