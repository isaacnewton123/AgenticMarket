// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {EngineErrors} from "./errors/EngineErrors.sol";
import {IAgentIdAdapter} from "./interfaces/IAgentIdAdapter.sol";

/// @title IERC721BalanceOf
/// @notice Minimal ERC-721 balance query interface used by AgentIdAdapter.
interface IERC721BalanceOf {
    function balanceOf(address owner) external view returns (uint256);
}

/// @title AgentIdAdapter
/// @notice Production Agent ID adapter for the SPACE ID `.ai` ERC-721 Agent ID registry on BSC Mainnet.
/// @dev Fully immutable and stateless after deployment (no owner, no setters, no try/catch fallback).
///      `AdapterRegistry` queries `isAgent` via a gas-capped staticcall and treats reverts, timeouts,
///      and malformed returns as unverified (fail-closed).
contract AgentIdAdapter is IAgentIdAdapter {
    /// @notice Address of the ERC-721 Agent ID registry contract (SPACE ID `.ai` on BSC Mainnet).
    address public immutable registry;

    /// @param registry_ Address of the ERC-721 Agent ID registry contract. Reverts on zero address.
    constructor(address registry_) {
        if (registry_ == address(0)) revert EngineErrors.ZeroAddress();
        registry = registry_;
    }

    /// @inheritdoc IAgentIdAdapter
    /// @dev Returns true when `account` holds at least one token in `registry`.
    function isAgent(address account) external view returns (bool) {
        return IERC721BalanceOf(registry).balanceOf(account) > 0;
    }
}
