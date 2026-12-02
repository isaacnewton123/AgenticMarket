// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {EngineErrors} from "../errors/EngineErrors.sol";
import {MarketConstants, VaultState} from "../types/MarketTypes.sol";

/// @title LeakyBucketLib
/// @notice O(1) 1-slot rolling 7-day net Vault outflow circuit breaker (INV-10).
library LeakyBucketLib {
    /// @notice Computes the decayed bucket level at `nowTs` without mutating state.
    function previewLevel(VaultState memory v, uint256 nowTs) internal pure returns (uint48) {
        if (v.bucketLevel == 0 || nowTs <= v.lastLeakTime || v.maxOutflowPerWindow == 0) {
            return v.bucketLevel;
        }
        unchecked {
            uint256 elapsed = nowTs - uint256(v.lastLeakTime);
            if (elapsed >= MarketConstants.LEAK_WINDOW) return 0;

            uint256 leaked = FixedPointMathLib.mulDiv(
                uint256(v.maxOutflowPerWindow), elapsed, MarketConstants.LEAK_WINDOW
            );
            return leaked >= v.bucketLevel ? 0 : uint48(uint256(v.bucketLevel) - leaked);
        }
    }

    /// @notice Returns remaining outflow capacity available at `nowTs`.
    function availableOutflow(VaultState memory v, uint256 nowTs) internal pure returns (uint48) {
        unchecked {
            uint48 level = previewLevel(v, nowTs);
            return level >= v.maxOutflowPerWindow ? 0 : v.maxOutflowPerWindow - level;
        }
    }

    /// @notice Applies linear decay, checks capacity, and records an outflow `amount`.
    function debit(VaultState memory v, uint48 amount, uint256 nowTs)
        internal
        pure
        returns (VaultState memory)
    {
        unchecked {
            uint48 level = previewLevel(v, nowTs);
            uint48 available = level >= v.maxOutflowPerWindow ? 0 : v.maxOutflowPerWindow - level;
            if (amount > available) {
                revert EngineErrors.OutflowLimitExceeded(amount, available);
            }
            v.bucketLevel = level + amount;
            v.lastLeakTime = uint40(nowTs);
            return v;
        }
    }

    /// @notice Applies linear decay and credits net inflow `amount` (e.g., sweep return), saturating at 0.
    function credit(VaultState memory v, uint48 amount, uint256 nowTs)
        internal
        pure
        returns (VaultState memory)
    {
        unchecked {
            uint48 level = previewLevel(v, nowTs);
            v.bucketLevel = amount >= level ? 0 : level - amount;
            v.lastLeakTime = uint40(nowTs);
            return v;
        }
    }
}
