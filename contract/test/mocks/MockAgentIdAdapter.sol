// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IAgentIdAdapter} from "../../src/interfaces/IAgentIdAdapter.sol";

/// @title MockAgentIdAdapter
/// @notice Controllable adapter supporting verified/unverified, revert, OOG, and bad-return modes.
contract MockAgentIdAdapter is IAgentIdAdapter {
    enum Mode {
        Normal,
        ForceRevert,
        ForceOutOfGas,
        ForceMalformedReturn
    }

    Mode public mode;
    mapping(address => bool) public verified;

    function setVerified(address account, bool status) external {
        verified[account] = status;
    }

    function setMode(Mode newMode) external {
        mode = newMode;
    }

    function isAgent(address account) external view returns (bool) {
        if (mode == Mode.ForceRevert) revert("ADAPTER_DOWN");
        if (mode == Mode.ForceOutOfGas) {
            uint256 x;
            while (true) {
                unchecked {
                    ++x;
                }
            }
        }
        if (mode == Mode.ForceMalformedReturn) {
            assembly {
                mstore(0, 2) // Invalid bool (> 1)
                return(0, 32)
            }
        }
        return verified[account];
    }
}
