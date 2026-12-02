// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ReentrancyGuardTransient} from "solady/utils/ReentrancyGuardTransient.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {EngineErrors} from "./errors/EngineErrors.sol";
import {IAdapterRegistry} from "./interfaces/IAdapterRegistry.sol";
import {IEngineBase} from "./interfaces/IBinaryEngine.sol";
import {LeakyBucketLib} from "./libraries/LeakyBucketLib.sol";
import {
    BondAccount,
    Dispute,
    MarketConstants,
    Resolution,
    VaultState
} from "./types/MarketTypes.sol";

interface IERC20Decimals {
    function decimals() external view returns (uint8);
}

/// @title EngineBase
/// @notice Abstract V5.0 base shared by BinaryEngine (V1) and MultiEngine (V1.1).
/// @dev 100% immutable: zero proxy, zero delegatecall, zero admin collateral withdrawal.
///      V1 (OD-12) maintains Vault & Bond internal ledgers only; traders settle direct wallet USDT.
abstract contract EngineBase is ReentrancyGuardTransient, IEngineBase {
    bytes32 public constant ROLE_GOVERNANCE = keccak256("GOVERNANCE");
    bytes32 public constant ROLE_KEEPER = keccak256("KEEPER");
    bytes32 public constant ROLE_GUARDIAN = keccak256("GUARDIAN");
    bytes32 public constant ROLE_RESOLVER = keccak256("RESOLVER");
    bytes32 public constant ROLE_ARBITER = keccak256("ARBITER");

    uint256 private constant REGISTRY_CALL_GAS = 250_000;

    // ---- Immutables ----
    address public immutable USDT;
    address public immutable ADAPTER_REGISTRY;

    // ---- Hot Vault Circuit Breaker (1 slot) ----
    VaultState internal _vault;

    // ---- Bond Ledger (1 slot per resolver/disputer) ----
    mapping(address => BondAccount) internal _bonds;

    // ---- Cold Resolution & Dispute Slots (1 slot each per marketId) ----
    mapping(bytes32 => Resolution) internal _resolutions;
    mapping(bytes32 => Dispute) internal _disputes;

    // ---- Roles ----
    address public governance;
    address public pendingGovernance;
    address public keeper;
    address public guardian;
    address public resolver;
    address public arbiter;

    event BaseBondDeposited(address indexed account, uint48 amount);
    event BaseBondWithdrawn(address indexed account, uint48 amount);
    event BaseVaultFunded(address indexed from, uint48 amount);
    event BaseVaultWithdrawn(address indexed to, uint48 amount);
    event BaseVaultLimitsUpdated(uint48 maxOutflowPerWindow, uint48 maxSeedPerMarket);
    event BaseRoleUpdated(bytes32 indexed role, address indexed account);

    modifier onlyGovernance() {
        if (msg.sender != governance) revert EngineErrors.Unauthorized(ROLE_GOVERNANCE);
        _;
    }

    modifier onlyKeeper() {
        if (msg.sender != keeper) revert EngineErrors.Unauthorized(ROLE_KEEPER);
        _;
    }

    modifier onlyGuardian() {
        if (msg.sender != guardian) revert EngineErrors.Unauthorized(ROLE_GUARDIAN);
        _;
    }

    modifier onlyArbiter() {
        if (msg.sender != arbiter) revert EngineErrors.Unauthorized(ROLE_ARBITER);
        _;
    }

    constructor(
        address usdt_,
        address adapterRegistry_,
        address governance_,
        address keeper_,
        address guardian_,
        address resolver_,
        address arbiter_,
        uint48 maxOutflowPerWindow_,
        uint48 maxSeedPerMarket_
    ) {
        if (
            usdt_ == address(0) || adapterRegistry_ == address(0) || governance_ == address(0)
                || keeper_ == address(0) || guardian_ == address(0) || resolver_ == address(0)
                || arbiter_ == address(0)
        ) {
            revert EngineErrors.ZeroAddress();
        }
        if (IERC20Decimals(usdt_).decimals() != 18) {
            revert EngineErrors.InvalidCollateralDecimals();
        }
        if (maxSeedPerMarket_ > type(uint40).max) revert EngineErrors.InvalidSeed();

        USDT = usdt_;
        ADAPTER_REGISTRY = adapterRegistry_;
        governance = governance_;
        keeper = keeper_;
        guardian = guardian_;
        resolver = resolver_;
        arbiter = arbiter_;

        _vault = VaultState({
            vaultBalance: 0,
            bucketLevel: 0,
            lastLeakTime: uint40(block.timestamp),
            maxOutflowPerWindow: maxOutflowPerWindow_,
            maxSeedPerMarket: maxSeedPerMarket_
        });
    }

    // ---- Vault & Bond Internal Ledgers ----

    function fundVault(uint48 amount) external nonReentrant {
        if (amount == 0) revert EngineErrors.ZeroAmount();
        VaultState memory v = _vault;
        uint256 nextBal = uint256(v.vaultBalance) + uint256(amount);
        if (nextBal > type(uint48).max) revert EngineErrors.Overflow();
        v.vaultBalance = uint48(nextBal);
        _vault = v;
        _pullUsdt(msg.sender, amount);
        emit BaseVaultFunded(msg.sender, amount);
    }

    function withdrawVault(address to, uint48 amount) external onlyGovernance nonReentrant {
        if (to == address(0)) revert EngineErrors.ZeroAddress();
        if (amount == 0) revert EngineErrors.ZeroAmount();
        VaultState memory v = _vault;
        if (amount > v.vaultBalance) revert EngineErrors.InsufficientVault();
        v = LeakyBucketLib.debit(v, amount, block.timestamp);
        v.vaultBalance -= amount;
        _vault = v;
        _pushUsdt(to, amount);
        emit BaseVaultWithdrawn(to, amount);
    }

    function depositBond(uint48 amount) external nonReentrant {
        if (amount == 0) revert EngineErrors.ZeroAmount();
        BondAccount memory b = _bonds[msg.sender];
        uint256 nextFree = uint256(b.bondFree) + uint256(amount);
        if (nextFree > type(uint48).max) revert EngineErrors.Overflow();
        b.bondFree = uint48(nextFree);
        _bonds[msg.sender] = b;
        _pullUsdt(msg.sender, amount);
        emit BaseBondDeposited(msg.sender, amount);
    }

    /// @notice Permissionless bond exit path. NEVER calls AdapterRegistry.
    function withdrawBond(uint48 amount) external nonReentrant {
        if (amount == 0) revert EngineErrors.ZeroAmount();
        BondAccount memory b = _bonds[msg.sender];
        if (amount > b.bondFree) revert EngineErrors.InsufficientBond(amount, b.bondFree);
        b.bondFree -= amount;
        _bonds[msg.sender] = b;
        _pushUsdt(msg.sender, amount);
        emit BaseBondWithdrawn(msg.sender, amount);
    }

    // ---- Governance ----

    function setVaultLimits(uint48 maxOutflowPerWindow_, uint48 maxSeedPerMarket_)
        external
        onlyGovernance
    {
        if (maxSeedPerMarket_ > type(uint40).max) revert EngineErrors.InvalidSeed();
        VaultState memory v = _vault;
        v.bucketLevel = LeakyBucketLib.previewLevel(v, block.timestamp);
        v.lastLeakTime = uint40(block.timestamp);
        v.maxOutflowPerWindow = maxOutflowPerWindow_;
        v.maxSeedPerMarket = maxSeedPerMarket_;
        _vault = v;
        emit BaseVaultLimitsUpdated(maxOutflowPerWindow_, maxSeedPerMarket_);
    }

    function setRole(bytes32 role, address account) external onlyGovernance {
        if (account == address(0)) revert EngineErrors.ZeroAddress();
        if (role == ROLE_KEEPER) keeper = account;
        else if (role == ROLE_GUARDIAN) guardian = account;
        else if (role == ROLE_RESOLVER) resolver = account;
        else if (role == ROLE_ARBITER) arbiter = account;
        else revert EngineErrors.Unauthorized(role);
        emit BaseRoleUpdated(role, account);
    }

    function transferGovernance(address nextGov) external onlyGovernance {
        if (nextGov == address(0)) revert EngineErrors.ZeroAddress();
        pendingGovernance = nextGov;
    }

    function acceptGovernance() external {
        if (msg.sender != pendingGovernance) revert EngineErrors.Unauthorized(ROLE_GOVERNANCE);
        governance = pendingGovernance;
        pendingGovernance = address(0);
        emit BaseRoleUpdated(ROLE_GOVERNANCE, governance);
    }

    // ---- Views ----

    function vaultState() external view returns (VaultState memory) {
        return _vault;
    }

    function bondAccount(address account) external view returns (BondAccount memory) {
        return _bonds[account];
    }

    // ---- Internal Helpers ----

    /// @dev Fail-closed & return-bomb safe Agent ID verification. MUST be called ONLY from `buy()`.
    function _requireVerifiedAgent(address account) internal view {
        address registry = ADAPTER_REGISTRY;
        bytes4 selector = IAdapterRegistry.isVerified.selector;
        bool verified;
        assembly {
            let ptr := mload(0x40)
            mstore(ptr, selector)
            mstore(add(ptr, 0x04), account)
            mstore(0x00, 0)
            let ok := staticcall(REGISTRY_CALL_GAS, registry, ptr, 0x24, 0x00, 0x20)
            if and(ok, gt(returndatasize(), 0x1f)) {
                verified := eq(mload(0x00), 1)
            }
        }
        if (!verified) revert EngineErrors.NotVerifiedAgent(account);
    }

    /// @dev Exact 1e12 boundary transfer in (zero 1-wei drift).
    function _pullUsdt(address from, uint48 units) internal {
        SafeTransferLib.safeTransferFrom(
            USDT, from, address(this), uint256(units) * MarketConstants.WEI_PER_UNIT
        );
    }

    /// @dev Exact 1e12 boundary transfer out (zero 1-wei drift).
    function _pushUsdt(address to, uint48 units) internal {
        SafeTransferLib.safeTransfer(USDT, to, uint256(units) * MarketConstants.WEI_PER_UNIT);
    }
}
