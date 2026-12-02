// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {EngineErrors} from "./errors/EngineErrors.sol";
import {IAgentIdAdapter} from "./interfaces/IAgentIdAdapter.sol";
import {IAdapterRegistry} from "./interfaces/IAdapterRegistry.sol";

/// @title AdapterRegistry
/// @notice Timelocked (48h), fail-closed Agent ID verification registry.
/// @dev Queried ONLY on `buy()` by Engine singletons. Exit paths NEVER call this contract.
contract AdapterRegistry is IAdapterRegistry {
    uint40 public constant ADAPTER_TIMELOCK = 48 hours;
    uint256 public constant ADAPTER_CALL_GAS = 50_000;
    uint256 public constant MAX_ADAPTERS = 8;

    address public admin;
    address public pendingAdmin;

    address[] private _adapters;
    mapping(address => bool) private _enabled;
    mapping(bytes32 => uint40) private _pendingChanges;

    modifier onlyAdmin() {
        if (msg.sender != admin) revert EngineErrors.Unauthorized("ADMIN");
        _;
    }

    constructor(address initialAdmin, address[] memory initialAdapters) {
        if (initialAdmin == address(0)) revert EngineErrors.ZeroAddress();
        uint256 len = initialAdapters.length;
        if (len > MAX_ADAPTERS) revert EngineErrors.MaxAdaptersReached();

        admin = initialAdmin;
        for (uint256 i; i < len;) {
            address adapter = initialAdapters[i];
            if (adapter == address(0)) revert EngineErrors.ZeroAddress();
            if (!_enabled[adapter]) {
                _enabled[adapter] = true;
                _adapters.push(adapter);
                emit AdapterChangeExecuted(adapter, true);
            }
            unchecked {
                ++i;
            }
        }
    }

    /// @notice Returns true if ANY enabled adapter verifies `account`.
    /// @dev Fail-closed & return-bomb safe: copies at most 32 bytes from each adapter.
    function isVerified(address account) external view returns (bool) {
        uint256 len = _adapters.length;
        bytes4 selector = IAgentIdAdapter.isAgent.selector;

        for (uint256 i = 0; i < len;) {
            address adapter = _adapters[i];
            bool verified;
            assembly ("memory-safe") {
                let ptr := mload(0x40)
                mstore(ptr, selector)
                mstore(add(ptr, 0x04), account)
                mstore(0x00, 0)
                let ok := staticcall(ADAPTER_CALL_GAS, adapter, ptr, 0x24, 0x00, 0x20)
                if and(ok, gt(returndatasize(), 0x1f)) {
                    verified := eq(mload(0x00), 1)
                }
            }
            if (verified) return true;
            unchecked {
                ++i;
            }
        }
        return false;
    }

    function adapters() external view returns (address[] memory) {
        return _adapters;
    }

    function isAdapterEnabled(address adapter) external view returns (bool) {
        return _enabled[adapter];
    }

    function pendingExecuteAfter(address adapter, bool enable) external view returns (uint40) {
        return _pendingChanges[_changeKey(adapter, enable)];
    }

    function scheduleAdapterChange(address adapter, bool enable) external onlyAdmin {
        if (adapter == address(0)) revert EngineErrors.ZeroAddress();
        if (_enabled[adapter] == enable) revert EngineErrors.AdapterStateUnchanged();
        if (enable && _adapters.length >= MAX_ADAPTERS) revert EngineErrors.MaxAdaptersReached();

        bytes32 changeKey = _changeKey(adapter, enable);
        if (_pendingChanges[changeKey] != 0) revert EngineErrors.ChangeAlreadyScheduled();

        uint40 executeAfter = uint40(block.timestamp) + ADAPTER_TIMELOCK;
        _pendingChanges[changeKey] = executeAfter;
        emit AdapterChangeScheduled(adapter, enable, executeAfter);
    }

    function executeAdapterChange(address adapter, bool enable) external {
        bytes32 changeKey = _changeKey(adapter, enable);
        uint40 readyAt = _pendingChanges[changeKey];
        if (readyAt == 0) revert EngineErrors.ChangeNotScheduled();
        if (block.timestamp < readyAt) revert EngineErrors.TimelockNotElapsed(readyAt);

        delete _pendingChanges[changeKey];

        if (enable) {
            if (_enabled[adapter]) revert EngineErrors.AdapterStateUnchanged();
            if (_adapters.length >= MAX_ADAPTERS) revert EngineErrors.MaxAdaptersReached();
            _enabled[adapter] = true;
            _adapters.push(adapter);
        } else {
            if (!_enabled[adapter]) revert EngineErrors.AdapterStateUnchanged();
            _enabled[adapter] = false;
            uint256 len = _adapters.length;
            for (uint256 i; i < len;) {
                if (_adapters[i] == adapter) {
                    _adapters[i] = _adapters[len - 1];
                    _adapters.pop();
                    break;
                }
                unchecked {
                    ++i;
                }
            }
        }
        emit AdapterChangeExecuted(adapter, enable);
    }

    function cancelAdapterChange(address adapter, bool enable) external onlyAdmin {
        bytes32 changeKey = _changeKey(adapter, enable);
        if (_pendingChanges[changeKey] == 0) revert EngineErrors.ChangeNotScheduled();
        delete _pendingChanges[changeKey];
        emit AdapterChangeCancelled(adapter, enable);
    }

    function transferAdmin(address nextAdmin) external onlyAdmin {
        if (nextAdmin == address(0)) revert EngineErrors.ZeroAddress();
        pendingAdmin = nextAdmin;
        emit AdminTransferStarted(admin, nextAdmin);
    }

    function acceptAdmin() external {
        if (msg.sender != pendingAdmin) revert EngineErrors.Unauthorized("PENDING_ADMIN");
        address prev = admin;
        admin = pendingAdmin;
        pendingAdmin = address(0);
        emit AdminTransferred(prev, admin);
    }

    function _changeKey(address adapter, bool enable) private pure returns (bytes32) {
        return keccak256(abi.encode(adapter, enable));
    }
}
