// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {BinaryEngine} from "../../src/BinaryEngine.sol";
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

/// @title BinaryEngineHandler
/// @notice Full cross-market stateful fuzzing handler using fuzzing-dictionary & fuzzing-obstacles patterns.
contract BinaryEngineHandler is Test {
    BinaryEngine public immutable engine;
    MockUSDT18 public immutable usdt;
    MockAgentIdAdapter public immutable adapter;
    MockChainlinkFeed public immutable feed;

    address public immutable gov;
    address public immutable keeper;
    address public immutable guardian;
    address public immutable resolver;
    address public immutable arbiter;

    address[] public actors;
    MarketKey[] public keys;

    uint64 internal roundSeq = 1;
    uint256 internal nextPrice = 95_000e8;
    uint256 internal trendNonce = 1;

    // Ghost accounting
    uint256 public ghostTotalMarkets;
    uint256 public ghostDonatedWei;
    bool public ghostAdapterBroken;

    constructor(
        BinaryEngine engine_,
        MockUSDT18 usdt_,
        MockAgentIdAdapter adapter_,
        MockChainlinkFeed feed_,
        address gov_,
        address keeper_,
        address guardian_,
        address resolver_,
        address arbiter_
    ) {
        engine = engine_;
        usdt = usdt_;
        adapter = adapter_;
        feed = feed_;
        gov = gov_;
        keeper = keeper_;
        guardian = guardian_;
        resolver = resolver_;
        arbiter = arbiter_;

        for (uint256 i = 1; i <= 6; i++) {
            address actor = address(uint160(0x2000 + i));
            actors.push(actor);
            usdt.mint(actor, 500_000 * 1e18);
            vm.prank(actor);
            usdt.approve(address(engine), type(uint256).max);
            // First 4 verified, last 2 unverified
            if (i <= 4) adapter.setVerified(actor, true);
        }

        usdt.mint(gov, 5_000_000 * 1e18);
        vm.prank(gov);
        usdt.approve(address(engine), type(uint256).max);

        usdt.mint(resolver, 500_000 * 1e18);
        vm.prank(resolver);
        usdt.approve(address(engine), type(uint256).max);
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    function keyCount() external view returns (uint256) {
        return keys.length;
    }

    function getKey(uint256 idx) external view returns (MarketKey memory) {
        return keys[idx];
    }

    // ---- Actions ----

    function fundVault(uint48 amount) external {
        amount = uint48(bound(amount, MarketConstants.MIN_TRADE_AMOUNT, 5_000_000_000));
        vm.prank(gov);
        engine.fundVault(amount);
    }

    function withdrawVault(uint48 amount) external {
        uint48 bal = engine.vaultState().vaultBalance;
        if (bal == 0) return;
        amount = uint48(bound(amount, 1, bal));
        vm.prank(gov);
        try engine.withdrawVault(gov, amount) {} catch {}
    }

    function launchPriceMarket(uint256 priceSeed) external {
        if (keys.length >= 24) return;
        // Align startTime to 1h boundary <= block.timestamp
        uint40 start = uint40((block.timestamp / 3600) * 3600);
        if (start == 0) return;
        nextPrice = bound(priceSeed, 50_000e8, 150_000e8);
        roundSeq++;
        feed.setRound(1, roundSeq, int256(nextPrice), block.timestamp);

        MarketKey memory k = MarketKey({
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
            startPrice: nextPrice,
            rulesHash: bytes32(trendNonce++)
        });

        vm.prank(keeper);
        try engine.launchPriceMarket(k) {
            keys.push(k);
            ghostTotalMarkets++;
        } catch {}
    }

    function launchTrendMarket(uint48 seed, uint16 p0) external {
        if (keys.length >= 24) return;
        seed = uint48(bound(seed, MarketConstants.MIN_SEED, 200_000_000));
        uint16 minP = seed >= MarketConstants.DEEP_SEED_THRESHOLD ? 1000 : 1500;
        uint16 maxP = seed >= MarketConstants.DEEP_SEED_THRESHOLD ? 9000 : 8500;
        p0 = uint16(bound(p0, minP, maxP));
        uint16 p1 = uint16(MarketConstants.BPS - p0);

        uint40 start = uint40(block.timestamp);
        MarketKey memory k = MarketKey({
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
            rulesHash: keccak256(abi.encode("TREND", trendNonce++))
        });

        vm.prank(keeper);
        try engine.launchTrendMarket(k) {
            keys.push(k);
            ghostTotalMarkets++;
        } catch {}
    }

    function buy(uint256 keyIdx, uint256 actorIdx, uint8 outcome, uint48 amount) external {
        if (keys.length == 0) return;
        MarketKey memory k = keys[bound(keyIdx, 0, keys.length - 1)];
        address actor = actors[bound(actorIdx, 0, actors.length - 1)];
        outcome = uint8(bound(outcome, 0, 1));
        amount = uint48(bound(amount, MarketConstants.MIN_TRADE_AMOUNT, 40_000_000));

        vm.prank(actor);
        try engine.buy(k, outcome, amount, 1, uint40(block.timestamp + 60)) {} catch {}
    }

    function sell(uint256 keyIdx, uint256 actorIdx, uint8 outcome, uint40 shares) external {
        if (keys.length == 0) return;
        MarketKey memory k = keys[bound(keyIdx, 0, keys.length - 1)];
        address actor = actors[bound(actorIdx, 0, actors.length - 1)];
        outcome = uint8(bound(outcome, 0, 1));

        BinaryPosition memory pos = engine.getPosition(k, actor);
        uint40 held = outcome == 0 ? pos.shares0 : pos.shares1;
        if (held == 0) return;
        shares = uint40(bound(shares, 1, held));

        vm.prank(actor);
        try engine.sell(k, outcome, shares, 0, uint40(block.timestamp + 60)) {} catch {}
    }

    function pauseMarket(uint256 keyIdx) external {
        if (keys.length == 0) return;
        MarketKey memory k = keys[bound(keyIdx, 0, keys.length - 1)];
        vm.prank(guardian);
        try engine.pause(k) {} catch {}
    }

    function resolveOrPropose(uint256 keyIdx, uint8 proposedOutcome, uint256 endPriceSeed)
        external
    {
        if (keys.length == 0) return;
        MarketKey memory k = keys[bound(keyIdx, 0, keys.length - 1)];
        BinaryPool memory p = engine.getPool(k);
        if (
            k.marketType <= MarketConstants.MARKET_TYPE_PRICE_BTC_4H
                && p.status == uint8(MarketStatus.Active)
        ) {
            if (block.timestamp < k.estimatedEndTime) return;
            uint256 ep = bound(endPriceSeed, 50_000e8, 150_000e8);
            roundSeq++;
            uint80 rEnd = feed.setRound(1, roundSeq, int256(ep), k.estimatedEndTime);
            roundSeq++;
            feed.setRound(1, roundSeq, int256(ep + 1e8), k.estimatedEndTime + 5);
            try engine.resolvePriceMarketAndSweep(k, rEnd, false) {} catch {}
        } else {
            uint8 o =
                proposedOutcome % 3 == 2 ? MarketConstants.VOID_OUTCOME : (proposedOutcome % 2);
            vm.prank(resolver);
            try engine.propose(k, o, keccak256("fuzz_ev")) {} catch {}
        }
    }

    function disputeOrFinalizeOrArbitrate(uint256 keyIdx, uint256 actorIdx, uint8 rulingSeed)
        external
    {
        if (keys.length == 0) return;
        MarketKey memory k = keys[bound(keyIdx, 0, keys.length - 1)];
        BinaryPool memory p = engine.getPool(k);
        if (p.status == uint8(MarketStatus.Proposed)) {
            if (rulingSeed % 2 == 0) {
                address actor = actors[bound(actorIdx, 0, actors.length - 1)];
                vm.prank(actor);
                try engine.dispute(k, keccak256("fuzz_dispute")) {} catch {}
            } else {
                try engine.finalizeAndSweep(k) {} catch {}
            }
        } else if (p.status == uint8(MarketStatus.Disputed)) {
            uint8 r = rulingSeed % 3 == 2 ? MarketConstants.VOID_OUTCOME : (rulingSeed % 2);
            bool refundBoth = (r == MarketConstants.VOID_OUTCOME) && (rulingSeed % 2 == 0);
            vm.prank(arbiter);
            try engine.arbitrateAndSweep(k, r, refundBoth, keccak256("fuzz_ruling")) {} catch {}
        }
    }

    function triggerTimeouts(uint256 keyIdx) external {
        if (keys.length == 0) return;
        MarketKey memory k = keys[bound(keyIdx, 0, keys.length - 1)];
        try engine.voidIfStale(k) {} catch {}
        try engine.voidIfSourceTimeout(k) {} catch {}
        try engine.voidIfPauseExpired(k) {} catch {}
        try engine.voidIfArbiterTimeout(k) {} catch {}
    }

    function redeem(uint256 keyIdx, uint256 actorIdx) external {
        if (keys.length == 0) return;
        MarketKey memory k = keys[bound(keyIdx, 0, keys.length - 1)];
        address actor = actors[bound(actorIdx, 0, actors.length - 1)];
        BinaryPool memory p = engine.getPool(k);
        vm.prank(actor);
        if (p.status == uint8(MarketStatus.Final)) {
            try engine.redeem(k) {} catch {}
        } else if (p.status == uint8(MarketStatus.Void)) {
            try engine.redeemVoid(k) {} catch {}
        }
    }

    function depositOrWithdrawBond(uint256 actorIdx, uint48 amt, bool isDeposit) external {
        address actor = actors[bound(actorIdx, 0, actors.length - 1)];
        if (isDeposit) {
            amt = uint48(bound(amt, MarketConstants.BOND_FLOOR, MarketConstants.BOND_CAP));
            vm.prank(actor);
            try engine.depositBond(amt) {} catch {}
        } else {
            uint48 free = engine.bondAccount(actor).bondFree;
            if (free == 0) return;
            amt = uint48(bound(amt, 1, free));
            vm.prank(actor);
            try engine.withdrawBond(amt) {} catch {}
        }
    }

    function toggleAdapterFailure(bool broken) external {
        ghostAdapterBroken = broken;
        adapter.setMode(
            broken ? MockAgentIdAdapter.Mode.ForceRevert : MockAgentIdAdapter.Mode.Normal
        );
    }

    function donateDustUsdt(uint256 weiAmt) external {
        weiAmt = bound(weiAmt, 1, 999_999_999_999); // sub-unit wei dust
        vm.prank(gov);
        if (usdt.transfer(address(engine), weiAmt)) {
            ghostDonatedWei += weiAmt;
        }
    }

    function warpTime(uint8 bucket) external {
        uint256[9] memory jumps =
            [uint256(0), 120, 600, 1800, 3600, 6 hours, 12 hours, 24 hours, 72 hours];
        vm.warp(block.timestamp + jumps[bucket % 9]);
    }
}
