// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {ComplianceEngine} from "./ComplianceEngine.sol";

/// @title CompliantRWAToken
/// @notice ERC-20 A-Token stand-in with compliance hook on every transfer.
/// @dev requestId is the Cleanverse join key (IA... / WA...).
contract CompliantRWAToken is ERC20, ERC20Permit {
    bytes32 public immutable requestId;
    ComplianceEngine public immutable engine;

    error TransferBlocked(bytes32 reason);

    constructor(
        string memory name_,
        string memory symbol_,
        bytes32 requestId_,
        ComplianceEngine engine_,
        uint256 initialSupply,
        address initialHolder
    ) ERC20(name_, symbol_) ERC20Permit(name_) {
        requestId = requestId_;
        engine = engine_;
        if (initialSupply > 0 && initialHolder != address(0)) {
            _mint(initialHolder, initialSupply);
        }
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            (bool ok, bytes32 reason) = engine.checkTransfer(address(this), from, to, value);
            if (!ok) revert TransferBlocked(reason);
        }
        super._update(from, to, value);
    }
}
