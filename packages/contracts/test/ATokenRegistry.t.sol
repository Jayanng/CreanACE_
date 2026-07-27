// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ATokenRegistry} from "../src/ATokenRegistry.sol";

contract ATokenRegistryTest is Test {
    ATokenRegistry reg;
    address attestor = address(this);
    address user = address(0xBEEF);

    function setUp() public {
        reg = new ATokenRegistry(attestor);
    }

    function _bind(uint8 tier) internal {
        ATokenRegistry.APassCache memory rec = ATokenRegistry.APassCache({
            cvRecordId: keccak256("cv1"),
            tier: tier,
            subTier: 1,
            group: bytes2(0),
            subGroup: bytes2("AB"),
            expirationTime: uint64(block.timestamp + 365 days),
            boundAt: 0,
            status: 1,
            countries: bytes("US")
        });
        reg.bindAPass(user, rec);
    }

    function test_bindThenEligible() public {
        _bind(50);
        assertTrue(reg.isEligible(user, 30, 0, bytes2(0), bytes2(0)));
    }

    function test_strictlyGreaterRejectsEqualTier() public {
        _bind(30);
        // minTier=30 requires tier > 30
        assertFalse(reg.isEligible(user, 30, 0, bytes2(0), bytes2(0)));
    }

    function test_frozenNotEligible() public {
        _bind(50);
        reg.setStatus(user, 2);
        assertFalse(reg.isEligible(user, 30, 0, bytes2(0), bytes2(0)));
    }

    function test_minTierTooHigh() public {
        _bind(50);
        assertFalse(reg.isEligible(user, 60, 0, bytes2(0), bytes2(0)));
    }
}
