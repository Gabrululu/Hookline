// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title HooklineToken (HOOK)
/// @notice Testnet-only token paired with ETH in the Hookline pool. No value. Anyone can claim a small
///         amount from the faucet once per cooldown so they can swap through the hook.
contract HooklineToken is ERC20 {
    uint256 public constant FAUCET_AMOUNT = 1_000 ether;
    uint256 public constant FAUCET_COOLDOWN = 1 hours;

    mapping(address account => uint256 timestamp) public lastFaucetAt;

    error FaucetCooldown(uint256 availableAt);

    constructor(address initialHolder, uint256 initialSupply) ERC20("Hookline Test Token", "HOOK") {
        _mint(initialHolder, initialSupply);
    }

    function faucet() external {
        uint256 last = lastFaucetAt[msg.sender];
        if (last != 0 && block.timestamp < last + FAUCET_COOLDOWN) revert FaucetCooldown(last + FAUCET_COOLDOWN);
        lastFaucetAt[msg.sender] = block.timestamp;
        _mint(msg.sender, FAUCET_AMOUNT);
    }
}
