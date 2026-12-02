// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {AdapterRegistry} from "../src/AdapterRegistry.sol";
import {BinaryEngine} from "../src/BinaryEngine.sol";

/// @title DeployTestnet
/// @notice Dry-run ready testnet/local deployment script. Explicitly blocks BSC Mainnet (chain 56).
contract DeployTestnet is Script {
    error MainnetBroadcastBlocked();

    function run() external {
        if (block.chainid == 56) revert MainnetBroadcastBlocked();

        address usdt = vm.envAddress("USDT_ADDRESS");
        address btcUsdFeed = vm.envAddress("BTC_USD_FEED_ADDRESS");
        uint40 feedMaxStaleness = uint40(vm.envOr("FEED_MAX_STALENESS", uint256(7200)));
        address gov = vm.envAddress("GOVERNANCE_ADDRESS");
        address keeper = vm.envAddress("KEEPER_ADDRESS");
        address guardian = vm.envAddress("GUARDIAN_ADDRESS");
        address resolver = vm.envAddress("RESOLVER_ADDRESS");
        address arbiter = vm.envAddress("ARBITER_ADDRESS");
        uint48 maxOutflow = uint48(vm.envOr("MAX_OUTFLOW_7D", uint256(2_500_000_000)));
        uint48 maxSeed = uint48(vm.envOr("MAX_SEED_PER_MARKET", uint256(500_000_000)));

        address[] memory initialAdapters = new address[](0);

        vm.startBroadcast();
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

        console2.log("AdapterRegistry:", address(registry));
        console2.log("BinaryEngine:   ", address(engine));
    }
}
