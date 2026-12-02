// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title MockERC721Registry
/// @notice Minimal controllable ERC-721 mock returning per-account token balances for adapter tests.
contract MockERC721Registry {
    mapping(address => uint256) private _balances;
    bool public shouldRevert;

    function setBalance(address account, uint256 balance) external {
        _balances[account] = balance;
    }

    function setShouldRevert(bool value) external {
        shouldRevert = value;
    }

    function balanceOf(address owner) external view returns (uint256) {
        if (shouldRevert) revert("REGISTRY_REVERT");
        return _balances[owner];
    }
}
