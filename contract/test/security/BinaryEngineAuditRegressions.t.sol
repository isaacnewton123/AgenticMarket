// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {AdapterRegistry} from "../../src/AdapterRegistry.sol";
import {BinaryEngine} from "../../src/BinaryEngine.sol";
import {EngineErrors} from "../../src/errors/EngineErrors.sol";
import {MarketKeyLib} from "../../src/libraries/MarketKeyLib.sol";
import {MarketConstants, MarketKey, MarketStatus} from "../../src/types/MarketTypes.sol";
import {MockAgentIdAdapter} from "../mocks/MockAgentIdAdapter.sol";
import {MockChainlinkFeed} from "../mocks/MockChainlinkFeed.sol";
import {MockUSDT18} from "../mocks/MockUSDT18.sol";
import {ReentrantUSDT} from "./BinaryEngineAttacks.t.sol";

/// @notice Reference emitter using native Solidity `emit MarketCreated(...)` for differential log check.
contract NativeEventEmitter {
    event MarketCreated(bytes32 indexed marketId, uint8 indexed marketType, MarketKey key);

    function emitNative(bytes32 id, MarketKey memory key) external {
        emit MarketCreated(id, key.marketType, key);
    }

    function emitAsm(bytes32 id, MarketKey memory key) external {
        MarketKeyLib.emitMarketCreated(id, key);
    }
}

/// @title BinaryEngineAuditRegressionsTest
/// @notice Differential assembly tests & regression proofs for audit findings M-01, M-02, M-03, L-01, L-02.
contract BinaryEngineAuditRegressionsTest is Test {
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
        address[3] memory users = [gov, alice, resolver];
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
            rulesHash: keccak256("AUDIT_PRICE")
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
            initialProbBps: [uint16(6000), uint16(4000), 0, 0, 0],
            startPrice: 0,
            rulesHash: keccak256("AUDIT_TREND")
        });
    }

    /// @notice Differential check: assembly `log3` MarketCreated matches native Solidity `emit` bit-for-bit.
    function test_Differential_Log3MatchesNativeSolidityEmit() public {
        NativeEventEmitter emitter = new NativeEventEmitter();
        MarketKey memory key = _trendKey();
        bytes32 id = MarketKeyLib.hashMemory(key);

        // Also confirm hashMemory matches canonical keccak256(abi.encode(key))
        assertEq(id, keccak256(abi.encode(key)), "hashMemory != abi.encode");

        vm.recordLogs();
        emitter.emitNative(id, key);
        emitter.emitAsm(id, key);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        assertEq(logs.length, 2);
        assertEq(logs[0].topics.length, logs[1].topics.length);
        for (uint256 i = 0; i < logs[0].topics.length; i++) {
            assertEq(logs[0].topics[i], logs[1].topics[i], "topic mismatch");
        }
        assertEq(keccak256(logs[0].data), keccak256(logs[1].data), "log data mismatch");
    }

    /// @notice Dirty upper bits in raw calldata MarketKey cannot hijack an initialized market.
    function test_DirtyUpperBitsInCalldataCannotMatchMarket() public {
        MarketKey memory key = _priceKey();
        vm.prank(keeper);
        engine.launchPriceMarket(key);

        bytes memory data = abi.encodeCall(BinaryEngine.buy, (key, 0, 1_000_000, 0, T0 + 60));
        // Corrupt upper byte of key.marketType (word 0 of MarketKey, byte offset 4)
        data[4] = 0x01;

        vm.prank(alice);
        (bool ok,) = address(engine).call(data);
        assertFalse(ok, "dirty upper bits unexpectedly succeeded");
    }

    /// @notice M-01 regression: paused price market cannot be proposed to outcome 0/1 (only VOID).
    function test_Regression_M01_PausedPriceMarketRejectsNonVoidProposal() public {
        MarketKey memory key = _priceKey();
        vm.prank(keeper);
        engine.launchPriceMarket(key);

        vm.prank(guardian);
        engine.pause(key);

        vm.prank(resolver);
        vm.expectRevert(EngineErrors.InvalidMarketType.selector);
        engine.propose(key, 0, keccak256("bad_price_propose"));

        // Rapid VOID proposal from Paused still succeeds
        vm.prank(resolver);
        engine.propose(key, MarketConstants.VOID_OUTCOME, keccak256("valid_void"));
        assertEq(engine.getPool(key).status, uint8(MarketStatus.Proposed));
    }

    /// @notice M-02 regression: paused trend market before cutoffTime rejects non-VOID proposals.
    function test_Regression_M02_PausedTrendBeforeCutoffRejectsNonVoidProposal() public {
        MarketKey memory key = _trendKey();
        vm.prank(keeper);
        engine.launchTrendMarket(key);

        vm.warp(T0 + 600);
        vm.prank(guardian);
        engine.pause(key);

        vm.prank(resolver);
        vm.expectRevert(EngineErrors.NotYetResolvable.selector);
        engine.propose(key, 1, keccak256("premature_outcome"));

        // Rapid VOID before cutoff still succeeds
        vm.prank(resolver);
        engine.propose(key, MarketConstants.VOID_OUTCOME, keccak256("rapid_void"));
        assertEq(engine.getPool(key).status, uint8(MarketStatus.Proposed));
    }

    /// @notice M-03 regression: proposer cannot self-dispute their own proposal.
    function test_Regression_M03_ProposerCannotSelfDispute() public {
        MarketKey memory key = _trendKey();
        vm.prank(keeper);
        engine.launchTrendMarket(key);

        vm.warp(key.cutoffTime + 1);
        vm.prank(resolver);
        engine.propose(key, 0, keccak256("p1"));

        vm.prank(resolver);
        vm.expectRevert(EngineErrors.AlreadyProposed.selector);
        engine.dispute(key, keccak256("self_dispute"));
    }

    /// @notice L-01 regression: setVaultLimits clamps bucketLevel to new maxOutflowPerWindow.
    function test_Regression_L01_SetVaultLimitsClampsBucketLevel() public {
        vm.prank(gov);
        engine.withdrawVault(gov, 2_000_000_000);
        assertEq(engine.vaultState().bucketLevel, 2_000_000_000);

        vm.prank(gov);
        engine.setVaultLimits(1_000_000_000, 500_000_000);
        assertEq(engine.vaultState().bucketLevel, 1_000_000_000);
        assertEq(engine.vaultState().maxOutflowPerWindow, 1_000_000_000);
    }

    /// @notice EIP-1153 TSTORE/TLOAD reentrancy guard verified explicitly on BSC Mainnet (56) & Testnet (97).
    function test_EIP1153_ReentrancyBlockedOnBscMainnetAndTestnet() public {
        uint256[2] memory chains = [uint256(56), uint256(97)];
        for (uint256 i = 0; i < chains.length; i++) {
            vm.chainId(chains[i]);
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
            vm.expectRevert();
            rEngine.buy(keyA, 0, 2_000_000, 0, T0 + 60);
        }
    }

    /// @notice Unsolicited 1-wei USDT donation cannot break accounting, settlement, or redemptions.
    function test_UnsolicitedOneWeiDonationDoesNotBreakProtocol() public {
        MarketKey memory key = _priceKey();
        vm.prank(keeper);
        engine.launchPriceMarket(key);

        // Send 1 wei directly to BinaryEngine
        vm.prank(alice);
        assertTrue(usdt.transfer(address(engine), 1));

        vm.warp(T0 + 200);
        vm.prank(alice);
        uint40 shares = engine.buy(key, 0, 10_000_000, 1, T0 + 600);

        uint80 rEnd = feed.setRound(1, 2, int256(BTC_START + 100e8), key.estimatedEndTime);
        feed.setRound(1, 3, int256(BTC_START + 200e8), key.estimatedEndTime + 5);
        vm.warp(key.estimatedEndTime + 5);
        engine.resolvePriceMarketAndSweep(key, rEnd, false);

        vm.prank(alice);
        uint48 paid = engine.redeem(key);
        assertEq(paid, shares);
        // Engine still holds vaultBalance * 1e12 + 1 wei surplus
        assertEq(
            usdt.balanceOf(address(engine)), uint256(engine.vaultState().vaultBalance) * 1e12 + 1
        );
    }

    /// @notice INV-4 Fuzz: 1-block front-run buy before Guardian pause NEVER yields positive Void arbitrage.
    function testFuzz_INV4_AntiVoidFrontRunNeverProfits(uint48 seed, uint48 whaleIn) public {
        seed = uint48(bound(seed, 30_000_000, 200_000_000));
        uint40 maxPos = uint40((uint256(seed) * 15_000) / 10_000);
        whaleIn = uint48(bound(whaleIn, MarketConstants.MIN_TRADE_AMOUNT, maxPos));

        MarketKey memory key = MarketKey({
            marketType: MarketConstants.MARKET_TYPE_TREND_BINARY,
            outcomeCount: 2,
            startTime: T0,
            cutoffTime: T0 + 7200,
            estimatedEndTime: T0 + 7200,
            disputeWindow: 24 hours,
            sourceTimeout: 72 hours,
            twapWindow: 3600,
            seed: seed,
            maxPosition: maxPos,
            initialProbBps: [uint16(5000), uint16(5000), 0, 0, 0],
            startPrice: 0,
            rulesHash: keccak256(abi.encode("INV4", seed, whaleIn))
        });

        vm.prank(keeper);
        engine.launchTrendMarket(key);

        // Steady trading at 0.50 for 3000s, then 3s before pause whale buys max
        vm.warp(T0 + 3000);
        vm.prank(alice);
        engine.buy(key, 0, whaleIn, 1, T0 + 3100);

        vm.warp(T0 + 3003);
        vm.prank(guardian);
        engine.pause(key);

        vm.warp(T0 + 3003 + 72 hours);
        engine.voidIfPauseExpired(key);

        vm.prank(alice);
        uint48 redeemed = engine.redeemVoid(key);
        assertLe(redeemed, whaleIn, "INV-4 front-run yielded positive profit");
    }

    /// @notice Extreme boundary & >80-checkpoint TWAP wraparound stress test + 7d post-cutoff Void.
    function test_ExtremeBoundariesAnd85CheckpointTwapWraparound() public {
        // 100 USDT deep seed at exact 10%/90% extreme bound
        MarketKey memory key = MarketKey({
            marketType: MarketConstants.MARKET_TYPE_TREND_BINARY,
            outcomeCount: 2,
            startTime: T0,
            cutoffTime: T0 + 14_400, // 4h
            estimatedEndTime: T0 + 14_400,
            disputeWindow: 24 hours,
            sourceTimeout: 72 hours,
            twapWindow: 3600,
            seed: 100_000_000,
            maxPosition: 150_000_000,
            initialProbBps: [uint16(1000), uint16(9000), 0, 0, 0],
            startPrice: 0,
            rulesHash: keccak256("TWAP_STRESS_85")
        });

        vm.prank(keeper);
        engine.launchTrendMarket(key);

        // Write 85 checkpoints (120s apart = 10,200s > 64-slot ring capacity)
        for (uint40 i = 1; i <= 85; i++) {
            vm.warp(T0 + i * 120);
            vm.prank(alice);
            uint40 s = engine.buy(key, 0, 1_000_000, 1, T0 + i * 120 + 60);
            vm.prank(alice);
            engine.sell(key, 0, s, 0, T0 + i * 120 + 60);
        }

        assertEq(engine.getTwap(key).ringCount, MarketConstants.RING_SIZE);
        vm.warp(key.cutoffTime);
        uint256 twapAtCutoff = engine.twapPrice0(key);

        // Trigger Void 7 days later -> frozen TWAP MUST match cutoffTime bit-for-bit
        vm.warp(key.cutoffTime + 7 days);
        engine.voidIfSourceTimeout(key);
        assertEq(engine.twapPrice0(key), twapAtCutoff, "TWAP drifted after 85-ckpt wraparound");
    }
}
