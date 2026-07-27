// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {ATokenRegistry} from "../src/ATokenRegistry.sol";
import {AuditEmitter} from "../src/AuditEmitter.sol";
import {ComplianceEngine} from "../src/ComplianceEngine.sol";
import {ATokenFactory} from "../src/ATokenFactory.sol";
import {SecondaryMarket} from "../src/SecondaryMarket.sol";
import {MockUSDC} from "../src/MockUSDC.sol";

/// @notice Deploy core CleanACE stack to Monad testnet (or local anvil).
contract DeployScript is Script {
    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(pk);

        vm.startBroadcast(pk);

        ATokenRegistry registry = new ATokenRegistry(deployer);
        AuditEmitter audit = new AuditEmitter(deployer);
        ComplianceEngine engine = new ComplianceEngine(deployer, registry, audit);
        ATokenFactory factory = new ATokenFactory(deployer, registry, engine, audit);
        SecondaryMarket market = new SecondaryMarket(deployer, registry, engine);
        MockUSDC usdc = new MockUSDC(deployer);

        audit.grantRole(audit.EMITTER_ROLE(), address(engine));
        audit.grantRole(audit.EMITTER_ROLE(), address(factory));
        engine.grantRole(engine.FACTORY_ROLE(), address(factory));

        // optional attestor from env
        try vm.envAddress("ATTESTOR_ADDRESS") returns (address attestor) {
            registry.grantRole(registry.ATTESTOR_ROLE(), attestor);
        } catch {}

        vm.stopBroadcast();

        console2.log("ATokenRegistry", address(registry));
        console2.log("AuditEmitter", address(audit));
        console2.log("ComplianceEngine", address(engine));
        console2.log("ATokenFactory", address(factory));
        console2.log("SecondaryMarket", address(market));
        console2.log("MockUSDC", address(usdc));
    }
}
