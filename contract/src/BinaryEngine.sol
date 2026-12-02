// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {EngineBase} from "./EngineBase.sol";
import {EngineErrors} from "./errors/EngineErrors.sol";
import {IAggregatorV3} from "./interfaces/IAggregatorV3.sol";
import {IBinaryEngine} from "./interfaces/IBinaryEngine.sol";
import {BinaryFpmmLib} from "./libraries/BinaryFpmmLib.sol";
import {BinaryTwapLib} from "./libraries/BinaryTwapLib.sol";
import {FeeMathLib} from "./libraries/FeeMathLib.sol";
import {LeakyBucketLib} from "./libraries/LeakyBucketLib.sol";
import {MarketKeyLib} from "./libraries/MarketKeyLib.sol";
import {
    BinaryPool,
    BinaryPosition,
    BinaryTwap,
    Dispute,
    MarketConstants,
    MarketKey,
    MarketStatus,
    Resolution,
    VaultState,
    VoidReason
} from "./types/MarketTypes.sol";

/// @title BinaryEngine
/// @notice V5.0 Immutable Singleton for BTC 1h/4h Chainlink price markets and binary trend markets.
/// @dev Zero proxy, zero delegatecall, zero unpause(), zero admin collateral withdrawal.
///      ADAPTER_REGISTRY is queried ONLY inside `buy()` (fail-closed). All exit paths are unstoppable.
contract BinaryEngine is EngineBase, IBinaryEngine {
    address public immutable BTC_USD_FEED;
    uint8 public immutable FEED_DECIMALS;
    uint40 public immutable FEED_MAX_STALENESS;

    // ---- Single-Slot Packed Storage ----
    mapping(bytes32 => BinaryPool) internal _pools; // 1 slot per market
    mapping(bytes32 => BinaryTwap) internal _twaps; // 1 slot per market
    mapping(bytes32 => uint256[32]) internal _rings; // 32 slots (64 checkpoints, 2/slot)
    mapping(bytes32 => mapping(address => BinaryPosition)) internal _positions; // 1 slot per trader

    constructor(
        address usdt_,
        address adapterRegistry_,
        address btcUsdFeed_,
        uint40 feedMaxStaleness_,
        address governance_,
        address keeper_,
        address guardian_,
        address resolver_,
        address arbiter_,
        uint48 maxOutflowPerWindow_,
        uint48 maxSeedPerMarket_
    )
        EngineBase(
            usdt_,
            adapterRegistry_,
            governance_,
            keeper_,
            guardian_,
            resolver_,
            arbiter_,
            maxOutflowPerWindow_,
            maxSeedPerMarket_
        )
    {
        if (btcUsdFeed_ == address(0)) revert EngineErrors.ZeroAddress();
        BTC_USD_FEED = btcUsdFeed_;
        FEED_DECIMALS = IAggregatorV3(btcUsdFeed_).decimals();
        FEED_MAX_STALENESS = feedMaxStaleness_;
    }

    // =========================================================================
    // MARKET LAUNCH (SINGLE & BATCH)
    // =========================================================================

    function launchPriceMarket(MarketKey memory key) external onlyKeeper nonReentrant {
        _launchMarket(key, _readFreshStartPrice());
    }

    function launchPriceMarketBatch(MarketKey[] calldata keys) external onlyKeeper nonReentrant {
        _launchBatch(keys, _readFreshStartPrice());
    }

    function launchTrendMarket(MarketKey memory key) external onlyKeeper nonReentrant {
        _launchMarket(key, key.startPrice);
    }

    function launchTrendMarketBatch(MarketKey[] calldata keys) external onlyKeeper nonReentrant {
        _launchBatch(keys, 0);
    }

    function _launchBatch(MarketKey[] calldata keys, uint256 latestPrice) private {
        uint256 len = keys.length;
        if (len == 0) revert EngineErrors.ZeroAmount();
        for (uint256 i = 0; i < len;) {
            _launchMarket(keys[i], latestPrice);
            unchecked {
                ++i;
            }
        }
    }

    function _readFreshStartPrice() private view returns (uint256) {
        (, int256 answer,, uint256 updatedAt,) = IAggregatorV3(BTC_USD_FEED).latestRoundData();
        if (answer <= 0) revert EngineErrors.InvalidAnswer();
        if (
            updatedAt == 0 || updatedAt > block.timestamp
                || block.timestamp - updatedAt > FEED_MAX_STALENESS
        ) {
            revert EngineErrors.StaleFeed();
        }
        return uint256(answer);
    }

    function _launchMarket(MarketKey memory key, uint256 latestPrice) private {
        bool isPrice = latestPrice != 0;
        if (isPrice) {
            if (key.marketType > MarketConstants.MARKET_TYPE_PRICE_BTC_4H) {
                revert EngineErrors.InvalidMarketType();
            }
        } else {
            if (key.marketType != MarketConstants.MARKET_TYPE_TREND_BINARY) {
                revert EngineErrors.InvalidMarketType();
            }
        }
        MarketKeyLib.validateBinary(key, _vault.maxSeedPerMarket, block.timestamp);
        if (isPrice && key.startPrice != latestPrice) revert EngineErrors.StartPriceMismatch();

        bytes32 id = MarketKeyLib.hashMemory(key);
        if (_pools[id].status != uint8(MarketStatus.None)) {
            revert EngineErrors.MarketAlreadyExists(id);
        }

        uint48 r0;
        uint48 r1;
        uint40 v0;
        uint40 v1;
        if (isPrice) {
            r0 = key.seed;
            r1 = key.seed;
        } else {
            (r0, r1, v0, v1) =
                BinaryFpmmLib.calcSeed(key.seed, key.initialProbBps[0], key.initialProbBps[1]);
        }

        _debitVault(key.seed);

        _pools[id] = BinaryPool({
            reserve0: r0,
            reserve1: r1,
            collateral: key.seed,
            feeAcc: 0,
            pauseTime: 0,
            status: uint8(MarketStatus.Active),
            flags: 0,
            outcome: 0
        });
        _twaps[id] = BinaryTwapLib.init(_rings[id], v0, v1);

        MarketKeyLib.emitMarketCreated(id, key);
    }

    // =========================================================================
    // TRADING HOT PATH (BUY & SELL — SINGLE SLOAD/SSTORE PER SLOT)
    // =========================================================================

    function buy(
        MarketKey calldata key,
        uint8 outcome,
        uint48 collateralIn,
        uint40 minSharesOut,
        uint40 deadline
    ) external nonReentrant returns (uint40 sharesOut) {
        if (collateralIn < MarketConstants.MIN_TRADE_AMOUNT) {
            revert EngineErrors.BelowMinTradeAmount(collateralIn);
        }

        // ONLY call site of AdapterRegistry in the entire Engine (fail-closed)
        _requireVerifiedAgent(msg.sender);

        (bytes32 id, BinaryPool memory p) = _preTrade(key, outcome, deadline);

        BinaryPosition memory pos = _positions[id][msg.sender];
        uint256 newBasis;
        unchecked {
            newBasis = uint256(pos.netCostBasis) + uint256(collateralIn);
        }
        if (newBasis > key.maxPosition) {
            revert EngineErrors.MaxPositionExceeded(newBasis, key.maxPosition);
        }

        _updateTwap(id, key.startTime, key.cutoffTime, p.reserve0, p.reserve1);

        uint48 fee = _calcFee(key.marketType, key.startTime, key.cutoffTime, collateralIn);
        unchecked {
            uint48 netIn = collateralIn - fee;

            uint48 nr0;
            uint48 nr1;
            (sharesOut, nr0, nr1) = BinaryFpmmLib.calcBuy(p.reserve0, p.reserve1, outcome, netIn);
            if (sharesOut < minSharesOut) {
                revert EngineErrors.SlippageExceeded(sharesOut, minSharesOut);
            }

            uint256 nextCollat = uint256(p.collateral) + uint256(netIn);
            uint256 nextFee = uint256(p.feeAcc) + uint256(fee);
            if (nextCollat > type(uint48).max || nextFee > type(uint48).max) {
                revert EngineErrors.Overflow();
            }

            p.reserve0 = nr0;
            p.reserve1 = nr1;
            p.collateral = uint48(nextCollat);
            p.feeAcc = uint48(nextFee);
            _pools[id] = p;

            if (outcome == 0) {
                uint256 s0 = uint256(pos.shares0) + uint256(sharesOut);
                if (s0 > type(uint40).max) revert EngineErrors.Overflow();
                pos.shares0 = uint40(s0);
            } else {
                uint256 s1 = uint256(pos.shares1) + uint256(sharesOut);
                if (s1 > type(uint40).max) revert EngineErrors.Overflow();
                pos.shares1 = uint40(s1);
            }
            pos.netCostBasis = uint40(newBasis);
            _positions[id][msg.sender] = pos;

            _pullUsdt(msg.sender, collateralIn);

            emit Trade(
                id,
                msg.sender,
                outcome,
                true,
                collateralIn,
                sharesOut,
                fee,
                BinaryFpmmLib.spotPrice0(nr0, nr1)
            );
        }
    }

    /// @notice Unstoppable exit path: NEVER calls AdapterRegistry.
    function sell(
        MarketKey calldata key,
        uint8 outcome,
        uint40 sharesIn,
        uint48 minCollateralOut,
        uint40 deadline
    ) external nonReentrant returns (uint48 collateralOut) {
        if (sharesIn == 0) revert EngineErrors.ZeroAmount();

        (bytes32 id, BinaryPool memory p) = _preTrade(key, outcome, deadline);

        BinaryPosition memory pos = _positions[id][msg.sender];
        uint40 held = outcome == 0 ? pos.shares0 : pos.shares1;
        if (sharesIn == type(uint40).max) sharesIn = held;
        if (sharesIn == 0 || sharesIn > held) revert EngineErrors.InsufficientShares();
        bool isFullExit = (sharesIn == held);

        _updateTwap(id, key.startTime, key.cutoffTime, p.reserve0, p.reserve1);

        (uint48 grossOut, uint48 nr0, uint48 nr1) =
            BinaryFpmmLib.calcSell(p.reserve0, p.reserve1, outcome, sharesIn);

        unchecked {
            uint48 fee = _calcFee(key.marketType, key.startTime, key.cutoffTime, grossOut);
            collateralOut = grossOut > fee ? grossOut - fee : 0;

            if (!isFullExit && collateralOut < MarketConstants.MIN_TRADE_AMOUNT) {
                revert EngineErrors.BelowMinTradeAmount(collateralOut);
            }
            if (collateralOut < minCollateralOut) {
                revert EngineErrors.SlippageExceeded(collateralOut, minCollateralOut);
            }

            uint256 nextFee = uint256(p.feeAcc) + uint256(fee);
            if (nextFee > type(uint48).max) revert EngineErrors.Overflow();

            p.reserve0 = nr0;
            p.reserve1 = nr1;
            p.collateral -= grossOut;
            p.feeAcc = uint48(nextFee);
            _pools[id] = p;

            if (outcome == 0) pos.shares0 = held - sharesIn;
            else pos.shares1 = held - sharesIn;

            pos.netCostBasis = pos.netCostBasis > collateralOut
                ? uint40(uint256(pos.netCostBasis) - uint256(collateralOut))
                : 0;
            _positions[id][msg.sender] = pos;

            if (collateralOut != 0) _pushUsdt(msg.sender, collateralOut);

            emit Trade(
                id,
                msg.sender,
                outcome,
                false,
                collateralOut,
                sharesIn,
                fee,
                BinaryFpmmLib.spotPrice0(nr0, nr1)
            );
        }
    }

    function _preTrade(MarketKey calldata key, uint8 outcome, uint40 deadline)
        private
        view
        returns (bytes32 id, BinaryPool memory p)
    {
        if (block.timestamp > deadline) revert EngineErrors.DeadlineExpired();
        if (outcome > 1) revert EngineErrors.InvalidOutcome(outcome);
        id = MarketKeyLib.hash(key);
        p = _pools[id];
        if (p.status == uint8(MarketStatus.None)) revert EngineErrors.MarketNotInitialized(id);
        if (p.status != uint8(MarketStatus.Active)) revert EngineErrors.MarketNotActive(p.status);
        if (block.timestamp < key.startTime) revert EngineErrors.TradingNotStarted();
        if (block.timestamp >= key.cutoffTime) revert EngineErrors.TradingClosed();
    }

    function _calcFee(uint8 mType, uint40 startTime, uint40 cutoffTime, uint48 amount)
        private
        view
        returns (uint48)
    {
        return FeeMathLib.computeFee(
            amount, FeeMathLib.feeBps(mType, startTime, cutoffTime, block.timestamp)
        );
    }

    function _updateTwap(bytes32 id, uint40 startTime, uint40 cutoffTime, uint48 r0, uint48 r1)
        private
    {
        BinaryTwapLib.updateStorage(
            _twaps[id],
            _rings[id],
            startTime,
            cutoffTime,
            BinaryFpmmLib.spotPrice0(r0, r1),
            block.timestamp
        );
    }

    // =========================================================================
    // PRICE MARKET RESOLUTION (2-CALL CHAINLINK + ROLLOVER + STALE VOID)
    // =========================================================================

    function resolvePriceMarketAndSweep(MarketKey memory key, uint80 roundId, bool isRollover)
        external
        nonReentrant
    {
        _resolvePriceMarket(key, roundId, isRollover);
    }

    function batchResolvePriceMarketAndSweep(
        MarketKey[] calldata keys,
        uint80[] calldata roundIds,
        bool[] calldata isRollovers
    ) external nonReentrant {
        uint256 len = keys.length;
        if (len == 0 || len != roundIds.length || len != isRollovers.length) {
            revert EngineErrors.LengthMismatch();
        }
        for (uint256 i = 0; i < len;) {
            _resolvePriceMarket(keys[i], roundIds[i], isRollovers[i]);
            unchecked {
                ++i;
            }
        }
    }

    function _resolvePriceMarket(MarketKey memory key, uint80 roundId, bool isRollover) private {
        if (key.marketType > MarketConstants.MARKET_TYPE_PRICE_BTC_4H) {
            revert EngineErrors.InvalidMarketType();
        }
        if (block.timestamp < key.estimatedEndTime) revert EngineErrors.NotYetResolvable();

        bytes32 id = MarketKeyLib.hashMemory(key);
        BinaryPool storage p = _pools[id];
        uint8 st = p.status;
        if (st == uint8(MarketStatus.None)) revert EngineErrors.MarketNotInitialized(id);
        if (st != uint8(MarketStatus.Active)) revert EngineErrors.MarketNotActive(st);

        // Call 1: target round at or before estimatedEndTime
        (, int256 answer,, uint256 updatedAt,) = IAggregatorV3(BTC_USD_FEED).getRoundData(roundId);
        if (answer <= 0) revert EngineErrors.InvalidAnswer();
        if (updatedAt == 0 || updatedAt > key.estimatedEndTime) {
            revert EngineErrors.RoundNotBracketing();
        }
        if (key.estimatedEndTime - updatedAt > FEED_MAX_STALENESS) {
            revert EngineErrors.StaleFeed();
        }

        // Call 2: bracketing next round strictly after estimatedEndTime
        if (!isRollover) {
            (,,, uint256 nextUpdatedAt,) = IAggregatorV3(BTC_USD_FEED).getRoundData(roundId + 1);
            if (nextUpdatedAt <= key.estimatedEndTime) revert EngineErrors.RoundNotBracketing();
        } else {
            try IAggregatorV3(BTC_USD_FEED).getRoundData(roundId + 1) returns (
                uint80, int256, uint256, uint256 samePhaseNextTs, uint80
            ) {
                if (samePhaseNextTs != 0) revert EngineErrors.RoundNotBracketing();
            } catch {}

            uint80 nextPhaseRound = ((uint80(roundId >> 64) + 1) << 64) | uint80(1);
            (,,, uint256 rolloverUpdatedAt,) =
                IAggregatorV3(BTC_USD_FEED).getRoundData(nextPhaseRound);
            if (rolloverUpdatedAt <= key.estimatedEndTime) {
                revert EngineErrors.RoundNotBracketing();
            }
        }

        uint256 endPrice = uint256(answer);
        uint8 winner =
            endPrice >= key.startPrice ? MarketConstants.OUTCOME_UP : MarketConstants.OUTCOME_DOWN;

        p.status = uint8(MarketStatus.Final);
        p.outcome = winner;

        emit MarketFinalized(id, winner, endPrice);
        _sweepCore(id);
    }

    function voidIfStale(MarketKey memory key) external nonReentrant {
        if (key.marketType > MarketConstants.MARKET_TYPE_PRICE_BTC_4H) {
            revert EngineErrors.InvalidMarketType();
        }
        _voidIfTimeout(key, VoidReason.StaleFeed);
    }

    function voidIfSourceTimeout(MarketKey memory key) external nonReentrant {
        if (key.marketType != MarketConstants.MARKET_TYPE_TREND_BINARY) {
            revert EngineErrors.InvalidMarketType();
        }
        _voidIfTimeout(key, VoidReason.SourceTimeout);
    }

    function _voidIfTimeout(MarketKey memory key, VoidReason reason) private {
        if (block.timestamp < uint256(key.estimatedEndTime) + uint256(key.sourceTimeout)) {
            revert EngineErrors.TimeoutNotReached();
        }
        bytes32 id = MarketKeyLib.hashMemory(key);
        _requireStatus(id, MarketStatus.Active);
        _freezeVoidAndSweep(id, key, reason);
    }

    function _requireStatus(bytes32 id, MarketStatus expected) private view {
        uint8 st = _pools[id].status;
        if (st == uint8(MarketStatus.None)) revert EngineErrors.MarketNotInitialized(id);
        if (st != uint8(expected)) {
            if (expected == MarketStatus.Disputed) revert EngineErrors.NotDisputed();
            revert EngineErrors.MarketNotActive(st);
        }
    }

    // =========================================================================
    // TREND RESOLUTION, RAPID VOID, DISPUTE & LIVENESS (COLD PATHS)
    // =========================================================================

    function pause(MarketKey memory key) external onlyGuardian nonReentrant {
        bytes32 id = MarketKeyLib.hashMemory(key);
        _requireStatus(id, MarketStatus.Active);
        BinaryPool storage p = _pools[id];

        _updateTwap(id, key.startTime, key.cutoffTime, p.reserve0, p.reserve1);

        p.status = uint8(MarketStatus.Paused);
        p.pauseTime = uint40(block.timestamp);
        emit MarketPaused(id, uint40(block.timestamp));
    }

    function propose(MarketKey memory key, uint8 proposedOutcome, bytes32 evidenceHash)
        external
        nonReentrant
    {
        if (proposedOutcome > 1 && proposedOutcome != MarketConstants.VOID_OUTCOME) {
            revert EngineErrors.InvalidOutcome(proposedOutcome);
        }

        bytes32 id = MarketKeyLib.hashMemory(key);
        BinaryPool storage p = _pools[id];
        uint8 st = p.status;
        if (st == uint8(MarketStatus.None)) revert EngineErrors.MarketNotInitialized(id);

        bool fromPaused = (st == uint8(MarketStatus.Paused));
        if (!fromPaused) {
            if (st != uint8(MarketStatus.Active)) revert EngineErrors.MarketNotActive(st);
        }
        // Non-VOID outcomes are only valid for trend markets at/after cutoffTime (fixes M-01 & M-02)
        if (proposedOutcome != MarketConstants.VOID_OUTCOME || !fromPaused) {
            if (key.marketType != MarketConstants.MARKET_TYPE_TREND_BINARY) {
                revert EngineErrors.InvalidMarketType();
            }
            if (block.timestamp < key.cutoffTime) revert EngineErrors.NotYetResolvable();
        }

        uint256 anchor = fromPaused ? uint256(p.pauseTime) : uint256(key.estimatedEndTime);
        bool isFallback = (block.timestamp >= anchor + MarketConstants.FALLBACK_PROPOSE_DELAY);
        if (!isFallback && msg.sender != resolver) revert EngineErrors.Unauthorized(ROLE_RESOLVER);

        uint48 bond = _computeBond(p.collateral, p.feeAcc);
        _lockBond(msg.sender, bond);

        bool isRapidVoid = fromPaused && (proposedOutcome == MarketConstants.VOID_OUTCOME);
        uint32 win = isRapidVoid ? MarketConstants.RAPID_VOID_WINDOW : key.disputeWindow;
        if (win == 0) win = MarketConstants.RAPID_VOID_WINDOW;

        p.status = uint8(MarketStatus.Proposed);
        if (isRapidVoid) p.flags |= MarketConstants.FLAG_RAPID_VOID;
        if (isFallback) p.flags |= MarketConstants.FLAG_FALLBACK_PROPOSAL;

        _resolutions[id] = Resolution({
            proposer: msg.sender,
            proposedOutcome: proposedOutcome,
            proposalTime: uint40(block.timestamp),
            bond: bond
        });

        emit OutcomeProposed(
            id,
            msg.sender,
            proposedOutcome,
            bond,
            uint40(block.timestamp) + win,
            isFallback,
            evidenceHash
        );
    }

    function dispute(MarketKey memory key, bytes32 counterEvidenceHash) external nonReentrant {
        bytes32 id = MarketKeyLib.hashMemory(key);
        BinaryPool storage p = _pools[id];
        uint8 st = p.status;
        if (st == uint8(MarketStatus.None)) revert EngineErrors.MarketNotInitialized(id);
        if (st == uint8(MarketStatus.Disputed)) revert EngineErrors.AlreadyDisputed();
        if (st != uint8(MarketStatus.Proposed)) revert EngineErrors.MarketNotActive(st);

        Resolution storage res = _resolutions[id];
        if (msg.sender == res.proposer) revert EngineErrors.AlreadyProposed();
        if (block.timestamp > _disputeDeadline(key, p.flags, res.proposalTime)) {
            revert EngineErrors.DisputeWindowClosed();
        }

        uint48 bond = res.bond;
        _lockBond(msg.sender, bond);
        p.status = uint8(MarketStatus.Disputed);
        _disputes[id] =
            Dispute({disputer: msg.sender, disputeTime: uint40(block.timestamp), ruling: 0});

        emit OutcomeDisputed(id, msg.sender, bond, counterEvidenceHash);
    }

    function finalizeAndSweep(MarketKey memory key) external nonReentrant {
        bytes32 id = MarketKeyLib.hashMemory(key);
        _requireStatus(id, MarketStatus.Proposed);
        BinaryPool storage p = _pools[id];

        Resolution storage res = _resolutions[id];
        if (block.timestamp <= _disputeDeadline(key, p.flags, res.proposalTime)) {
            revert EngineErrors.DisputeWindowOpen();
        }

        address proposer = res.proposer;
        uint48 bond = res.bond;
        uint8 proposed = res.proposedOutcome;

        _unlockBond(proposer, bond);
        _creditBondFree(proposer, bond);

        uint48 feeAcc = p.feeAcc;
        if ((p.flags & MarketConstants.FLAG_FALLBACK_PROPOSAL) != 0 && feeAcc != 0) {
            unchecked {
                uint256 pct =
                    (uint256(feeAcc) * MarketConstants.FALLBACK_REWARD_BPS) / MarketConstants.BPS;
                uint256 target = pct > MarketConstants.PROPOSER_REWARD_TARGET
                    ? pct
                    : uint256(MarketConstants.PROPOSER_REWARD_TARGET);
                uint48 reward = target > feeAcc ? feeAcc : uint48(target);
                p.feeAcc = feeAcc - reward;
                _creditBondFree(proposer, reward);
            }
        }

        if (proposed == MarketConstants.VOID_OUTCOME) {
            _freezeVoidAndSweep(id, key, VoidReason.Proposal);
        } else {
            p.status = uint8(MarketStatus.Final);
            p.outcome = proposed;
            emit MarketFinalized(id, proposed, 0);
            _sweepCore(id);
        }
    }

    function arbitrateAndSweep(
        MarketKey memory key,
        uint8 rulingOutcome,
        bool refundBothBonds,
        bytes32 rulingHash
    ) external onlyArbiter nonReentrant {
        if (rulingOutcome > 1 && rulingOutcome != MarketConstants.VOID_OUTCOME) {
            revert EngineErrors.InvalidOutcome(rulingOutcome);
        }

        bytes32 id = MarketKeyLib.hashMemory(key);
        _requireStatus(id, MarketStatus.Disputed);
        BinaryPool storage p = _pools[id];

        Resolution storage res = _resolutions[id];
        Dispute storage disp = _disputes[id];
        address proposer = res.proposer;
        address disputerAddr = disp.disputer;
        uint48 bond = res.bond;
        disp.ruling = rulingOutcome;

        if (refundBothBonds) {
            _refundBothBonds(id, proposer, disputerAddr, bond);
        } else {
            _unlockBond(proposer, bond);
            _unlockBond(disputerAddr, bond);
            address winner = rulingOutcome == res.proposedOutcome ? proposer : disputerAddr;
            address loser = winner == proposer ? disputerAddr : proposer;
            unchecked {
                uint48 half = bond >> 1;
                uint48 vaultCut = bond - half;
                _creditBondFree(winner, bond + half);
                _creditVault(vaultCut);
                emit BondSettled(id, winner, loser, bond + half, vaultCut);
            }
        }

        emit Arbitrated(id, rulingOutcome, refundBothBonds, rulingHash);

        if (rulingOutcome == MarketConstants.VOID_OUTCOME) {
            _freezeVoidAndSweep(id, key, VoidReason.Arbiter);
        } else {
            p.status = uint8(MarketStatus.Final);
            p.outcome = rulingOutcome;
            emit MarketFinalized(id, rulingOutcome, 0);
            _sweepCore(id);
        }
    }

    function voidIfPauseExpired(MarketKey memory key) external nonReentrant {
        bytes32 id = MarketKeyLib.hashMemory(key);
        _requireStatus(id, MarketStatus.Paused);
        if (block.timestamp < uint256(_pools[id].pauseTime) + uint256(MarketConstants.PAUSE_EXPIRY))
        {
            revert EngineErrors.TimeoutNotReached();
        }
        _freezeVoidAndSweep(id, key, VoidReason.PauseExpired);
    }

    function voidIfArbiterTimeout(MarketKey memory key) external nonReentrant {
        bytes32 id = MarketKeyLib.hashMemory(key);
        _requireStatus(id, MarketStatus.Disputed);

        Dispute storage disp = _disputes[id];
        if (block.timestamp < uint256(disp.disputeTime) + uint256(MarketConstants.ARBITER_TIMEOUT))
        {
            revert EngineErrors.TimeoutNotReached();
        }

        Resolution storage res = _resolutions[id];
        _refundBothBonds(id, res.proposer, disp.disputer, res.bond);
        _freezeVoidAndSweep(id, key, VoidReason.ArbiterTimeout);
    }

    function _refundBothBonds(bytes32 id, address proposer, address disputerAddr, uint48 bond)
        private
    {
        _unlockBond(proposer, bond);
        _unlockBond(disputerAddr, bond);
        _creditBondFree(proposer, bond);
        _creditBondFree(disputerAddr, bond);
        emit BondSettled(id, address(0), address(0), bond, 0);
    }

    function sweep(MarketKey calldata key) external nonReentrant {
        bytes32 id = MarketKeyLib.hash(key);
        uint8 st = _pools[id].status;
        if (st == uint8(MarketStatus.None)) revert EngineErrors.MarketNotInitialized(id);
        if (st != uint8(MarketStatus.Final) && st != uint8(MarketStatus.Void)) {
            revert EngineErrors.MarketNotSettled(id);
        }
        _sweepCore(id);
    }

    // =========================================================================
    // UNSTOPPABLE REDEMPTION & BATCHING (ZERO ADAPTER CALLS)
    // =========================================================================

    function redeem(MarketKey calldata key) external nonReentrant returns (uint48) {
        return _redeemSingle(key, uint8(MarketStatus.Final));
    }

    function redeemVoid(MarketKey calldata key) external nonReentrant returns (uint48) {
        return _redeemSingle(key, uint8(MarketStatus.Void));
    }

    function _redeemSingle(MarketKey calldata key, uint8 expectedStatus)
        private
        returns (uint48 payout)
    {
        bytes32 id = MarketKeyLib.hash(key);
        if (_pools[id].status != expectedStatus) revert EngineErrors.MarketNotSettled(id);
        payout = _claimSingle(id);
        if (payout != 0) _pushUsdt(msg.sender, payout);
    }

    function redeemBatch(MarketKey[] calldata keys)
        external
        nonReentrant
        returns (uint48 totalPayout)
    {
        uint256 len = keys.length;
        if (len == 0) revert EngineErrors.ZeroAmount();

        uint256 acc;
        for (uint256 i = 0; i < len;) {
            bytes32 id = MarketKeyLib.hash(keys[i]);
            uint8 st = _pools[id].status;
            if (st != uint8(MarketStatus.Final) && st != uint8(MarketStatus.Void)) {
                revert EngineErrors.MarketNotSettled(id);
            }
            acc += uint256(_claimSingle(id));
            unchecked {
                ++i;
            }
        }
        if (acc > type(uint48).max) revert EngineErrors.Overflow();
        totalPayout = uint48(acc);
        if (totalPayout != 0) _pushUsdt(msg.sender, totalPayout);
    }

    function _claimSingle(bytes32 id) private returns (uint48 payout) {
        BinaryPosition storage pos = _positions[id][msg.sender];
        uint40 s0 = pos.shares0;
        uint40 s1 = pos.shares1;
        if (s0 == 0 && s1 == 0) return 0;

        delete _positions[id][msg.sender];

        BinaryPool storage p = _pools[id];
        bool isVoid = (p.status == uint8(MarketStatus.Void));
        unchecked {
            if (!isVoid) {
                payout = p.outcome == 0 ? uint48(s0) : uint48(s1);
            } else {
                uint256 twap0 = uint256(_twaps[id].cum0);
                uint256 twap1 = MarketConstants.PRICE_SCALE - twap0;
                payout = uint48(
                    FixedPointMathLib.mulDiv(uint256(s0), twap0, MarketConstants.PRICE_SCALE)
                        + FixedPointMathLib.mulDiv(uint256(s1), twap1, MarketConstants.PRICE_SCALE)
                );
            }

            if (payout != 0) p.collateral -= payout;
        }
        emit Redeemed(id, msg.sender, payout, isVoid);
    }

    // =========================================================================
    // INTERNAL SETTLEMENT & SWEEP HELPERS
    // =========================================================================

    function _computeTwap0(bytes32 id, MarketKey memory key, BinaryPool storage p)
        private
        view
        returns (uint256)
    {
        return BinaryTwapLib.computeTwap0(
            _twaps[id],
            _rings[id],
            key.startTime,
            key.cutoffTime,
            p.pauseTime,
            key.twapWindow,
            key.initialProbBps[0],
            BinaryFpmmLib.spotPrice0(p.reserve0, p.reserve1),
            block.timestamp
        );
    }

    function _freezeVoidAndSweep(bytes32 id, MarketKey memory key, VoidReason reason) private {
        BinaryPool storage p = _pools[id];
        uint256 frozenTwap0 = _computeTwap0(id, key, p);

        _twaps[id].cum0 = uint96(frozenTwap0);
        p.status = uint8(MarketStatus.Void);
        p.outcome = MarketConstants.VOID_OUTCOME;

        emit MarketVoided(id, uint8(reason), frozenTwap0);
        _sweepCore(id);
    }

    function _sweepCore(bytes32 id) private {
        BinaryPool storage p = _pools[id];
        uint8 fl = p.flags;
        if ((fl & MarketConstants.FLAG_SWEPT) != 0) return;

        BinaryTwap storage t = _twaps[id];
        uint48 toVault;
        unchecked {
            if (p.status == uint8(MarketStatus.Final)) {
                toVault = uint48(
                    p.outcome == 0
                        ? uint256(p.reserve0) + uint256(t.vaultShares0)
                        : uint256(p.reserve1) + uint256(t.vaultShares1)
                );
            } else {
                uint256 twap0 = uint256(t.cum0);
                uint256 twap1 = MarketConstants.PRICE_SCALE - twap0;
                toVault = uint48(
                    FixedPointMathLib.mulDiv(
                        uint256(p.reserve0) + uint256(t.vaultShares0),
                        twap0,
                        MarketConstants.PRICE_SCALE
                    )
                    + FixedPointMathLib.mulDiv(
                        uint256(p.reserve1) + uint256(t.vaultShares1),
                        twap1,
                        MarketConstants.PRICE_SCALE
                    )
                );
            }

            uint48 netFees = p.feeAcc;
            p.collateral -= toVault;
            p.feeAcc = 0;
            p.flags = fl | MarketConstants.FLAG_SWEPT;

            _creditVault(toVault + netFees);
            emit Swept(id, toVault, netFees, 0);
        }
    }

    function _computeBond(uint48 collateral, uint48 feeAcc) private pure returns (uint48) {
        uint256 colPart;
        unchecked {
            colPart = (uint256(collateral) * MarketConstants.BOND_BPS) / MarketConstants.BPS;
        }
        uint256 raw = feeAcc > colPart ? uint256(feeAcc) : colPart;
        if (raw < MarketConstants.BOND_FLOOR) return MarketConstants.BOND_FLOOR;
        if (raw > MarketConstants.BOND_CAP) return MarketConstants.BOND_CAP;
        return uint48(raw);
    }

    function _disputeDeadline(MarketKey memory key, uint8 flags, uint40 proposalTime)
        private
        pure
        returns (uint40)
    {
        uint32 win = (flags & MarketConstants.FLAG_RAPID_VOID) != 0
            ? MarketConstants.RAPID_VOID_WINDOW
            : key.disputeWindow;
        if (win == 0) win = MarketConstants.RAPID_VOID_WINDOW;
        return proposalTime + win;
    }

    // =========================================================================
    // VIEWS (FRESH-RPC /quote HELPERS)
    // =========================================================================

    function getPool(MarketKey calldata key) external view returns (BinaryPool memory) {
        return _pools[MarketKeyLib.hash(key)];
    }

    function getTwap(MarketKey calldata key) external view returns (BinaryTwap memory) {
        return _twaps[MarketKeyLib.hash(key)];
    }

    function getPosition(MarketKey calldata key, address trader)
        external
        view
        returns (BinaryPosition memory)
    {
        return _positions[MarketKeyLib.hash(key)][trader];
    }

    function spotPrice0(MarketKey calldata key) external view returns (uint256) {
        BinaryPool memory p = _pools[MarketKeyLib.hash(key)];
        return BinaryFpmmLib.spotPrice0(p.reserve0, p.reserve1);
    }

    function twapPrice0(MarketKey memory key) external view returns (uint256) {
        bytes32 id = MarketKeyLib.hashMemory(key);
        BinaryPool storage p = _pools[id];
        if (p.status == uint8(MarketStatus.Void)) return uint256(_twaps[id].cum0);
        return _computeTwap0(id, key, p);
    }

    function currentFeeBps(MarketKey memory key) external view returns (uint256) {
        return FeeMathLib.feeBps(key.marketType, key.startTime, key.cutoffTime, block.timestamp);
    }

    function resolution(MarketKey calldata key) external view returns (Resolution memory) {
        return _resolutions[MarketKeyLib.hash(key)];
    }

    function disputeInfo(MarketKey calldata key) external view returns (Dispute memory) {
        return _disputes[MarketKeyLib.hash(key)];
    }
}
