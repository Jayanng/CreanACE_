// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {AuditEmitter} from "../src/AuditEmitter.sol";

contract AuditEmitterTest is Test {
    AuditEmitter audit;
    address admin = address(this);
    address stranger = address(0xBAD);

    function setUp() public {
        audit = new AuditEmitter(admin);
        audit.grantRole(audit.EMITTER_ROLE(), admin);
    }

    function test_emitterCanEmit() public {
        audit.emitTransferChecked(address(1), address(2), address(3), 100, true, bytes32("OK"));
    }

    function test_strangerCannotEmit() public {
        vm.prank(stranger);
        vm.expectRevert();
        audit.emitTransferChecked(address(1), address(2), address(3), 100, true, bytes32("OK"));
    }
}
