// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ATokenRegistry} from "./ATokenRegistry.sol";
import {ComplianceEngine} from "./ComplianceEngine.sol";

/// @title SecondaryMarket
/// @notice Simple offer/take book with mandatory compliance pre-check.
contract SecondaryMarket is AccessControl {
    using SafeERC20 for IERC20;

    struct Offer {
        address seller;
        address token;
        uint256 amount;
        uint256 pricePerUnit;
        address quote;
        bool active;
    }

    ATokenRegistry public immutable registry;
    ComplianceEngine public immutable engine;

    uint256 public nextOfferId = 1;
    mapping(uint256 => Offer) public offers;

    event OfferCreated(
        uint256 indexed offerId,
        address indexed seller,
        address indexed token,
        uint256 amount,
        uint256 pricePerUnit,
        address quote
    );
    event OfferTaken(uint256 indexed offerId, address indexed buyer, uint256 amount, uint256 paid);
    event OfferCancelled(uint256 indexed offerId);

    constructor(address admin, ATokenRegistry registry_, ComplianceEngine engine_) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        registry = registry_;
        engine = engine_;
    }

    function createOffer(
        address token,
        uint256 amount,
        uint256 pricePerUnit,
        address quote
    ) external returns (uint256 offerId) {
        require(amount > 0, "amount");
        require(registry.isEligible(msg.sender, 20, 0, bytes2(0), bytes2(0)), "seller gate");
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);

        offerId = nextOfferId++;
        offers[offerId] = Offer({
            seller: msg.sender,
            token: token,
            amount: amount,
            pricePerUnit: pricePerUnit,
            quote: quote,
            active: true
        });
        emit OfferCreated(offerId, msg.sender, token, amount, pricePerUnit, quote);
    }

    function takeOffer(uint256 offerId, uint256 amount) external {
        Offer storage o = offers[offerId];
        require(o.active, "inactive");
        require(amount > 0 && amount <= o.amount, "amount");

        (bool ok,) = engine.checkTransfer(o.token, o.seller, msg.sender, amount);
        require(ok, "compliance");

        uint256 paid = (amount * o.pricePerUnit) / 1e18;
        IERC20(o.quote).safeTransferFrom(msg.sender, o.seller, paid);
        IERC20(o.token).safeTransfer(msg.sender, amount);

        o.amount -= amount;
        if (o.amount == 0) o.active = false;
        emit OfferTaken(offerId, msg.sender, amount, paid);
    }

    function cancelOffer(uint256 offerId) external {
        Offer storage o = offers[offerId];
        require(o.active, "inactive");
        require(o.seller == msg.sender, "not seller");
        o.active = false;
        IERC20(o.token).safeTransfer(o.seller, o.amount);
        o.amount = 0;
        emit OfferCancelled(offerId);
    }
}
