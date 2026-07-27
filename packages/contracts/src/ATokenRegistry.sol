// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title ATokenRegistry
/// @notice Wallet ↔ A-Pass binding cache. Mirrors Cleanverse A-Pass fields on-chain.
/// @dev Eligibility uses STRICTLY GREATER THAN for tier/subTier (tier > minTier), matching Cooperate API.
contract ATokenRegistry is AccessControl {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");
    bytes32 public constant ATTESTOR_ROLE = keccak256("ATTESTOR_ROLE");

    struct APassCache {
        bytes32 cvRecordId;
        uint8 tier;
        uint8 subTier;
        bytes2 group;
        bytes2 subGroup;
        uint64 expirationTime;
        uint64 boundAt;
        uint8 status; // 1=Active, 2=Frozen
        bytes countries; // concatenated ISO-3166-1 alpha-2
    }

    mapping(address => APassCache) private _records;

    event APassBound(
        address indexed user,
        bytes32 cvRecordId,
        uint8 tier,
        uint8 subTier,
        uint64 expirationTime
    );
    event APassStatusChanged(address indexed user, uint8 status);

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ATTESTOR_ROLE, admin);
        _grantRole(ISSUER_ROLE, admin);
    }

    function bindAPass(address user, APassCache calldata rec) external onlyRole(ATTESTOR_ROLE) {
        APassCache storage s = _records[user];
        s.cvRecordId = rec.cvRecordId;
        s.tier = rec.tier;
        s.subTier = rec.subTier;
        s.group = rec.group;
        s.subGroup = rec.subGroup;
        s.expirationTime = rec.expirationTime;
        s.boundAt = uint64(block.timestamp);
        s.status = rec.status == 0 ? 1 : rec.status;
        s.countries = rec.countries;
        emit APassBound(user, rec.cvRecordId, rec.tier, rec.subTier, rec.expirationTime);
    }

    function setStatus(address user, uint8 status) external onlyRole(ATTESTOR_ROLE) {
        require(status == 1 || status == 2, "bad status");
        _records[user].status = status;
        emit APassStatusChanged(user, status);
    }

    /// @notice Cleanverse semantics: allowed only if tier > minTier and subTier > minSubTier.
    function isEligible(
        address user,
        uint8 minTier,
        uint8 minSubTier,
        bytes2 allowedGroup,
        bytes2 allowedSubGroup
    ) external view returns (bool) {
        APassCache storage r = _records[user];
        if (r.cvRecordId == bytes32(0)) return false;
        if (r.status == 2) return false;
        if (r.expirationTime != 0 && r.expirationTime < block.timestamp) return false;
        if (!(r.tier > minTier)) return false;
        if (!(r.subTier > minSubTier)) return false;
        if (allowedGroup != bytes2(0) && r.group != allowedGroup) return false;
        if (allowedSubGroup != bytes2(0) && r.subGroup != allowedSubGroup) return false;
        return true;
    }

    function getRecord(address user) external view returns (APassCache memory) {
        return _records[user];
    }
}
