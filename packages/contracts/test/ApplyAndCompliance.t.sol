// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ATokenRegistry} from "../src/ATokenRegistry.sol";
import {AuditEmitter} from "../src/AuditEmitter.sol";
import {ComplianceEngine} from "../src/ComplianceEngine.sol";
import {ATokenFactory} from "../src/ATokenFactory.sol";
import {CompliantRWAToken} from "../src/CompliantRWAToken.sol";

/// @notice Backs the audit findings C1/C2 + the isBlackList semantics relied on by
/// the chain bridge in apps/api/src/chain/chain.service.ts.
contract ApplyAndComplianceTest is Test {
    ATokenRegistry registry;
    AuditEmitter audit;
    ComplianceEngine engine;
    ATokenFactory factory;

    address admin = address(this);
    address issuer = address(0xAA01);
    address seller = address(0xAA03);
    address buyer = address(0xAA02);

    bytes32 constant RID = keccak256("RID_A");
    bytes32 constant RID_OTHER = keccak256("RID_B");

    function setUp() public {
        registry = new ATokenRegistry(admin);
        audit = new AuditEmitter(admin);
        engine = new ComplianceEngine(admin, registry, audit);
        factory = new ATokenFactory(admin, registry, engine, audit);

        audit.grantRole(audit.EMITTER_ROLE(), address(engine));
        audit.grantRole(audit.EMITTER_ROLE(), address(factory));
        engine.grantRole(engine.FACTORY_ROLE(), address(factory));
        // createFromApply / bindFromApply use onlyRole(ISSUER_ROLE) on FACTORY,
        // not on the registry.
        factory.grantRole(factory.ISSUER_ROLE(), issuer);

        // Issuer must satisfy createFromApply's isEligible(msg.sender, 0, 0, 0, 0)
        // which requires tier > 0.
        _bind(issuer, keccak256("CV_ISSUER"), 99, 99, "US");
        // seller + buyer are generic compliant wallets with sufficient tier.
        _bind(seller, keccak256("CV_SELLER"), 50, 1, "US");
        _bind(buyer, keccak256("CV_BUYER"), 50, 1, "US");
    }

    function _bind(
        address who,
        bytes32 cvId,
        uint8 tier,
        uint8 subTier,
        string memory cc
    ) internal {
        registry.bindAPass(
            who,
            ATokenRegistry.APassCache({
                cvRecordId: cvId,
                tier: tier,
                subTier: subTier,
                group: bytes2(0),
                subGroup: bytes2(0),
                expirationTime: uint64(block.timestamp + 365 days),
                boundAt: 0,
                status: 1,
                countries: bytes(cc)
            })
        );
    }

    function _defaultRules() internal pure returns (ComplianceEngine.Rules memory) {
        return ComplianceEngine.Rules({
            minTier: 30,
            minSubTier: 0,
            allowedGroup: bytes2(0),
            allowedSubGroup: bytes2(0),
            lockupUntil: 0,
            maxHolders: 0,
            travelRuleRequired: false,
            isBlackList: false,
            countries: bytes("")
        });
    }

    function _whitelist(bytes memory cc)
        internal
        pure
        returns (ComplianceEngine.Rules memory)
    {
        return ComplianceEngine.Rules({
            minTier: 30,
            minSubTier: 0,
            allowedGroup: bytes2(0),
            allowedSubGroup: bytes2(0),
            lockupUntil: 0,
            maxHolders: 0,
            travelRuleRequired: false,
            isBlackList: false,
            countries: cc
        });
    }

    function _blacklist(bytes memory cc)
        internal
        pure
        returns (ComplianceEngine.Rules memory)
    {
        return ComplianceEngine.Rules({
            minTier: 30,
            minSubTier: 0,
            allowedGroup: bytes2(0),
            allowedSubGroup: bytes2(0),
            lockupUntil: 0,
            maxHolders: 0,
            travelRuleRequired: false,
            isBlackList: true,
            countries: cc
        });
    }

    /// @dev Deploy a fresh CompliantRWAToken with the given rule and a
    /// uniquely-derived requestId (so each test gets its own mapping slot).
    function _deployWith(ComplianceEngine.Rules memory rules)
        internal
        returns (address token, bytes32 rid)
    {
        rid = keccak256(
            abi.encodePacked(
                rules.countries,
                rules.isBlackList,
                rules.minTier,
                rules.lockupUntil,
                block.timestamp,
                gasleft()
            )
        );
        vm.prank(issuer);
        token = factory.createFromApply(
            rid,
            "ATOK-CASE",
            "ATC",
            1_000_000e6,
            rules,
            "cleanace://apply/case"
        );
    }

    // ────────────────────────────────────────────────────────────────
    // (1) createFromApply overwrite reverts
    // ────────────────────────────────────────────────────────────────

    function test_createFromApply_succeeds_first_time() public {
        vm.prank(issuer);
        address token = factory.createFromApply(
            RID,
            "ATOK-A",
            "ATA",
            1_000_000e6,
            _defaultRules(),
            "cleanace://apply/A"
        );
        assertEq(token, factory.tokenByRequestId(RID));
        assertEq(factory.requestIdByToken(token), RID);
        assertEq(factory.custodyURI(token), "cleanace://apply/A");
        assertEq(engine.ruleCount(token), 1);
    }

    function test_createFromApply_overwrite_reverts_with_exists() public {
        vm.prank(issuer);
        factory.createFromApply(
            RID,
            "ATOK-A",
            "ATA",
            1_000_000e6,
            _defaultRules(),
            "cleanace://apply/A"
        );

        // Same requestId, different params → must revert with the "exists" require.
        vm.prank(issuer);
        vm.expectRevert(bytes("exists"));
        factory.createFromApply(
            RID,
            "ATOK-B",
            "ATB",
            999e6,
            _defaultRules(),
            "cleanace://apply/A-bis"
        );
    }

    function test_createFromApply_overwrite_is_transaction_atomic() public {
        vm.prank(issuer);
        address firstToken = factory.createFromApply(
            RID,
            "ATOK-A",
            "ATA",
            1_000_000e6,
            _defaultRules(),
            "cleanace://apply/A"
        );

        // Force the revert by attempting a duplicate create.
        vm.prank(issuer);
        vm.expectRevert(bytes("exists"));
        factory.createFromApply(
            RID,
            "ATOK-B",
            "ATB",
            1,
            _defaultRules(),
            "x"
        );

        // Mapping MUST still resolve to the first deployment, with the
        // original name + custody URI. Proves EVM atomicity on revert.
        assertEq(factory.tokenByRequestId(RID), firstToken);
        assertEq(CompliantRWAToken(firstToken).name(), "ATOK-A");
        assertEq(factory.custodyURI(firstToken), "cleanace://apply/A");
    }

    function test_createFromApply_overwrite_does_not_pile_rules_on_first_token() public {
        // First deployment registers one rule row against its token.
        (address t, bytes32 rid) = _deployWith(_blacklist(bytes("US")));
        assertEq(engine.ruleCount(t), 1, "first deployment registers one rule row");

        // A duplicate createFromApply using the SAME requestId but a different
        // rules payload must revert BEFORE registerToken runs, so the rule
        // array stays at 1 with the ORIGINAL payload — not the new one.
        vm.prank(issuer);
        vm.expectRevert(bytes("exists"));
        factory.createFromApply(
            rid,
            "ATOK-DUP",
            "DUP",
            1,
            _whitelist(bytes("DE")),
            "uri"
        );

        // The exact-revert guarantee means the duplicate never reached
        // engine.registerToken. The rule array remains at length 1, AND the
        // first (and only) row must still be the original blacklist payload —
        // verifiable behaviorally: buyer is 'US', original is blacklist 'US'
        // → COUNTRY block. If the whitelist payload had been applied instead,
        // buyer 'US' against whitelist 'DE' would succeed.
        assertEq(engine.ruleCount(t), 1, "rule count must not double");
        (bool ok,) = engine.checkTransfer(t, seller, buyer, 1);
        assertFalse(
            ok,
            "original blacklist payload must still be active (not the rejected whitelist)"
        );
    }

    // ────────────────────────────────────────────────────────────────
    // (2) bindFromApply idempotency
    // ────────────────────────────────────────────────────────────────

    function _deployExternal(bytes32 saltSalt) internal returns (CompliantRWAToken) {
        return new CompliantRWAToken("EXT", "EXT", saltSalt, engine, 0, address(0));
    }

    function test_bindFromApply_succeeds_for_fresh_requestId() public {
        CompliantRWAToken ext = _deployExternal(keccak256("EXT_RID"));

        vm.prank(issuer);
        factory.bindFromApply(
            RID,
            address(ext),
            _defaultRules(),
            "cleanace://apply/ext-A"
        );

        assertEq(factory.tokenByRequestId(RID), address(ext));
        assertEq(factory.requestIdByToken(address(ext)), RID);
        assertEq(engine.ruleCount(address(ext)), 1);
    }

    function test_bindFromApply_reverts_on_zero_token() public {
        vm.prank(issuer);
        vm.expectRevert(bytes("zero"));
        factory.bindFromApply(RID, address(0), _defaultRules(), "u");
    }

    function test_bindFromApply_reverts_on_duplicate_requestId() public {
        CompliantRWAToken a = _deployExternal(keccak256("A_RID"));
        CompliantRWAToken b = _deployExternal(keccak256("B_RID"));

        vm.prank(issuer);
        factory.bindFromApply(RID, address(a), _defaultRules(), "u-a");

        // Different atoken, same requestId → must revert and preserve the
        // first binding (this is the recovery path's correctness anchor).
        vm.prank(issuer);
        vm.expectRevert(bytes("exists"));
        factory.bindFromApply(RID, address(b), _defaultRules(), "u-b");

        assertEq(factory.tokenByRequestId(RID), address(a), "first binding should stick");
    }

    function test_bindFromApply_does_not_double_register_rules() public {
        // require(tokenByRequestId[requestId] == 0, "exists") must fire
        // BEFORE engine.registerToken, so a duplicate bind never adds a
        // second rule row to the existing token.
        CompliantRWAToken a = _deployExternal(keccak256("A"));
        CompliantRWAToken b = _deployExternal(keccak256("B"));

        vm.prank(issuer);
        factory.bindFromApply(RID, address(a), _defaultRules(), "u-a");

        vm.prank(issuer);
        vm.expectRevert(bytes("exists"));
        factory.bindFromApply(RID, address(b), _defaultRules(), "u-b");

        assertEq(engine.ruleCount(address(a)), 1, "only the first binding's rule row exists");
        assertEq(engine.ruleCount(address(b)), 0, "the rejected token has no rule row");
    }

    /// @notice KNOWN CONTRACT GAP — documents the actual behavior of the factory.
    /// @dev ATokenFactory.bindFromApply only checks `tokenByRequestId[requestId] == 0`
    /// and does NOT guard the reverse direction `requestIdByToken[atoken]`. Calling it
    /// twice with the same pre-deployed atoken under two different requestIds
    /// therefore succeeds and silently overwrites `requestIdByToken[atoken]` —
    /// leaving the first mapping `tokenByRequestId[RID] -> ext` intact but
    /// inconsistent with `requestIdByToken[ext] -> RID_OTHER`.
    ///
    /// Until the factory is patched with a `requestIdByToken` guard (see
    /// audit finding CRITICAL-2), the bridge must NOT rely on the invariant
    /// "an atoken has at most one requestId". This test pins the current
    /// behavior so a future contract fix turns it red.
    function test_bindFromApply_documents_same_atoken_two_rids_gap() public {
        CompliantRWAToken ext = _deployExternal(keccak256("EXT"));

        vm.prank(issuer);
        factory.bindFromApply(RID, address(ext), _defaultRules(), "u1");

        // Second bind under a different requestId — currently SUCCEEDS (gap).
        vm.prank(issuer);
        factory.bindFromApply(RID_OTHER, address(ext), _defaultRules(), "u2");

        // Bidirectional mapping is now inconsistent on purpose, by contract design.
        assertEq(factory.tokenByRequestId(RID), address(ext), "RID still maps to ext");
        assertEq(
            factory.tokenByRequestId(RID_OTHER),
            address(ext),
            "RID_OTHER also maps to ext (gap)"
        );
        assertEq(
            factory.requestIdByToken(address(ext)),
            RID_OTHER,
            "requestIdByToken was overwritten to the second rid (gap)"
        );
        assertEq(engine.ruleCount(address(ext)), 2, "engine.registerToken adds a rule per call");
    }

    // ────────────────────────────────────────────────────────────────
    // (3) ComplianceEngine.checkTransfer isBlackList = true / false
    // ────────────────────────────────────────────────────────────────

    function test_whitelist_empty_countries_allows_anyone() public {
        // No countries on rule = no constraint.
        (address t,) = _deployWith(_whitelist(bytes("")));
        (bool ok, bytes32 reason) = engine.checkTransfer(t, seller, buyer, 100);
        assertTrue(ok);
        assertEq(reason, bytes32("OK"));
    }

    function test_whitelist_singleCountry_match_ok() public {
        (address t,) = _deployWith(_whitelist(bytes("US")));
        (bool ok,) = engine.checkTransfer(t, seller, buyer, 100);
        assertTrue(ok);
    }

    function test_whitelist_singleCountry_noMatch_blocks() public {
        // Buyer from "DE" fails whitelist for "US".
        _bind(buyer, keccak256("CV_DE"), 50, 1, "DE");
        (address t,) = _deployWith(_whitelist(bytes("US")));
        (bool ok, bytes32 reason) = engine.checkTransfer(t, seller, buyer, 100);
        assertFalse(ok);
        assertEq(reason, bytes32("COUNTRY"));
    }

    function test_whitelist_multiCountry_hit_on_any_member() public {
        // Whitelist "JPUS" — user "DE" intersects with neither → block.
        _bind(buyer, keccak256("CV_DE_2"), 50, 1, "DE");
        (address t,) = _deployWith(_whitelist(bytes("JPUS")));
        (bool ok, bytes32 reason) = engine.checkTransfer(t, seller, buyer, 100);
        assertFalse(ok);
        assertEq(reason, bytes32("COUNTRY"));
    }

    function test_whitelist_multiCountry_match_ok() public {
        // Whitelist "DEUS" — user "DE" is a member → allow.
        (address t,) = _deployWith(_whitelist(bytes("DEUS")));
        (bool ok,) = engine.checkTransfer(t, seller, buyer, 100);
        assertTrue(ok);
    }

    function test_blacklist_empty_countries_allows_anyone() public {
        // isBlackList=true with empty list = "deny nothing".
        (address t,) = _deployWith(_blacklist(bytes("")));
        (bool ok, bytes32 reason) = engine.checkTransfer(t, seller, buyer, 100);
        assertTrue(ok);
        assertEq(reason, bytes32("OK"));
    }

    function test_blacklist_singleCountry_hit_blocks() public {
        // Buyer "US" on blacklist "US" → block.
        (address t,) = _deployWith(_blacklist(bytes("US")));
        (bool ok, bytes32 reason) = engine.checkTransfer(t, seller, buyer, 100);
        assertFalse(ok);
        assertEq(reason, bytes32("COUNTRY"));
    }

    function test_blacklist_singleCountry_noHit_allows() public {
        _bind(buyer, keccak256("CV_DE_3"), 50, 1, "DE");
        // Buyer "DE" on blacklist "US" → not on list → allow.
        (address t,) = _deployWith(_blacklist(bytes("US")));
        (bool ok,) = engine.checkTransfer(t, seller, buyer, 100);
        assertTrue(ok);
    }

    function test_blacklist_multiCountry_one_hit_blocks() public {
        // Blacklist "JPUS" — buyer "US" is in the set → block.
        (address t,) = _deployWith(_blacklist(bytes("JPUS")));
        (bool ok, bytes32 reason) = engine.checkTransfer(t, seller, buyer, 100);
        assertFalse(ok);
        assertEq(reason, bytes32("COUNTRY"));
    }

    function test_blacklist_flips_semantics_vs_whitelist() public {
        // Same user ("US") + same countries ("US"); only isBlackList differs.
        ComplianceEngine.Rules memory w = _whitelist(bytes("US"));
        ComplianceEngine.Rules memory b = _blacklist(bytes("US"));

        (address tw,) = _deployWith(w);
        (bool okW,) = engine.checkTransfer(tw, seller, buyer, 100);
        assertTrue(okW, "whitelist allows user on list");

        (address tb,) = _deployWith(b);
        (bool okB,) = engine.checkTransfer(tb, seller, buyer, 100);
        assertFalse(okB, "blacklist blocks user on list");
    }

    function test_to_eligibility_check_runs_before_country() public {
        // Buyer tier (10) < rule.minTier (30); country would match.
        // Engine must surface TO_INELIGIBLE, NOT COUNTRY — order matters
        // because COUNTRY would let issuers bypass the tier gate for free.
        _bind(buyer, keccak256("CV_LOW"), 10, 0, "US");
        ComplianceEngine.Rules memory rules = ComplianceEngine.Rules({
            minTier: 30,
            minSubTier: 0,
            allowedGroup: bytes2(0),
            allowedSubGroup: bytes2(0),
            lockupUntil: 0,
            maxHolders: 0,
            travelRuleRequired: false,
            isBlackList: false,
            countries: bytes("US")
        });
        (address t,) = _deployWith(rules);
        (bool ok, bytes32 reason) = engine.checkTransfer(t, seller, buyer, 100);
        assertFalse(ok);
        assertEq(reason, bytes32("TO_INELIGIBLE"));
    }

    function test_paused_blocks_before_country_and_eligibility() public {
        (address t,) = _deployWith(_whitelist(bytes("US")));
        engine.setPaused(t, true);

        (bool ok, bytes32 reason) = engine.checkTransfer(t, seller, buyer, 100);
        assertFalse(ok);
        assertEq(reason, bytes32("PAUSED"));
    }
}
