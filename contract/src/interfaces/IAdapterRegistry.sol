// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title IAdapterRegistry
/// @notice Timelocked, fail-closed Agent ID verification registry. Queried ONLY on `buy()`.
interface IAdapterRegistry {
    event AdapterChangeScheduled(address indexed adapter, bool enable, uint40 executeAfter);
    event AdapterChangeExecuted(address indexed adapter, bool enable);
    event AdapterChangeCancelled(address indexed adapter, bool enable);
    event AdminTransferStarted(address indexed currentAdmin, address indexed pendingAdmin);
    event AdminTransferred(address indexed previousAdmin, address indexed newAdmin);

    function isVerified(address account) external view returns (bool);
    function adapters() external view returns (address[] memory);
    function isAdapterEnabled(address adapter) external view returns (bool);
    function pendingExecuteAfter(address adapter, bool enable) external view returns (uint40);

    function scheduleAdapterChange(address adapter, bool enable) external;
    function executeAdapterChange(address adapter, bool enable) external;
    function cancelAdapterChange(address adapter, bool enable) external;

    function transferAdmin(address nextAdmin) external;
    function acceptAdmin() external;
}
