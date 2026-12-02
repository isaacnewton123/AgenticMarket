// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {AdapterRegistry} from "../../src/AdapterRegistry.sol";
import {EngineErrors} from "../../src/errors/EngineErrors.sol";
import {MockAgentIdAdapter} from "../mocks/MockAgentIdAdapter.sol";

contract AdapterRegistryTest is Test {
    AdapterRegistry internal registry;
    MockAgentIdAdapter internal adapterA;
    MockAgentIdAdapter internal adapterB;

    address internal admin = makeAddr("admin");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        adapterA = new MockAgentIdAdapter();
        adapterB = new MockAgentIdAdapter();

        address[] memory initial = new address[](1);
        initial[0] = address(adapterA);
        registry = new AdapterRegistry(admin, initial);
    }

    function test_InitialAdapterVerifiesAgent() public {
        assertFalse(registry.isVerified(alice));
        adapterA.setVerified(alice, true);
        assertTrue(registry.isVerified(alice));
        assertFalse(registry.isVerified(bob));
    }

    function test_FailClosedOnRevertOogAndMalformed() public {
        adapterA.setVerified(alice, true);

        adapterA.setMode(MockAgentIdAdapter.Mode.ForceRevert);
        assertFalse(registry.isVerified(alice));

        adapterA.setMode(MockAgentIdAdapter.Mode.ForceOutOfGas);
        assertFalse(registry.isVerified(alice));

        adapterA.setMode(MockAgentIdAdapter.Mode.ForceMalformedReturn);
        assertFalse(registry.isVerified(alice));
    }

    function test_Timelock48hScheduleExecuteAndFallbackAdapter() public {
        vm.prank(admin);
        registry.scheduleAdapterChange(address(adapterB), true);

        uint40 readyAt = registry.pendingExecuteAfter(address(adapterB), true);
        assertEq(readyAt, uint40(block.timestamp) + 48 hours);

        // Cannot execute early
        vm.expectRevert(abi.encodeWithSelector(EngineErrors.TimelockNotElapsed.selector, readyAt));
        registry.executeAdapterChange(address(adapterB), true);

        // Execute permissionlessly after 48h
        vm.warp(readyAt);
        vm.prank(bob);
        registry.executeAdapterChange(address(adapterB), true);

        assertTrue(registry.isAdapterEnabled(address(adapterB)));

        // Even if adapterA reverts, adapterB still verifies alice
        adapterA.setMode(MockAgentIdAdapter.Mode.ForceRevert);
        adapterB.setVerified(alice, true);
        assertTrue(registry.isVerified(alice));
    }

    function test_CancelScheduledChange() public {
        vm.startPrank(admin);
        registry.scheduleAdapterChange(address(adapterB), true);
        registry.cancelAdapterChange(address(adapterB), true);
        vm.stopPrank();

        assertEq(registry.pendingExecuteAfter(address(adapterB), true), 0);
        vm.expectRevert(EngineErrors.ChangeNotScheduled.selector);
        registry.executeAdapterChange(address(adapterB), true);
    }

    function test_DisableAdapterAfterTimelock() public {
        adapterA.setVerified(alice, true);
        vm.prank(admin);
        registry.scheduleAdapterChange(address(adapterA), false);

        vm.warp(block.timestamp + 48 hours);
        registry.executeAdapterChange(address(adapterA), false);

        assertFalse(registry.isAdapterEnabled(address(adapterA)));
        assertFalse(registry.isVerified(alice));
        assertEq(registry.adapters().length, 0);
    }

    function test_TwoStepAdminTransfer() public {
        vm.prank(admin);
        registry.transferAdmin(bob);
        assertEq(registry.admin(), admin);

        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(EngineErrors.Unauthorized.selector, bytes32("PENDING_ADMIN"))
        );
        registry.acceptAdmin();

        vm.prank(bob);
        registry.acceptAdmin();
        assertEq(registry.admin(), bob);
    }
}
