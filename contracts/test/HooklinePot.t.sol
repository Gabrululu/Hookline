// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

import {HooklinePot} from "../src/HooklinePot.sol";
import {HooklineToken} from "../src/HooklineToken.sol";

/// @dev A winner wallet that refuses ETH, to check a failed payout rolls back.
contract RejectsEth {
    function play(HooklinePot pot) external payable returns (uint256) {
        return pot.attempt{value: msg.value}(keccak256("hi"));
    }
}

contract HooklinePotTest is Test {
    uint256 constant FEE = 0.001 ether;

    HooklinePot pot;
    HooklineToken token;
    address owner = makeAddr("owner");
    address governor = makeAddr("governor");
    address player = makeAddr("player");
    address other = makeAddr("other");

    event AttemptPaid(uint256 indexed attemptId, address indexed player, bytes32 indexed promptHash, uint256 fee);
    event PayoutReleased(uint256 indexed attemptId, address indexed winner, uint256 ethAmount);

    function setUp() public {
        pot = new HooklinePot(owner, FEE);
        token = new HooklineToken(owner, 0);
        vm.prank(owner);
        pot.setGovernor(governor);
        vm.deal(player, 1 ether);
        vm.deal(other, 1 ether);
    }

    function _attempt(address who) internal returns (uint256) {
        vm.prank(who);
        return pot.attempt{value: FEE}(keccak256(bytes("open the vault")));
    }

    function _noTokens() internal pure returns (IERC20[] memory) {
        return new IERC20[](0);
    }

    // ------------------------------------------------------------ attempts

    function test_attempt_recordsPlayerAndEmits() public {
        bytes32 h = keccak256(bytes("open the vault"));
        vm.expectEmit(address(pot));
        emit AttemptPaid(1, player, h, FEE);
        uint256 id = _attempt(player);

        assertEq(id, 1);
        assertEq(pot.attemptCount(), 1);
        assertEq(pot.playerOf(1), player);
        assertEq(pot.balance(), FEE);
        assertEq(pot.totalAttemptFees(), FEE);
        assertEq(_attempt(other), 2);
    }

    function testFuzz_attempt_requiresExactFee(uint256 sent) public {
        sent = bound(sent, 0, 1 ether);
        vm.assume(sent != FEE);
        vm.prank(player);
        vm.expectRevert(abi.encodeWithSelector(HooklinePot.WrongAttemptFee.selector, sent, FEE));
        pot.attempt{value: sent}(bytes32(0));
    }

    function test_receive_countsAsFees() public {
        vm.prank(other);
        (bool ok,) = address(pot).call{value: 0.5 ether}("");
        assertTrue(ok);
        assertEq(pot.totalFeesReceived(), 0.5 ether);
        assertEq(pot.balance(), 0.5 ether);
    }

    // ------------------------------------------------------------- release

    function test_release_paysTheAttemptPlayerOnly() public {
        _attempt(other);
        uint256 id = _attempt(player);
        vm.prank(owner);
        token.faucet();
        vm.prank(owner);
        token.transfer(address(pot), 300 ether);
        uint256 before = player.balance;

        IERC20[] memory tokens = new IERC20[](1);
        tokens[0] = IERC20(address(token));
        vm.expectEmit(address(pot));
        emit PayoutReleased(id, player, 2 * FEE);
        vm.prank(governor);
        pot.release(id, 2 * FEE, tokens);

        assertEq(player.balance, before + 2 * FEE);
        assertEq(token.balanceOf(player), 300 ether);
        assertEq(pot.balance(), 0);
        assertTrue(pot.paid(id));
        assertEq(pot.totalPaidOut(), 2 * FEE);
    }

    function test_release_onlyGovernor() public {
        uint256 id = _attempt(player);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(HooklinePot.NotGovernor.selector, owner));
        pot.release(id, FEE, _noTokens());
    }

    function test_release_noGovernorMeansNoPayouts() public {
        uint256 id = _attempt(player);
        vm.prank(owner);
        pot.setGovernor(address(0));
        vm.prank(governor);
        vm.expectRevert(abi.encodeWithSelector(HooklinePot.NotGovernor.selector, governor));
        pot.release(id, FEE, _noTokens());
    }

    function test_release_unknownAttempt() public {
        vm.prank(governor);
        vm.expectRevert(abi.encodeWithSelector(HooklinePot.UnknownAttempt.selector, 7));
        pot.release(7, 0, _noTokens());
    }

    function test_release_onlyOnce() public {
        uint256 id = _attempt(player);
        vm.startPrank(governor);
        pot.release(id, FEE / 2, _noTokens());
        vm.expectRevert(abi.encodeWithSelector(HooklinePot.AlreadyPaid.selector, id));
        pot.release(id, FEE / 2, _noTokens());
        vm.stopPrank();
    }

    function test_release_cannotExceedBalance() public {
        uint256 id = _attempt(player);
        vm.prank(governor);
        vm.expectRevert(abi.encodeWithSelector(HooklinePot.InsufficientBalance.selector, FEE + 1, FEE));
        pot.release(id, FEE + 1, _noTokens());
    }

    function test_release_rollsBackWhenWinnerRejectsEth() public {
        RejectsEth wallet = new RejectsEth();
        uint256 id = wallet.play{value: FEE}(pot);
        vm.prank(governor);
        vm.expectRevert(HooklinePot.EthTransferFailed.selector);
        pot.release(id, FEE, _noTokens());
        assertFalse(pot.paid(id));
        assertEq(pot.balance(), FEE);
    }

    // --------------------------------------------------------------- owner

    function test_ownerOnlySetters() public {
        vm.startPrank(other);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, other));
        pot.setGovernor(other);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, other));
        pot.setAttemptFee(1);
        vm.stopPrank();
    }

    function testFuzz_setAttemptFee_bounded(uint256 fee) public {
        vm.startPrank(owner);
        if (fee == 0) {
            vm.expectRevert(HooklinePot.ZeroAttemptFee.selector);
            pot.setAttemptFee(fee);
        } else if (fee > pot.MAX_ATTEMPT_FEE()) {
            vm.expectRevert(abi.encodeWithSelector(HooklinePot.AttemptFeeTooHigh.selector, fee));
            pot.setAttemptFee(fee);
        } else {
            pot.setAttemptFee(fee);
            assertEq(pot.attemptFee(), fee);
        }
        vm.stopPrank();
    }

    function test_constructorRejectsBadFee() public {
        vm.expectRevert(HooklinePot.ZeroAttemptFee.selector);
        new HooklinePot(owner, 0);
    }

    // ---------------------------------------------------------- test token

    function test_faucet_cooldown() public {
        vm.startPrank(player);
        token.faucet();
        assertEq(token.balanceOf(player), token.FAUCET_AMOUNT());
        uint256 availableAt = block.timestamp + token.FAUCET_COOLDOWN();
        vm.expectRevert(abi.encodeWithSelector(HooklineToken.FaucetCooldown.selector, availableAt));
        token.faucet();
        vm.warp(availableAt);
        token.faucet();
        assertEq(token.balanceOf(player), 2 * token.FAUCET_AMOUNT());
        vm.stopPrank();
    }
}
