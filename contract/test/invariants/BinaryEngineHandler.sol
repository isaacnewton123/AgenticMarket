// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {BinaryEngine} from "../../src/BinaryEngine.sol";
import {MarketConstants, MarketKey} from "../../src/types/MarketTypes.sol";
import {MockUSDT18} from "../mocks/MockUSDT18.sol";

/// @title BinaryEngineHandler
/// @notice Stateful Foundry fuzzing handler with ghost accounting & bounded actor/key pools.
/// @dev Expanded with full buy/sell/resolve/dispute/redeem actions in Prompt 04.
contract BinaryEngineHandler is Test {
    BinaryEngine public immutable engine;
    MockUSDT18 public immutable usdt;
    address public immutable governance;

    address[] public actors;
    MarketKey[] public activeKeys;

    uint256 public ghostVaultDeposited;
    uint256 public ghostVaultWithdrawn;
    uint256 public ghostTotalBonds;

    constructor(BinaryEngine engine_, MockUSDT18 usdt_, address governance_) {
        engine = engine_;
        usdt = usdt_;
        governance = governance_;

        for (uint256 i = 1; i <= 4; i++) {
            address actor = address(uint160(0x1000 + i));
            actors.push(actor);
            usdt.mint(actor, 100_000 * 1e18);
            vm.prank(actor);
            usdt.approve(address(engine), type(uint256).max);
        }
        usdt.mint(governance, 1_000_000 * 1e18);
        vm.prank(governance);
        usdt.approve(address(engine), type(uint256).max);
    }

    function fundVault(uint48 amount) external {
        amount = uint48(bound(amount, MarketConstants.MIN_TRADE_AMOUNT, 10_000_000_000));
        vm.prank(governance);
        engine.fundVault(amount);
        ghostVaultDeposited += amount;
    }

    function withdrawVault(uint48 amount) external {
        uint48 bal = engine.vaultState().vaultBalance;
        if (bal == 0) return;
        amount = uint48(bound(amount, 1, bal));
        vm.prank(governance);
        try engine.withdrawVault(governance, amount) {
            ghostVaultWithdrawn += amount;
        } catch {}
    }

    function depositBond(uint256 actorSeed, uint48 amount) external {
        address actor = actors[bound(actorSeed, 0, actors.length - 1)];
        amount = uint48(bound(amount, MarketConstants.BOND_FLOOR, MarketConstants.BOND_CAP));
        vm.prank(actor);
        engine.depositBond(amount);
        ghostTotalBonds += amount;
    }

    function withdrawBond(uint256 actorSeed, uint48 amount) external {
        address actor = actors[bound(actorSeed, 0, actors.length - 1)];
        uint48 free = engine.bondAccount(actor).bondFree;
        if (free == 0) return;
        amount = uint48(bound(amount, 1, free));
        vm.prank(actor);
        engine.withdrawBond(amount);
        ghostTotalBonds -= amount;
    }

    function warpTime(uint32 delta) external {
        delta = uint32(bound(delta, 0, 2 days));
        vm.warp(block.timestamp + delta);
    }
}
