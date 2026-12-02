// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {AdapterRegistry} from "../src/AdapterRegistry.sol";
import {BinaryEngine} from "../src/BinaryEngine.sol";
import {MockAgentIdAdapter} from "../test/mocks/MockAgentIdAdapter.sol";
import {MockChainlinkFeed} from "../test/mocks/MockChainlinkFeed.sol";
import {MockUSDT18} from "../test/mocks/MockUSDT18.sol";

/// @title DeployTestnet
/// @notice Dry-run ready local Anvil (31337) & BSC Testnet (97) deployment script.
/// @dev Strictly reverts on BSC Mainnet (chainId 56). Set DEPLOY_MOCKS=true on testnet/local to
///      deploy MockUSDT18, MockChainlinkFeed, and MockAgentIdAdapter automatically; otherwise pass
///      USDT_ADDRESS and BTC_USD_FEED_ADDRESS via environment variables.
contract DeployTestnet is Script {
    error MainnetBroadcastBlocked();
    error MissingRequiredAddress(string envName);

    function run() external {
        if (block.chainid == 56) revert MainnetBroadcastBlocked();

        address usdt = vm.envOr("USDT_ADDRESS", address(0));
        address btcUsdFeed = vm.envOr("BTC_USD_FEED_ADDRESS", address(0));
        address initialAdapter = vm.envOr("INITIAL_ADAPTER_ADDRESS", address(0));

        bool deployMocks = vm.envOr(
            "DEPLOY_MOCKS",
            block.chainid == 31_337 && usdt == address(0) && btcUsdFeed == address(0)
        );

        uint40 feedMaxStaleness = uint40(vm.envOr("FEED_MAX_STALENESS", uint256(7200)));
        address gov = vm.envOr("GOVERNANCE_ADDRESS", msg.sender);
        address keeper = vm.envOr("KEEPER_ADDRESS", gov);
        address guardian = vm.envOr("GUARDIAN_ADDRESS", gov);
        address resolver = vm.envOr("RESOLVER_ADDRESS", gov);
        address arbiter = vm.envOr("ARBITER_ADDRESS", gov);
        uint48 maxOutflow = uint48(vm.envOr("MAX_OUTFLOW_7D", uint256(2_500_000_000)));
        uint48 maxSeed = uint48(vm.envOr("MAX_SEED_PER_MARKET", uint256(500_000_000)));

        if (!deployMocks) {
            if (usdt == address(0)) revert MissingRequiredAddress("USDT_ADDRESS");
            if (btcUsdFeed == address(0)) revert MissingRequiredAddress("BTC_USD_FEED_ADDRESS");
        }

        vm.startBroadcast();

        if (deployMocks) {
            if (usdt == address(0)) {
                usdt = address(new MockUSDT18());
            }
            if (btcUsdFeed == address(0)) {
                MockChainlinkFeed mockFeed = new MockChainlinkFeed(8);
                mockFeed.setRound(1, 1, 95_000e8, block.timestamp);
                btcUsdFeed = address(mockFeed);
            }
            if (initialAdapter == address(0)) {
                initialAdapter = address(new MockAgentIdAdapter());
            }
        }

        address[] memory initialAdapters;
        if (initialAdapter != address(0)) {
            initialAdapters = new address[](1);
            initialAdapters[0] = initialAdapter;
        } else {
            initialAdapters = new address[](0);
        }

        AdapterRegistry registry = new AdapterRegistry(gov, initialAdapters);
        BinaryEngine engine = new BinaryEngine(
            usdt,
            address(registry),
            btcUsdFeed,
            feedMaxStaleness,
            gov,
            keeper,
            guardian,
            resolver,
            arbiter,
            maxOutflow,
            maxSeed
        );

        vm.stopBroadcast();

        console2.log("=== Agentic Market V5.0 Deployment Summary ===");
        console2.log("ChainId:         ", block.chainid);
        console2.log("DeployMocks:     ", deployMocks);
        console2.log("USDT:            ", usdt);
        console2.log("BtcUsdFeed:      ", btcUsdFeed);
        console2.log("InitialAdapter:  ", initialAdapter);
        console2.log("AdapterRegistry: ", address(registry));
        console2.log("BinaryEngine:    ", address(engine));
        console2.log("Governance:      ", gov);
        console2.log("Keeper:          ", keeper);
        console2.log("Guardian:        ", guardian);
        console2.log("Resolver:        ", resolver);
        console2.log("Arbiter:         ", arbiter);
        console2.log("MaxOutflow7d:    ", uint256(maxOutflow));
        console2.log("MaxSeedPerMarket:", uint256(maxSeed));
    }
}
