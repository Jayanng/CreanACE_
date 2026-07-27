// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ATokenRegistry} from "./ATokenRegistry.sol";
import {AuditEmitter} from "./AuditEmitter.sol";
import {ComplianceEngine} from "./ComplianceEngine.sol";
import {CompliantRWAToken} from "./CompliantRWAToken.sol";

/// @title ATokenFactory
/// @notice Deploys (mock) or binds (live) A-Tokens keyed by Cleanverse requestId.
contract ATokenFactory is AccessControl {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    ATokenRegistry public immutable registry;
    ComplianceEngine public immutable engine;
    AuditEmitter public immutable audit;

    mapping(bytes32 => address) public tokenByRequestId;
    mapping(address => bytes32) public requestIdByToken;
    mapping(address => string) public custodyURI;

    event ATokenIssued(
        bytes32 requestId, address indexed token, address indexed issuer, string custodyURI_
    );

    constructor(
        address admin,
        ATokenRegistry registry_,
        ComplianceEngine engine_,
        AuditEmitter audit_
    ) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ISSUER_ROLE, admin);
        registry = registry_;
        engine = engine_;
        audit = audit_;
    }

    /// @notice Mock path: deploy CompliantRWAToken as stand-in for Cleanverse-issued A-Token.
    function createFromApply(
        bytes32 requestId,
        string calldata name,
        string calldata symbol,
        uint256 initialSupply,
        ComplianceEngine.Rules calldata rules,
        string calldata custodyURI_
    ) external onlyRole(ISSUER_ROLE) returns (address token) {
        require(tokenByRequestId[requestId] == address(0), "exists");
        require(
            registry.isEligible(msg.sender, 0, 0, bytes2(0), bytes2(0)),
            "issuer ineligible"
        );

        CompliantRWAToken t =
            new CompliantRWAToken(name, symbol, requestId, engine, initialSupply, msg.sender);
        token = address(t);

        engine.registerToken(token, rules);
        tokenByRequestId[requestId] = token;
        requestIdByToken[token] = requestId;
        custodyURI[token] = custodyURI_;

        audit.emitATokenIssued(requestId, token, msg.sender, custodyURI_);
        emit ATokenIssued(requestId, token, msg.sender, custodyURI_);
    }

    /// @notice Live path: bind Cleanverse-deployed atokenAddress without redeploying ERC-20.
    function bindFromApply(
        bytes32 requestId,
        address atoken,
        ComplianceEngine.Rules calldata rules,
        string calldata custodyURI_
    ) external onlyRole(ISSUER_ROLE) {
        require(tokenByRequestId[requestId] == address(0), "exists");
        require(atoken != address(0), "zero");
        engine.registerToken(atoken, rules);
        tokenByRequestId[requestId] = atoken;
        requestIdByToken[atoken] = requestId;
        custodyURI[atoken] = custodyURI_;
        audit.emitATokenIssued(requestId, atoken, msg.sender, custodyURI_);
        emit ATokenIssued(requestId, atoken, msg.sender, custodyURI_);
    }
}
