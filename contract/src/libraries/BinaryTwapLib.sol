// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {BinaryTwap, MarketConstants} from "../types/MarketTypes.sol";

/// @title BinaryTwapLib
/// @notice N-1 (1 accumulator) 2-per-slot 64-checkpoint packed TWAP ring buffer with virtual `t_stop`.
/// @dev Ring storage is `uint256[32]`: each slot packs two 128-bit entries `(uint32 offset | uint96 cum0 << 32)`.
library BinaryTwapLib {
    uint256 private constant MASK_32 = type(uint32).max;
    uint256 private constant MASK_96 = type(uint96).max;
    uint256 private constant MASK_128 = type(uint128).max;

    /// @notice Initializes the TWAP header and writes checkpoint 0 at `(offset = 0, cum0 = 0)`.
    function init(uint256[32] storage ring, uint40 vaultShares0, uint40 vaultShares1)
        internal
        returns (BinaryTwap memory twap)
    {
        _writeCheckpoint(ring, 0, 0, 0);
        twap = BinaryTwap({
            cum0: 0,
            lastUpdateOff: 0,
            lastCkptOff: 0,
            ringHead: 1,
            ringCount: 1,
            vaultShares0: vaultShares0,
            vaultShares1: vaultShares1
        });
    }

    /// @notice Accumulates `preTradePrice0` up to `nowTs` and lazily writes a ring checkpoint every 120s.
    function update(
        BinaryTwap memory twap,
        uint256[32] storage ring,
        uint40 startTime,
        uint40 cutoffTime,
        uint256 preTradePrice0,
        uint256 nowTs
    ) internal returns (BinaryTwap memory) {
        uint256 cappedTs = nowTs < cutoffTime ? nowTs : uint256(cutoffTime);
        if (cappedTs <= startTime) return twap;

        unchecked {
            uint32 off = uint32(cappedTs - uint256(startTime));
            if (off > twap.lastUpdateOff) {
                uint256 dt = uint256(off - twap.lastUpdateOff);
                twap.cum0 = uint96(uint256(twap.cum0) + preTradePrice0 * dt);
                twap.lastUpdateOff = off;
            }

            if (off >= twap.lastCkptOff + MarketConstants.CHECKPOINT_INTERVAL) {
                _writeCheckpoint(ring, twap.ringHead, off, twap.cum0);
                twap.lastCkptOff = off;
                twap.ringHead = uint8((uint256(twap.ringHead) + 1) & 63);
                if (twap.ringCount < MarketConstants.RING_SIZE) ++twap.ringCount;
            }
            return twap;
        }
    }

    /// @notice Storage-in-place variant of `update` (avoids 7-field memory struct copy in BinaryEngine).
    function updateStorage(
        BinaryTwap storage twap,
        uint256[32] storage ring,
        uint40 startTime,
        uint40 cutoffTime,
        uint256 preTradePrice0,
        uint256 nowTs
    ) internal {
        uint256 cappedTs = nowTs < cutoffTime ? nowTs : uint256(cutoffTime);
        if (cappedTs <= startTime) return;

        unchecked {
            uint32 off = uint32(cappedTs - uint256(startTime));
            uint32 lastUp = twap.lastUpdateOff;
            uint96 cum = twap.cum0;
            if (off > lastUp) {
                cum = uint96(uint256(cum) + preTradePrice0 * uint256(off - lastUp));
                twap.cum0 = cum;
                twap.lastUpdateOff = off;
            }

            if (off >= twap.lastCkptOff + MarketConstants.CHECKPOINT_INTERVAL) {
                uint8 head = twap.ringHead;
                _writeCheckpoint(ring, head, off, cum);
                twap.lastCkptOff = off;
                twap.ringHead = uint8((uint256(head) + 1) & 63);
                uint8 cnt = twap.ringCount;
                if (cnt < MarketConstants.RING_SIZE) twap.ringCount = cnt + 1;
            }
        }
    }

    /// @notice Computes the virtual stop timestamp `t_stop = min(nowTs, cutoffTime, pauseTime if != 0)`.
    function virtualStopTime(uint40 cutoffTime, uint40 pauseTime, uint256 nowTs)
        internal
        pure
        returns (uint256 tStop)
    {
        tStop = nowTs < cutoffTime ? nowTs : uint256(cutoffTime);
        if (pauseTime != 0 && pauseTime < tStop) {
            tStop = uint256(pauseTime);
        }
    }

    /// @notice Computes TWAP of outcome 0 (scaled to `PRICE_SCALE`) frozen at virtual `t_stop`.
    function computeTwap0(
        BinaryTwap memory twap,
        uint256[32] storage ring,
        uint40 startTime,
        uint40 cutoffTime,
        uint40 pauseTime,
        uint32 twapWindow,
        uint16 initialProb0Bps,
        uint256 currentSpotPrice0,
        uint256 nowTs
    ) internal view returns (uint256) {
        uint256 tStop = virtualStopTime(cutoffTime, pauseTime, nowTs);
        if (tStop <= startTime) {
            return uint256(initialProb0Bps) * (MarketConstants.PRICE_SCALE / MarketConstants.BPS);
        }

        unchecked {
            uint32 stopOff = uint32(tStop - uint256(startTime));
            uint256 cumAtStop = uint256(twap.cum0);
            if (stopOff > twap.lastUpdateOff) {
                cumAtStop += currentSpotPrice0 * uint256(stopOff - twap.lastUpdateOff);
            }

            uint32 targetOff = stopOff > twapWindow ? stopOff - twapWindow : 0;
            (uint32 ckptOff, uint96 ckptCum) = _findCheckpoint(twap, ring, targetOff);

            if (stopOff <= ckptOff) {
                return
                    uint256(initialProb0Bps) * (MarketConstants.PRICE_SCALE / MarketConstants.BPS);
            }

            uint256 twap0 = (cumAtStop - uint256(ckptCum)) / uint256(stopOff - ckptOff);
            return twap0 > MarketConstants.PRICE_SCALE ? MarketConstants.PRICE_SCALE : twap0;
        }
    }

    /// @notice Packs `(offset, cum0)` into the low or high 128-bit half of `ring[index >> 1]`.
    function _writeCheckpoint(uint256[32] storage ring, uint8 index, uint32 offset, uint96 cum0)
        private
    {
        uint256 packed = uint256(offset) | (uint256(cum0) << 32);
        uint256 slotIdx = uint256(index) >> 1;
        uint256 word = ring[slotIdx];
        if ((index & 1) == 0) {
            word = (word & ~MASK_128) | packed;
        } else {
            word = (word & MASK_128) | (packed << 128);
        }
        ring[slotIdx] = word;
    }

    /// @notice Reads `(offset, cum0)` from logical ring slot `physicalIndex` (`0..63`).
    function readCheckpoint(uint256[32] storage ring, uint8 physicalIndex)
        internal
        view
        returns (uint32 offset, uint96 cum0)
    {
        uint256 word = ring[uint256(physicalIndex) >> 1];
        uint256 half = (physicalIndex & 1) == 0 ? (word & MASK_128) : (word >> 128);
        offset = uint32(half & MASK_32);
        cum0 = uint96((half >> 32) & MASK_96);
    }

    /// @notice Binary-searches the ring for the newest checkpoint with `offset <= targetOff`.
    function _findCheckpoint(BinaryTwap memory twap, uint256[32] storage ring, uint32 targetOff)
        private
        view
        returns (uint32 bestOff, uint96 bestCum)
    {
        uint8 count = twap.ringCount;
        if (count == 0) return (0, 0);

        uint8 oldestPhys = count < MarketConstants.RING_SIZE ? 0 : twap.ringHead;
        (uint32 oldestOff, uint96 oldestCum) = readCheckpoint(ring, oldestPhys);
        if (targetOff <= oldestOff) return (oldestOff, oldestCum);

        uint256 lo = 0;
        uint256 hi = uint256(count) - 1;
        bestOff = oldestOff;
        bestCum = oldestCum;

        while (lo <= hi) {
            uint256 mid = (lo + hi) >> 1;
            uint8 phys = uint8((uint256(oldestPhys) + mid) & 63);
            (uint32 off, uint96 cum) = readCheckpoint(ring, phys);
            if (off <= targetOff) {
                bestOff = off;
                bestCum = cum;
                lo = mid + 1;
            } else {
                if (mid == 0) break;
                hi = mid - 1;
            }
        }
    }
}
