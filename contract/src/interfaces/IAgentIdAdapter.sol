// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title IAgentIdAdapter
/// @notice Adapter interface verifying whether an account holds a valid Agent ID.
interface IAgentIdAdapter {
    function isAgent(address account) external view returns (bool);
}
