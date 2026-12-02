// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {DeployMainnet} from "../script/DeployMainnet.s.sol";
import {AdapterRegistry} from "../src/AdapterRegistry.sol";
import {AgentIdAdapter} from "../src/AgentIdAdapter.sol";
import {BinaryEngine} from "../src/BinaryEngine.sol";
import {EngineErrors} from "../src/errors/EngineErrors.sol";
import {MockERC721Registry} from "./mocks/MockERC721Registry.sol";

contract AgentIdAdapterTest is Test {
    MockERC721Registry internal mockRegistry;
    AgentIdAdapter internal adapter;

    address internal admin = makeAddr("admin");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        mockRegistry = new MockERC721Registry();
        adapter = new AgentIdAdapter(address(mockRegistry));
    }

    function test_RegistryReturnsConstructorValue() public view {
        assertEq(adapter.registry(), address(mockRegistry));
    }

    function test_ConstructorRevertsOnZeroAddress() public {
        vm.expectRevert(EngineErrors.ZeroAddress.selector);
        new AgentIdAdapter(address(0));
    }

    function test_IsAgentReturnsFalseForNonHolder() public view {
        assertFalse(adapter.isAgent(alice));
    }

    function test_IsAgentReturnsTrueForSingleTokenHolder() public {
        mockRegistry.setBalance(alice, 1);
        assertTrue(adapter.isAgent(alice));
    }

    function test_IsAgentReturnsTrueForMultipleTokens() public {
        mockRegistry.setBalance(bob, 5);
        assertTrue(adapter.isAgent(bob));

        mockRegistry.setBalance(bob, type(uint256).max);
        assertTrue(adapter.isAgent(bob));
    }

    function testFuzz_IsAgentMatchesPositiveBalance(address account, uint256 balance) public {
        mockRegistry.setBalance(account, balance);
        assertEq(adapter.isAgent(account), balance > 0);
    }

    function test_IsAgentPropagatesRegistryRevertDirectly() public {
        mockRegistry.setShouldRevert(true);
        vm.expectRevert(bytes("REGISTRY_REVERT"));
        adapter.isAgent(alice);
    }

    function test_AdapterRegistryConstructorIntegrationAndFailClosed() public {
        address[] memory initial = new address[](1);
        initial[0] = address(adapter);
        AdapterRegistry adapterRegistry = new AdapterRegistry(admin, initial);

        assertTrue(adapterRegistry.isAdapterEnabled(address(adapter)));
        assertFalse(adapterRegistry.isVerified(alice));

        mockRegistry.setBalance(alice, 1);
        assertTrue(adapterRegistry.isVerified(alice));

        mockRegistry.setShouldRevert(true);
        assertFalse(adapterRegistry.isVerified(alice));
    }

    function test_DeployMainnetRevertsOffChainId56() public {
        DeployMainnet deployScript = new DeployMainnet();
        vm.expectRevert(
            abi.encodeWithSelector(DeployMainnet.InvalidChainId.selector, block.chainid)
        );
        deployScript.run();
    }

    function test_DeployMainnetDryRunOnChainId56() public {
        vm.chainId(56);
        DeployMainnet deployScript = new DeployMainnet();

        vm.etch(deployScript.USDT(), hex"00");
        vm.etch(deployScript.BTC_USD_FEED(), hex"00");
        vm.mockCall(
            deployScript.USDT(), abi.encodeWithSignature("decimals()"), abi.encode(uint8(18))
        );
        vm.mockCall(
            deployScript.BTC_USD_FEED(), abi.encodeWithSignature("decimals()"), abi.encode(uint8(8))
        );

        (AgentIdAdapter deployedAdapter, AdapterRegistry deployedRegistry, BinaryEngine engine) =
            deployScript.run();

        assertEq(deployedAdapter.registry(), deployScript.AGENT_ID_REGISTRY());
        assertTrue(deployedRegistry.isAdapterEnabled(address(deployedAdapter)));
        assertEq(deployedRegistry.adapters().length, 1);
        assertEq(engine.USDT(), deployScript.USDT());
        assertEq(engine.BTC_USD_FEED(), deployScript.BTC_USD_FEED());
        assertEq(engine.ADAPTER_REGISTRY(), address(deployedRegistry));
    }
}
