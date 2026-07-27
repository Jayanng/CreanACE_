// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {ATokenRegistry} from "../src/ATokenRegistry.sol";
import {AuditEmitter} from "../src/AuditEmitter.sol";
import {ComplianceEngine} from "../src/ComplianceEngine.sol";
import {ATokenFactory} from "../src/ATokenFactory.sol";
import {SecondaryMarket} from "../src/SecondaryMarket.sol";
import {MockUSDC} from "../src/MockUSDC.sol";

/// @notice Deploy core CleanACE stack to Monad testnet (or local anvil).
/// Writes packages/contracts/deployments/monad-testnet.json (or custom DEPLOY_OUT).
contract DeployScript is Script {
    using stdJson for string;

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

        address attestor = deployer;
        try vm.envAddress("ATTESTOR_ADDRESS") returns (address a) {
            attestor = a;
            if (a != deployer) {
                registry.grantRole(registry.ATTESTOR_ROLE(), a);
            }
        } catch {}

        vm.stopBroadcast();

        console2.log("Deployer", deployer);
        console2.log("Attestor", attestor);
        console2.log("ATokenRegistry", address(registry));
        console2.log("AuditEmitter", address(audit));
        console2.log("ComplianceEngine", address(engine));
        console2.log("ATokenFactory", address(factory));
        console2.log("SecondaryMarket", address(market));
        console2.log("MockUSDC", address(usdc));

        _writeDeployments(
            deployer,
            attestor,
            address(registry),
            address(audit),
            address(engine),
            address(factory),
            address(market),
            address(usdc)
        );
    }

    function _writeDeployments(
        address deployer,
        address attestor,
        address registry,
        address audit,
        address engine,
        address factory,
        address market,
        address usdc
    ) internal {
        string memory outPath = "deployments/monad-testnet.json";
        try vm.envString("DEPLOY_OUT") returns (string memory p) {
            if (bytes(p).length > 0) outPath = p;
        } catch {}

        string memory obj = "deploy";
        vm.serializeUint(obj, "chainId", block.chainid);
        vm.serializeUint(obj, "blockNumber", block.number);
        vm.serializeUint(obj, "timestamp", block.timestamp);
        vm.serializeAddress(obj, "deployer", deployer);
        vm.serializeAddress(obj, "attestor", attestor);
        vm.serializeAddress(obj, "ATokenRegistry", registry);
        vm.serializeAddress(obj, "AuditEmitter", audit);
        vm.serializeAddress(obj, "ComplianceEngine", engine);
        vm.serializeAddress(obj, "ATokenFactory", factory);
        vm.serializeAddress(obj, "SecondaryMarket", market);
        string memory finalJson = vm.serializeAddress(obj, "MockUSDC", usdc);

        vm.writeJson(finalJson, outPath);
        console2.log("Wrote", outPath);
    }
}
