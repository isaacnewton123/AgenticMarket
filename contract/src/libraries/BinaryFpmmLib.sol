// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {EngineErrors} from "../errors/EngineErrors.sol";
import {MarketConstants} from "../types/MarketTypes.sol";

/// @title BinaryFpmmLib
/// @notice Overflow-free 6-decimal FPMM math for BinaryEngine using Solady FixedPointMathLib.
/// @dev All rounding strictly favors the pool (`k_after >= k_before`).
library BinaryFpmmLib {
    /// @notice Computes initial reserves and Vault-owned shares for unbalanced probability seeding.
    /// @dev Enforces `min(reserve0, reserve1) >= R_MIN` and complete-set conservation `r_i + v_i == seed`.
    function calcSeed(uint48 seed, uint16 prob0Bps, uint16 prob1Bps)
        internal
        pure
        returns (uint48 reserve0, uint48 reserve1, uint40 vaultShares0, uint40 vaultShares1)
    {
        if (
            uint256(prob0Bps) + uint256(prob1Bps) != MarketConstants.BPS || prob0Bps == 0
                || prob1Bps == 0 || seed > type(uint40).max
        ) {
            revert EngineErrors.InvalidSeedDistribution();
        }

        uint16 pMin = prob0Bps < prob1Bps ? prob0Bps : prob1Bps;
        reserve0 = uint48(FixedPointMathLib.mulDiv(uint256(seed), uint256(pMin), uint256(prob0Bps)));
        reserve1 = uint48(FixedPointMathLib.mulDiv(uint256(seed), uint256(pMin), uint256(prob1Bps)));

        if (reserve0 < MarketConstants.R_MIN || reserve1 < MarketConstants.R_MIN) {
            revert EngineErrors.InvalidSeedDistribution();
        }

        vaultShares0 = uint40(seed - reserve0);
        vaultShares1 = uint40(seed - reserve1);
    }

    /// @notice Marginal spot price of outcome 0 scaled to `PRICE_SCALE` (`1e9`).
    function spotPrice0(uint48 reserve0, uint48 reserve1) internal pure returns (uint256) {
        uint256 sum = uint256(reserve0) + uint256(reserve1);
        if (sum == 0) return 0;
        return FixedPointMathLib.mulDiv(uint256(reserve1), MarketConstants.PRICE_SCALE, sum);
    }

    /// @notice Computes shares out and post-trade reserves for a binary FPMM buy.
    /// @param netIn Collateral entering the pool AFTER fee deduction (6-dec units).
    function calcBuy(uint48 reserve0, uint48 reserve1, uint8 outcome, uint48 netIn)
        internal
        pure
        returns (uint40 sharesOut, uint48 newReserve0, uint48 newReserve1)
    {
        if (outcome > 1) revert EngineErrors.InvalidOutcome(outcome);
        if (netIn == 0) revert EngineErrors.ZeroAmount();

        uint256 rTarget = outcome == 0 ? uint256(reserve0) : uint256(reserve1);
        uint256 rOther = outcome == 0 ? uint256(reserve1) : uint256(reserve0);

        uint256 newROther = rOther + uint256(netIn);
        if (newROther > type(uint48).max) revert EngineErrors.Overflow();

        // Round target reserve UP so invariant k never decreases
        uint256 newRTarget = FixedPointMathLib.mulDivUp(rTarget, rOther, newROther);
        uint256 out = rTarget + uint256(netIn) - newRTarget;
        if (out > type(uint40).max) revert EngineErrors.Overflow();

        sharesOut = uint40(out);
        if (outcome == 0) {
            newReserve0 = uint48(newRTarget);
            newReserve1 = uint48(newROther);
        } else {
            newReserve0 = uint48(newROther);
            newReserve1 = uint48(newRTarget);
        }
    }

    /// @notice Computes gross collateral burned and post-trade reserves for a binary FPMM sell.
    /// @dev Solves `c^2 - (r0 + r1 + s) * c + s * rOther = 0` with pool-favorable rounding.
    function calcSell(uint48 reserve0, uint48 reserve1, uint8 outcome, uint40 sharesIn)
        internal
        pure
        returns (uint48 grossCollateralOut, uint48 newReserve0, uint48 newReserve1)
    {
        if (outcome > 1) revert EngineErrors.InvalidOutcome(outcome);
        if (sharesIn == 0) revert EngineErrors.ZeroAmount();

        uint256 rTarget = outcome == 0 ? uint256(reserve0) : uint256(reserve1);
        uint256 rOther = outcome == 0 ? uint256(reserve1) : uint256(reserve0);
        uint256 s = uint256(sharesIn);

        uint256 b = rTarget + rOther + s;
        uint256 disc = b * b - (4 * s * rOther);
        uint256 root = FixedPointMathLib.sqrt(disc);
        // Round sqrt UP so `c = (b - root) / 2` rounds DOWN (pool-favorable)
        if (root * root < disc) {
            unchecked {
                ++root;
            }
        }

        uint256 c = (b - root) >> 1;

        // Post-condition guard: enforce (rTarget + s - c) * (rOther - c) >= rTarget * rOther
        uint256 kBefore = rTarget * rOther;
        if ((rTarget + s - c) * (rOther - c) < kBefore && c > 0) {
            unchecked {
                --c;
            }
        }

        uint256 newRTarget = rTarget + s - c;
        uint256 newROther = rOther - c;
        if (newRTarget > type(uint48).max || c > type(uint48).max) revert EngineErrors.Overflow();

        grossCollateralOut = uint48(c);
        if (outcome == 0) {
            newReserve0 = uint48(newRTarget);
            newReserve1 = uint48(newROther);
        } else {
            newReserve0 = uint48(newROther);
            newReserve1 = uint48(newRTarget);
        }
    }
}
