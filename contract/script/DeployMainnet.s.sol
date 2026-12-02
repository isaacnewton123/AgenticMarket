// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {AdapterRegistry} from "../src/AdapterRegistry.sol";
import {AgentIdAdapter} from "../src/AgentIdAdapter.sol";
import {BinaryEngine} from "../src/BinaryEngine.sol";

/// @title DeployMainnet
/// @notice Dry-run-by-default BSC Mainnet (chainId 56) deployment script for Agentic Market V5.0.
/// @dev Deploys `AgentIdAdapter` first, passes it into `AdapterRegistry`'s constructor initial
///      adapter list so it is active immediately without the 48h timelock, then deploys
///      `BinaryEngine` wired to canonical BSC Mainnet USDT and Chainlink BTC/USD.
///      Defaults to simulation-only dry run; set `CONFIRM_MAINNET_BROADCAST=true` (with explicit
///      `GOVERNANCE_ADDRESS`) to enable `vm.startBroadcast()` / `vm.stopBroadcast()`.
contract DeployMainnet is Script {
    address public constant AGENT_ID_REGISTRY = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;
    address public constant USDT = 0x55d398326f99059fF775485246999027B3197955;
    address public constant BTC_USD_FEED = 0x264990fbd0A4796A3E3d8E37C4d5F87a3aCa5Ebf;

    error InvalidChainId(uint256 chainId);
    error MissingRequiredAddress(string envName);

    function run()
        external
        returns (AgentIdAdapter adapter, AdapterRegistry registry, BinaryEngine engine)
    {
        if (block.chainid != 56) revert InvalidChainId(block.chainid);

        bool confirmBroadcast = vm.envOr("CONFIRM_MAINNET_BROADCAST", false);
        uint40 feedMaxStaleness = uint40(vm.envOr("FEED_MAX_STALENESS", uint256(7200)));

        address explicitGov = vm.envOr("GOVERNANCE_ADDRESS", address(0));
        if (confirmBroadcast && explicitGov == address(0)) {
            revert MissingRequiredAddress("GOVERNANCE_ADDRESS");
        }

        address gov = explicitGov != address(0) ? explicitGov : msg.sender;
        address keeper = vm.envOr("KEEPER_ADDRESS", gov);
        address guardian = vm.envOr("GUARDIAN_ADDRESS", gov);
        address resolver = vm.envOr("RESOLVER_ADDRESS", gov);
        address arbiter = vm.envOr("ARBITER_ADDRESS", gov);
        uint48 maxOutflow = uint48(vm.envOr("MAX_OUTFLOW_7D", uint256(2_500_000_000)));
        uint48 maxSeed = uint48(vm.envOr("MAX_SEED_PER_MARKET", uint256(500_000_000)));

        if (confirmBroadcast) {
            vm.startBroadcast();
        }

        adapter = new AgentIdAdapter(AGENT_ID_REGISTRY);

        address[] memory initialAdapters = new address[](1);
        initialAdapters[0] = address(adapter);

        registry = new AdapterRegistry(gov, initialAdapters);
        engine = new BinaryEngine(
            USDT,
            address(registry),
            BTC_USD_FEED,
            feedMaxStaleness,
            gov,
            keeper,
            guardian,
            resolver,
            arbiter,
            maxOutflow,
            maxSeed
        );

        if (confirmBroadcast) {
            vm.stopBroadcast();
        }

        console2.log("=== Agentic Market V5.0 Mainnet Deployment Summary ===");
        console2.log("ChainId:          ", block.chainid);
        console2.log("BroadcastMode:    ", confirmBroadcast);
        console2.log("USDT:             ", USDT);
        console2.log("BtcUsdFeed:       ", BTC_USD_FEED);
        console2.log("AgentIdRegistry:  ", AGENT_ID_REGISTRY);
        console2.log("AgentIdAdapter:   ", address(adapter));
        console2.log("AdapterRegistry:  ", address(registry));
        console2.log("BinaryEngine:     ", address(engine));
        console2.log("Governance:       ", gov);
        console2.log("Keeper:           ", keeper);
        console2.log("Guardian:         ", guardian);
        console2.log("Resolver:         ", resolver);
        console2.log("Arbiter:          ", arbiter);
        console2.log("FeedMaxStaleness: ", uint256(feedMaxStaleness));
        console2.log("MaxOutflow7d:     ", uint256(maxOutflow));
        console2.log("MaxSeedPerMarket: ", uint256(maxSeed));
    }
}
