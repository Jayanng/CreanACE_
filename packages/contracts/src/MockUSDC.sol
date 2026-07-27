// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title MockUSDC
/// @notice Demo stablecoin for secondary market quote asset.
contract MockUSDC is ERC20 {
    constructor(address minter) ERC20("Mock USDC", "mUSDC") {
        _mint(minter, 1_000_000_000e6);
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
