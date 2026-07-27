// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ATokenRegistry} from "./ATokenRegistry.sol";
import {AuditEmitter} from "./AuditEmitter.sol";

/// @title ComplianceEngine
/// @notice On-chain check that mirrors Cleanverse A-Token rule semantics.
contract ComplianceEngine is AccessControl {
    bytes32 public constant FACTORY_ROLE = keccak256("FACTORY_ROLE");

    struct Rules {
        uint8 minTier;
        uint8 minSubTier;
        bytes2 allowedGroup;
        bytes2 allowedSubGroup;
        uint64 lockupUntil;
        uint16 maxHolders;
        bool travelRuleRequired;
        bool isBlackList;
        bytes countries;
    }

    ATokenRegistry public immutable registry;
    AuditEmitter public immutable audit;

    mapping(address => Rules[]) public rulesFor;
    mapping(address => bool) public paused;
    mapping(address => uint16) public holderCount;

    constructor(address admin, ATokenRegistry registry_, AuditEmitter audit_) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        registry = registry_;
        audit = audit_;
    }

    function registerToken(address token, Rules calldata r) external onlyRole(FACTORY_ROLE) {
        rulesFor[token].push(r);
    }

    function addRule(address token, Rules calldata r) external onlyRole(DEFAULT_ADMIN_ROLE) {
        rulesFor[token].push(r);
    }

    function removeRule(address token, uint256 index) external onlyRole(DEFAULT_ADMIN_ROLE) {
        Rules[] storage arr = rulesFor[token];
        require(index < arr.length, "index");
        arr[index] = arr[arr.length - 1];
        arr.pop();
    }

    function setPaused(address token, bool p) external onlyRole(DEFAULT_ADMIN_ROLE) {
        paused[token] = p;
    }

    function ruleCount(address token) external view returns (uint256) {
        return rulesFor[token].length;
    }

    function checkTransfer(address token, address from, address to, uint256 amount)
        external
        returns (bool ok, bytes32 reason)
    {
        if (paused[token]) {
            reason = bytes32("PAUSED");
            audit.emitTransferChecked(token, from, to, amount, false, reason);
            return (false, reason);
        }

        Rules[] storage rules = rulesFor[token];
        for (uint256 i = 0; i < rules.length; i++) {
            Rules storage r = rules[i];

            if (to != address(0)) {
                if (
                    !registry.isEligible(
                        to, r.minTier, r.minSubTier, r.allowedGroup, r.allowedSubGroup
                    )
                ) {
                    reason = bytes32("TO_INELIGIBLE");
                    audit.emitTransferChecked(token, from, to, amount, false, reason);
                    return (false, reason);
                }
                if (!_countryOk(to, r)) {
                    reason = bytes32("COUNTRY");
                    audit.emitTransferChecked(token, from, to, amount, false, reason);
                    return (false, reason);
                }
            }

            // from eligibility skipped for mint (from==0)
            if (from != address(0)) {
                if (
                    !registry.isEligible(
                        from, r.minTier, r.minSubTier, r.allowedGroup, r.allowedSubGroup
                    )
                ) {
                    reason = bytes32("FROM_INELIGIBLE");
                    audit.emitTransferChecked(token, from, to, amount, false, reason);
                    return (false, reason);
                }
            }

            if (block.timestamp < r.lockupUntil) {
                reason = bytes32("LOCKUP");
                audit.emitTransferChecked(token, from, to, amount, false, reason);
                return (false, reason);
            }

            if (r.maxHolders > 0 && to != address(0) && IERC20(token).balanceOf(to) == 0) {
                if (holderCount[token] + 1 > r.maxHolders) {
                    reason = bytes32("MAX_HOLDERS");
                    audit.emitTransferChecked(token, from, to, amount, false, reason);
                    return (false, reason);
                }
            }
        }

        // holder bookkeeping best-effort
        if (from != address(0) && to != address(0)) {
            if (IERC20(token).balanceOf(from) == amount && holderCount[token] > 0) {
                holderCount[token] -= 1;
            }
            if (IERC20(token).balanceOf(to) == 0) {
                holderCount[token] += 1;
            }
        }

        reason = bytes32("OK");
        audit.emitTransferChecked(token, from, to, amount, true, reason);
        return (true, reason);
    }

    function _countryOk(address user, Rules storage r) internal view returns (bool) {
        if (r.countries.length == 0) return true;
        ATokenRegistry.APassCache memory rec = registry.getRecord(user);
        bytes memory userCountries = rec.countries;
        bool intersects = false;
        for (uint256 i = 0; i + 1 < r.countries.length; i += 2) {
            for (uint256 j = 0; j + 1 < userCountries.length; j += 2) {
                if (
                    r.countries[i] == userCountries[j]
                        && r.countries[i + 1] == userCountries[j + 1]
                ) {
                    intersects = true;
                    break;
                }
            }
            if (intersects) break;
        }
        if (r.isBlackList) return !intersects;
        return intersects;
    }
}
