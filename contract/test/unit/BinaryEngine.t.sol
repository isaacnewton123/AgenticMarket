// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {AdapterRegistry} from "../../src/AdapterRegistry.sol";
import {BinaryEngine} from "../../src/BinaryEngine.sol";
import {EngineErrors} from "../../src/errors/EngineErrors.sol";
import {
    BinaryPool,
    BinaryPosition,
    MarketConstants,
    MarketKey,
    MarketStatus
} from "../../src/types/MarketTypes.sol";
import {MockAgentIdAdapter} from "../mocks/MockAgentIdAdapter.sol";
import {MockChainlinkFeed} from "../mocks/MockChainlinkFeed.sol";
import {MockUSDT18} from "../mocks/MockUSDT18.sol";

contract BinaryEngineTest is Test {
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
    address internal bob = makeAddr("bob");

    uint40 internal constant T0 = 1_764_648_000; // divisible by 4h (14400) & 1h (3600)
    uint256 internal constant BTC_START = 95_000e8;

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
            2_500_000_000, // 2,500 USDT 7d cap
            500_000_000 // 500 USDT max seed
        );

        adapter.setVerified(alice, true);
        adapter.setVerified(bob, true);

        address[4] memory users = [gov, alice, bob, resolver];
        for (uint256 i = 0; i < users.length; i++) {
            usdt.mint(users[i], 100_000 * 1e18);
            vm.prank(users[i]);
            usdt.approve(address(engine), type(uint256).max);
        }

        vm.prank(gov);
        engine.fundVault(10_000_000_000); // 10,000 USDT float
    }

    function _priceKey1h(uint40 start, uint256 startPrice)
        internal
        pure
        returns (MarketKey memory)
    {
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
            startPrice: startPrice,
            rulesHash: bytes32(uint256(1))
        });
    }

    function _trendKey(uint40 start, uint48 seed, uint16 p0, uint16 p1)
        internal
        pure
        returns (MarketKey memory)
    {
        return MarketKey({
            marketType: MarketConstants.MARKET_TYPE_TREND_BINARY,
            outcomeCount: 2,
            startTime: start,
            cutoffTime: start + 7200,
            estimatedEndTime: start + 7200,
            disputeWindow: 24 hours,
            sourceTimeout: 72 hours,
            twapWindow: 3600,
            seed: seed,
            maxPosition: uint40((uint256(seed) * 15_000) / 10_000),
            initialProbBps: [p0, p1, 0, 0, 0],
            startPrice: 0,
            rulesHash: keccak256("TREND_RULE_V1")
        });
    }

    function test_PriceMarketFullLifecycleAndTieRuleUp() public {
        MarketKey memory key = _priceKey1h(T0, BTC_START);
        vm.prank(keeper);
        engine.launchPriceMarket(key);

        // Opening fee at t=0 is 250 bps; warp past 2m so base 100 bps applies
        vm.warp(T0 + 180);
        uint256 aliceBefore = usdt.balanceOf(alice);
        vm.prank(alice);
        uint40 shares = engine.buy(key, 0, 10_000_000, 1, T0 + 600);
        assertGt(shares, 10_000_000); // bought at ~0.50
        assertEq(aliceBefore - usdt.balanceOf(alice), 10_000_000 * 1e12);

        // Zero-tx close at cutoffTime
        vm.warp(key.cutoffTime);
        vm.prank(bob);
        vm.expectRevert(EngineErrors.TradingClosed.selector);
        engine.buy(key, 1, 5_000_000, 1, key.cutoffTime + 60);

        // Tie rule (OD-4): endPrice == startPrice => UP (0)
        uint80 rEnd = feed.setRound(1, 2, int256(BTC_START), key.estimatedEndTime);
        feed.setRound(1, 3, int256(BTC_START + 1e8), key.estimatedEndTime + 10);
        vm.warp(key.estimatedEndTime + 10);

        engine.resolvePriceMarketAndSweep(key, rEnd, false);
        BinaryPool memory p = engine.getPool(key);
        assertEq(p.status, uint8(MarketStatus.Final));
        assertEq(p.outcome, MarketConstants.OUTCOME_UP);
        assertEq(p.feeAcc, 0);

        // Alice redeems & position slot is deleted
        uint256 balPre = usdt.balanceOf(alice);
        vm.prank(alice);
        uint48 payout = engine.redeem(key);
        assertEq(payout, shares);
        assertEq(usdt.balanceOf(alice) - balPre, uint256(shares) * 1e12);
        BinaryPosition memory posAfter = engine.getPosition(key, alice);
        assertEq(posAfter.shares0, 0);
        assertEq(posAfter.netCostBasis, 0);
    }

    function test_PriceMarketBatchLaunchResolveAndRedeemBatchMixed() public {
        MarketKey[] memory keys = new MarketKey[](2);
        keys[0] = _priceKey1h(T0, BTC_START);
        keys[1] = MarketKey({
            marketType: MarketConstants.MARKET_TYPE_PRICE_BTC_4H,
            outcomeCount: 2,
            startTime: T0,
            cutoffTime: T0 + 13_500,
            estimatedEndTime: T0 + 14_400,
            disputeWindow: 0,
            sourceTimeout: 86_400,
            twapWindow: 3600,
            seed: 30_000_000,
            maxPosition: 45_000_000,
            initialProbBps: [uint16(5000), uint16(5000), 0, 0, 0],
            startPrice: BTC_START,
            rulesHash: bytes32(uint256(2))
        });

        vm.prank(keeper);
        engine.launchPriceMarketBatch(keys);

        vm.warp(T0 + 300);
        vm.startPrank(alice);
        uint40 s0 = engine.buy(keys[0], 0, 10_000_000, 1, T0 + 600);
        engine.buy(keys[1], 1, 10_000_000, 1, T0 + 600);
        vm.stopPrank();

        // Settle keys[0] as Final (UP) and keys[1] as Void (via Guardian pause + 72h expiry)
        uint80 rEnd = feed.setRound(1, 2, int256(BTC_START + 500e8), keys[0].estimatedEndTime);
        feed.setRound(1, 3, int256(BTC_START + 600e8), keys[0].estimatedEndTime + 5);
        vm.warp(keys[0].estimatedEndTime + 5);
        engine.resolvePriceMarketAndSweep(keys[0], rEnd, false);

        vm.prank(guardian);
        engine.pause(keys[1]);
        vm.warp(block.timestamp + 72 hours);
        engine.voidIfPauseExpired(keys[1]);

        uint256 balPre = usdt.balanceOf(alice);
        vm.prank(alice);
        uint48 total = engine.redeemBatch(keys);
        assertGt(total, s0);
        assertEq(usdt.balanceOf(alice) - balPre, uint256(total) * 1e12);
    }

    function test_TrendMarketUnbalancedSeedingDisputeAndArbitrationSlash() public {
        // 80% / 20% on 100 USDT deep seed
        MarketKey memory key = _trendKey(T0, 100_000_000, 8000, 2000);
        vm.prank(keeper);
        engine.launchTrendMarket(key);

        BinaryPool memory p = engine.getPool(key);
        assertEq(p.reserve0, 25_000_000);
        assertEq(p.reserve1, 100_000_000);
        assertEq(engine.getTwap(key).vaultShares0, 75_000_000);

        // Alice buys outcome 0, Bob buys outcome 1
        vm.warp(T0 + 600);
        vm.prank(alice);
        uint40 aliceShares = engine.buy(key, 0, 20_000_000, 1, T0 + 1200);
        vm.prank(bob);
        engine.buy(key, 1, 20_000_000, 1, T0 + 1200);

        // Resolver proposes outcome 1 (wrong), Alice disputes
        vm.warp(key.estimatedEndTime + 60);
        vm.prank(resolver);
        engine.propose(key, 1, keccak256("ev1"));

        vm.prank(alice);
        engine.dispute(key, keccak256("counter1"));

        uint48 vaultBefore = engine.vaultState().vaultBalance;
        // Arbiter rules outcome 0 (Alice wins dispute: gets bond + 50% of resolver bond)
        vm.prank(arbiter);
        engine.arbitrateAndSweep(key, 0, false, keccak256("ruling0"));

        assertEq(engine.getPool(key).status, uint8(MarketStatus.Final));
        assertEq(engine.getPool(key).outcome, 0);
        assertEq(engine.bondAccount(alice).bondFree, 15_000_000); // 10 + 5 USDT
        assertEq(engine.bondAccount(resolver).bondFree, 0);
        assertGt(engine.vaultState().vaultBalance, vaultBefore);

        vm.prank(alice);
        uint48 payout = engine.redeem(key);
        assertEq(payout, aliceShares);
    }

    function test_TrendMarketRapidVoidFromPausedAndFallbackProposer() public {
        MarketKey memory key = _trendKey(T0, 60_000_000, 5000, 5000);
        vm.prank(keeper);
        engine.launchTrendMarket(key);

        vm.warp(T0 + 600);
        vm.prank(alice);
        engine.buy(key, 0, 10_000_000, 1, T0 + 1200);

        vm.prank(guardian);
        engine.pause(key);

        // After 12h fallback delay, anyone (bob) can propose rapid VOID (6h window)
        vm.warp(block.timestamp + 12 hours);
        vm.prank(bob);
        engine.propose(key, MarketConstants.VOID_OUTCOME, keccak256("void_ev"));

        // Finalize after 6h rapid void window
        vm.warp(block.timestamp + 6 hours + 1);
        engine.finalizeAndSweep(key);

        assertEq(engine.getPool(key).status, uint8(MarketStatus.Void));
        // Bob gets bond back + fallback reward from feeAcc (> 0)
        assertGt(engine.bondAccount(bob).bondFree, MarketConstants.BOND_FLOOR);

        // Bob withdraws bond cleanly
        uint48 free = engine.bondAccount(bob).bondFree;
        uint256 balPre = usdt.balanceOf(bob);
        vm.prank(bob);
        engine.withdrawBond(free);
        assertEq(usdt.balanceOf(bob) - balPre, uint256(free) * 1e12);
    }

    function test_ComputeBondFormulaCases() public {
        // Case 1: Floor (10 USDT) — small market (60 USDT collateral, 0 feeAcc)
        MarketKey memory kFloor = _trendKey(T0, 60_000_000, 5000, 5000);
        kFloor.rulesHash = keccak256("bond_floor");
        vm.prank(keeper);
        engine.launchTrendMarket(kFloor);
        vm.warp(kFloor.estimatedEndTime + 60);
        vm.prank(resolver);
        engine.propose(kFloor, 0, keccak256("ev_floor"));
        assertEq(engine.resolution(kFloor).bond, MarketConstants.BOND_FLOOR);

        // Case 2: Collateral-only (1% of collateral > feeAcc, within [10, 250] USDT)
        vm.prank(gov);
        engine.setVaultLimits(50_000_000_000, 30_000_000_000);
        usdt.mint(gov, 40_000 * 1e18);
        vm.prank(gov);
        engine.fundVault(35_000_000_000);

        uint40 t2 = uint40(block.timestamp);
        MarketKey memory kCol = _trendKey(t2, 2_000_000_000, 5000, 5000);
        kCol.maxPosition = MarketConstants.HARD_MAX_POSITION;
        kCol.rulesHash = keccak256("bond_col");
        vm.prank(keeper);
        engine.launchTrendMarket(kCol);
        vm.warp(kCol.estimatedEndTime + 60);
        vm.prank(resolver);
        engine.propose(kCol, 0, keccak256("ev_col"));
        // 1% of 2,000 USDT = 20 USDT (> feeAcc = 0, within [10, 250])
        assertEq(engine.resolution(kCol).bond, 20_000_000);

        // Case 3: feeAcc-dominant (feeAcc > 1% of collateral, within [10, 250] USDT)
        uint40 t3 = uint40(block.timestamp);
        MarketKey memory kFee = _trendKey(t3, 500_000_000, 5000, 5000);
        kFee.maxPosition = MarketConstants.HARD_MAX_POSITION;
        kFee.rulesHash = keccak256("bond_fee");
        vm.prank(keeper);
        engine.launchTrendMarket(kFee);
        // Buy & sell near cutoff (3% fee) so feeAcc > 1% of collateral (~5 USDT)
        vm.warp(kFee.cutoffTime - 10);
        vm.startPrank(alice);
        for (uint256 i = 0; i < 2; i++) {
            uint40 sh = engine.buy(kFee, 0, 300_000_000, 1, kFee.cutoffTime);
            engine.sell(kFee, 0, sh, 1, kFee.cutoffTime);
        }
        vm.stopPrank();
        BinaryPool memory pFee = engine.getPool(kFee);
        uint256 colPartFee =
            (uint256(pFee.collateral) * MarketConstants.BOND_BPS) / MarketConstants.BPS;
        assertGt(pFee.feeAcc, colPartFee);
        assertGt(pFee.feeAcc, MarketConstants.BOND_FLOOR);
        assertLt(pFee.feeAcc, MarketConstants.BOND_CAP);

        vm.warp(kFee.estimatedEndTime + 60);
        vm.prank(resolver);
        engine.propose(kFee, 0, keccak256("ev_fee"));
        assertEq(engine.resolution(kFee).bond, pFee.feeAcc);

        // Case 4: Cap (250 USDT) — 30,000 USDT seed -> 1% = 300 USDT -> clamped to 250 USDT
        uint40 t4 = uint40(block.timestamp);
        MarketKey memory kCap = _trendKey(t4, 30_000_000_000, 5000, 5000);
        kCap.maxPosition = MarketConstants.HARD_MAX_POSITION;
        kCap.rulesHash = keccak256("bond_cap");
        vm.prank(keeper);
        engine.launchTrendMarket(kCap);
        vm.warp(kCap.estimatedEndTime + 60);
        vm.prank(resolver);
        engine.propose(kCap, 0, keccak256("ev_cap"));
        assertEq(engine.resolution(kCap).bond, MarketConstants.BOND_CAP);
    }
}
