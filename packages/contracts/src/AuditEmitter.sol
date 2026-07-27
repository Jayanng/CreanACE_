// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title AuditEmitter
/// @notice Standardized events consumed by the NestJS indexer.
contract AuditEmitter is AccessControl {
    bytes32 public constant EMITTER_ROLE = keccak256("EMITTER_ROLE");

    event ATokenApplyResult(
        bytes32 requestId,
        bytes32 flowType,
        address indexed atoken,
        bytes32 applyStatus,
        bytes32 txHash
    );
    event TransferChecked(
        address indexed token,
        address indexed from,
        address indexed to,
        uint256 amount,
        bool allowed,
        bytes32 reason
    );
    event TravelRuleAttached(bytes32 txRef, bytes32 dataHash);
    event ATokenIssued(bytes32 requestId, address indexed token, address indexed issuer, string custodyURI);

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function emitATokenApplyResult(
        bytes32 requestId,
        bytes32 flowType,
        address atoken,
        bytes32 applyStatus,
        bytes32 txHash
    ) external onlyRole(EMITTER_ROLE) {
        emit ATokenApplyResult(requestId, flowType, atoken, applyStatus, txHash);
    }

    function emitTransferChecked(
        address token,
        address from,
        address to,
        uint256 amount,
        bool allowed,
        bytes32 reason
    ) external onlyRole(EMITTER_ROLE) {
        emit TransferChecked(token, from, to, amount, allowed, reason);
    }

    function emitTravelRuleAttached(bytes32 txRef, bytes32 dataHash) external onlyRole(EMITTER_ROLE) {
        emit TravelRuleAttached(txRef, dataHash);
    }

    function emitATokenIssued(
        bytes32 requestId,
        address token,
        address issuer,
        string calldata custodyURI
    ) external onlyRole(EMITTER_ROLE) {
        emit ATokenIssued(requestId, token, issuer, custodyURI);
    }
}
