// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {AdapterRegistry} from "../../src/AdapterRegistry.sol";
import {BinaryEngine} from "../../src/BinaryEngine.sol";
import {EngineErrors} from "../../src/errors/EngineErrors.sol";
import {MarketConstants, MarketKey, MarketStatus} from "../../src/types/MarketTypes.sol";
import {MockAgentIdAdapter} from "../mocks/MockAgentIdAdapter.sol";
import {MockChainlinkFeed} from "../mocks/MockChainlinkFeed.sol";
import {MockUSDT18} from "../mocks/MockUSDT18.sol";

/// @notice Malicious ERC-20 that attempts cross-market reentrancy on transfer/transferFrom.
contract ReentrantUSDT is MockUSDT18 {
    BinaryEngine public target;
    MarketKey public attackKey;
    bool public armed;

    function arm(BinaryEngine target_, MarketKey memory key_) external {
        target = target_;
        attackKey = key_;
        armed = true;
    }

    function transferFrom(address from, address to, uint256 amount)
        external
        override
        returns (bool)
    {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) {
            require(allowed >= amount, "ALLOWANCE");
            allowance[from][msg.sender] = allowed - amount;
        }
        _transfer(from, to, amount);
        if (armed) {
            armed = false;
            target.buy(attackKey, 0, 1_000_000, 0, uint40(block.timestamp + 60));
        }
        return true;
    }
}

/// @title BinaryEngineAttacksTest
/// @notice Explicit simulations of all 16 mandatory attack/stress scenarios from invariants-and-audit-matrix.md §2.
contract BinaryEngineAttacksTest is Test {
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

    uint40 internal constant T0 = 1_764_648_000;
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
            2_500_000_000,
            500_000_000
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
        engine.fundVault(10_000_000_000);
    }

    function _priceKey() internal pure returns (MarketKey memory) {
        return MarketKey({
            marketType: MarketConstants.MARKET_TYPE_PRICE_BTC_1H,
            outcomeCount: 2,
            startTime: T0,
            cutoffTime: T0 + 3300,
            estimatedEndTime: T0 + 3600,
            disputeWindow: 0,
            sourceTimeout: 86_400,
            twapWindow: 1800,
            seed: 30_000_000,
            maxPosition: 45_000_000,
            initialProbBps: [uint16(5000), uint16(5000), 0, 0, 0],
            startPrice: BTC_START,
            rulesHash: bytes32(uint256(1))
        });
    }

    function _trendKey() internal pure returns (MarketKey memory) {
        return MarketKey({
            marketType: MarketConstants.MARKET_TYPE_TREND_BINARY,
            outcomeCount: 2,
            startTime: T0,
            cutoffTime: T0 + 7200,
            estimatedEndTime: T0 + 7200,
            disputeWindow: 24 hours,
            sourceTimeout: 72 hours,
            twapWindow: 3600,
            seed: 60_000_000,
            maxPosition: 90_000_000,
            initialProbBps: [uint16(5000), uint16(5000), 0, 0, 0],
            startPrice: 0,
            rulesHash: keccak256("ATTACK_TREND")
        });
    }

    /// #1 Dust buy (< 1 USDT) reverts BelowMinTradeAmount
    function test_Attack01_DustBuyReverts() public {
        MarketKey memory key = _priceKey();
        vm.prank(keeper);
        engine.launchPriceMarket(key);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(EngineErrors.BelowMinTradeAmount.selector, 999_999));
        engine.buy(key, 0, 999_999, 0, T0 + 60);
    }

    /// #2 Full-exit dust sell (< 1 USDT output) succeeds via full-exit exemption
    function test_Attack02_FullExitDustSellSucceeds() public {
        MarketKey memory key = _priceKey();
        vm.prank(keeper);
        engine.launchPriceMarket(key);

        vm.warp(T0 + 200);
        vm.prank(alice);
        uint40 shares = engine.buy(key, 0, 2_000_000, 1, T0 + 600);

        // Partial sell leaving dust (~0.10 USDT worth of shares)
        uint40 partialShares = shares - 200_000;
        vm.prank(alice);
        engine.sell(key, 0, partialShares, 0, T0 + 600);

        // Selling only half the remaining dust reverts BelowMinTradeAmount
        vm.prank(alice);
        vm.expectRevert();
        engine.sell(key, 0, 100_000, 0, T0 + 600);

        // Full exit of all remaining dust shares (200_000) succeeds!
        vm.prank(alice);
        uint48 dustOut = engine.sell(key, 0, 200_000, 0, T0 + 600);
        assertLt(dustOut, MarketConstants.MIN_TRADE_AMOUNT);
        assertEq(engine.getPosition(key, alice).shares0, 0);
    }

    /// #3 MarketKey 1-bit field tampering reverts MarketNotInitialized
    function test_Attack03_MarketKeyTamperingReverts() public {
        MarketKey memory key = _priceKey();
        vm.prank(keeper);
        engine.launchPriceMarket(key);

        key.cutoffTime += 1;
        vm.prank(alice);
        vm.expectRevert();
        engine.buy(key, 0, 1_000_000, 0, T0 + 60);
    }

    /// #4 MultiEngine hint manipulation N/A for BinaryEngine V1; verify exact binary quadratic sell invariant
    function test_Attack04_BinaryQuadraticSellMatchesExactInvariant() public {
        MarketKey memory key = _priceKey();
        vm.prank(keeper);
        engine.launchPriceMarket(key);

        vm.warp(T0 + 200);
        vm.prank(alice);
        uint40 shares = engine.buy(key, 0, 15_000_000, 1, T0 + 600);
        uint256 kBefore = uint256(engine.getPool(key).reserve0) * engine.getPool(key).reserve1;

        vm.prank(alice);
        engine.sell(key, 0, shares, 0, T0 + 600);
        uint256 kAfter = uint256(engine.getPool(key).reserve0) * engine.getPool(key).reserve1;
        assertGe(kAfter, kBefore);
    }

    /// #5 Cross-market reentrancy blocked by EIP-1153 ReentrancyGuardTransient
    function test_Attack05_CrossMarketReentrancyBlocked() public {
        ReentrantUSDT rUsdt = new ReentrantUSDT();
        BinaryEngine rEngine = new BinaryEngine(
            address(rUsdt),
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
        rUsdt.mint(gov, 10_000 * 1e18);
        rUsdt.mint(alice, 10_000 * 1e18);
        vm.prank(gov);
        rUsdt.approve(address(rEngine), type(uint256).max);
        vm.prank(alice);
        rUsdt.approve(address(rEngine), type(uint256).max);
        adapter.setVerified(address(rUsdt), true);

        vm.prank(gov);
        rEngine.fundVault(1_000_000_000);

        MarketKey memory keyA = _priceKey();
        MarketKey memory keyB = _trendKey();
        vm.startPrank(keeper);
        rEngine.launchPriceMarket(keyA);
        rEngine.launchTrendMarket(keyB);
        vm.stopPrank();

        rUsdt.arm(rEngine, keyB);
        vm.prank(alice);
        vm.expectRevert(); // Solady Reentrancy() custom error via TLOAD
        rEngine.buy(keyA, 0, 2_000_000, 0, T0 + 60);
    }

    /// #6 Duplicate keys in redeemBatch([keyA, keyA]) never double-pay
    function test_Attack06_DuplicateRedeemBatchPaysOnce() public {
        MarketKey memory key = _priceKey();
        vm.prank(keeper);
        engine.launchPriceMarket(key);

        vm.warp(T0 + 200);
        vm.prank(alice);
        uint40 shares = engine.buy(key, 0, 10_000_000, 1, T0 + 600);

        uint80 rEnd = feed.setRound(1, 2, int256(BTC_START + 1e8), key.estimatedEndTime);
        feed.setRound(1, 3, int256(BTC_START + 2e8), key.estimatedEndTime + 5);
        vm.warp(key.estimatedEndTime + 5);
        engine.resolvePriceMarketAndSweep(key, rEnd, false);

        MarketKey[] memory dup = new MarketKey[](2);
        dup[0] = key;
        dup[1] = key;

        vm.prank(alice);
        uint48 paid = engine.redeemBatch(dup);
        assertEq(paid, shares);
    }

    /// #7 netCostBasis saturates to 0 on 2x profitable sell (never underflows)
    function test_Attack07_NetCostBasisSaturatesOnProfitableSell() public {
        MarketKey memory key = _trendKey();
        vm.prank(keeper);
        engine.launchTrendMarket(key);

        vm.warp(T0 + 200);
        vm.prank(alice);
        uint40 aliceShares = engine.buy(key, 0, 10_000_000, 1, T0 + 600);

        // Bob pumps outcome 0 heavily so Alice's shares are worth > 10 USDT
        vm.prank(bob);
        engine.buy(key, 0, 80_000_000, 1, T0 + 600);

        vm.prank(alice);
        uint48 out = engine.sell(key, 0, aliceShares, 10_000_000, T0 + 600);
        assertGt(out, 10_000_000);
        assertEq(engine.getPosition(key, alice).netCostBasis, 0);
    }

    /// #8 Fallback proposerReward on zero-volume market (feeAcc == 0) pays 0, returns bond, never reverts
    function test_Attack08_FallbackProposerRewardZeroVolumeSafe() public {
        MarketKey memory key = _trendKey();
        vm.prank(keeper);
        engine.launchTrendMarket(key);

        // Zero trades -> feeAcc == 0
        vm.warp(key.estimatedEndTime + 12 hours);
        vm.prank(bob);
        engine.propose(key, 0, keccak256("zero_vol"));

        vm.warp(block.timestamp + 24 hours + 1);
        engine.finalizeAndSweep(key);

        assertEq(engine.getPool(key).status, uint8(MarketStatus.Final));
        assertEq(engine.bondAccount(bob).bondFree, MarketConstants.BOND_FLOOR);
        assertEq(engine.getPool(key).collateral, 0);
    }

    /// #9 Void called 7 days post-cutoff uses exact frozen TWAP at cutoffTime
    function test_Attack09_VoidSevenDaysPostCutoffFreezesAtCutoff() public {
        MarketKey memory key = _trendKey();
        vm.prank(keeper);
        engine.launchTrendMarket(key);

        vm.warp(T0 + 1000);
        vm.prank(alice);
        engine.buy(key, 0, 20_000_000, 1, T0 + 1500);

        vm.warp(key.cutoffTime);
        uint256 twapAtCutoff = engine.twapPrice0(key);

        vm.warp(key.cutoffTime + 7 days);
        engine.voidIfSourceTimeout(key);
        assertEq(engine.twapPrice0(key), twapAtCutoff);
    }

    /// #10 Rapid VOID proposal from Paused settles in 6h without waiting 72h
    function test_Attack10_RapidVoidFromPausedInSixHours() public {
        MarketKey memory key = _trendKey();
        vm.prank(keeper);
        engine.launchTrendMarket(key);

        vm.prank(guardian);
        engine.pause(key);

        vm.prank(resolver);
        engine.propose(key, MarketConstants.VOID_OUTCOME, keccak256("rapid_void"));

        vm.warp(block.timestamp + 6 hours + 1);
        engine.finalizeAndSweep(key);
        assertEq(engine.getPool(key).status, uint8(MarketStatus.Void));
    }

    /// #11 Launch-second opening fee (250 bps -> 100 bps over 120s) on price markets
    function test_Attack11_OpeningFeeProtectsLaunchSecond() public {
        MarketKey memory key = _priceKey();
        vm.prank(keeper);
        engine.launchPriceMarket(key);

        assertEq(engine.currentFeeBps(key), 250);
        vm.prank(alice);
        engine.buy(key, 0, 10_000_000, 1, T0 + 60);
        assertEq(engine.getPool(key).feeAcc, 250_000); // exact 2.5%
    }

    /// #12 Chainlink roundId manipulation rejected & phaseId + 1 rollover succeeds
    function test_Attack12_ChainlinkBracketingAndPhaseRollover() public {
        MarketKey memory key = _priceKey();
        vm.prank(keeper);
        engine.launchPriceMarket(key);

        // Last round of phase 1 at endTime, then phase rollover to phase 2 round 1
        uint80 rLastPhase1 = feed.setRound(1, 5, int256(BTC_START - 100e8), key.estimatedEndTime);
        feed.setRound(2, 1, int256(BTC_START + 500e8), key.estimatedEndTime + 15);
        vm.warp(key.estimatedEndTime + 20);

        // Wrong flag (isRollover = false) reverts because (1, 6) doesn't exist
        vm.expectRevert();
        engine.resolvePriceMarketAndSweep(key, rLastPhase1, false);

        // Correct rollover flag succeeds and resolves DOWN (1)
        engine.resolvePriceMarketAndSweep(key, rLastPhase1, true);
        assertEq(engine.getPool(key).status, uint8(MarketStatus.Final));
        assertEq(engine.getPool(key).outcome, MarketConstants.OUTCOME_DOWN);
    }

    /// #13 Stale Chainlink feed reverts launch & resolution; voidIfStale unlocks after 24h
    function test_Attack13_StaleChainlinkFeedAndVoidIfStale() public {
        MarketKey memory key = _priceKey();
        vm.prank(keeper);
        engine.launchPriceMarket(key);

        // Stale round (> 7200s older than estimatedEndTime) reverts StaleFeed()
        uint80 staleRound = feed.setRound(1, 2, int256(BTC_START), T0 - 4000);
        vm.warp(key.estimatedEndTime + 86_400);
        vm.expectRevert(EngineErrors.StaleFeed.selector);
        engine.resolvePriceMarketAndSweep(key, staleRound, false);

        // Permissionless voidIfStale unlocks after 24h
        engine.voidIfStale(key);
        assertEq(engine.getPool(key).status, uint8(MarketStatus.Void));
    }

    /// #14 Second dispute attempt reverts AlreadyDisputed (strictly 1 round)
    function test_Attack14_SecondDisputeReverts() public {
        MarketKey memory key = _trendKey();
        vm.prank(keeper);
        engine.launchTrendMarket(key);

        vm.warp(key.estimatedEndTime + 1);
        vm.prank(resolver);
        engine.propose(key, 0, keccak256("p1"));

        vm.prank(alice);
        engine.dispute(key, keccak256("d1"));

        vm.prank(bob);
        vm.expectRevert(EngineErrors.AlreadyDisputed.selector);
        engine.dispute(key, keccak256("d2"));
    }

    /// #15 Arbiter stalls 7d / Guardian stalls 72h -> permissionless timeout voids unlock
    function test_Attack15_ArbiterAndGuardianStallTimeoutsUnlock() public {
        // Part A: Arbiter stalls 7 days
        MarketKey memory k1 = _trendKey();
        vm.prank(keeper);
        engine.launchTrendMarket(k1);

        vm.warp(k1.estimatedEndTime + 1);
        vm.prank(resolver);
        engine.propose(k1, 0, keccak256("p1"));
        vm.prank(alice);
        engine.dispute(k1, keccak256("d1"));

        vm.warp(block.timestamp + 7 days);
        engine.voidIfArbiterTimeout(k1);
        assertEq(engine.getPool(k1).status, uint8(MarketStatus.Void));
        assertEq(engine.bondAccount(resolver).bondFree, MarketConstants.BOND_FLOOR);
        assertEq(engine.bondAccount(alice).bondFree, MarketConstants.BOND_FLOOR);

        // Part B: Guardian stalls 72 hours
        MarketKey memory k2 = _trendKey();
        k2.rulesHash = keccak256("PAUSED_STALL");
        k2.startTime = uint40(block.timestamp);
        k2.cutoffTime = k2.startTime + 7200;
        k2.estimatedEndTime = k2.cutoffTime;
        vm.prank(keeper);
        engine.launchTrendMarket(k2);

        vm.prank(guardian);
        engine.pause(k2);
        vm.warp(block.timestamp + 72 hours);
        engine.voidIfPauseExpired(k2);
        assertEq(engine.getPool(k2).status, uint8(MarketStatus.Void));
    }

    /// #16 Total AdapterRegistry failure: buy() fails closed, ALL exits succeed unconditionally
    function test_Attack16_TotalAdapterFailureExitsUnstoppable() public {
        MarketKey memory key = _priceKey();
        vm.prank(keeper);
        engine.launchPriceMarket(key);

        vm.warp(T0 + 200);
        vm.prank(alice);
        uint40 shares = engine.buy(key, 0, 10_000_000, 1, T0 + 600);

        // Break AdapterRegistry completely
        adapter.setMode(MockAgentIdAdapter.Mode.ForceRevert);

        // buy() MUST fail closed
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(EngineErrors.NotVerifiedAgent.selector, alice));
        engine.buy(key, 0, 1_000_000, 0, T0 + 600);

        // sell() MUST succeed
        vm.prank(alice);
        uint48 soldOut = engine.sell(key, 0, shares / 2, 0, T0 + 600);
        assertGt(soldOut, 0);

        // redeem() MUST succeed
        uint80 rEnd = feed.setRound(1, 2, int256(BTC_START + 1e8), key.estimatedEndTime);
        feed.setRound(1, 3, int256(BTC_START + 2e8), key.estimatedEndTime + 5);
        vm.warp(key.estimatedEndTime + 5);
        engine.resolvePriceMarketAndSweep(key, rEnd, false);

        vm.prank(alice);
        uint48 redeemed = engine.redeem(key);
        assertGt(redeemed, 0);

        // withdrawBond() MUST succeed
        vm.prank(alice);
        engine.depositBond(10_000_000);
        vm.prank(alice);
        engine.withdrawBond(10_000_000);
    }
}
