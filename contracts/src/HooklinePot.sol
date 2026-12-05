// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title HooklinePot
/// @notice The vault the AI banker guards. It is filled by two sources:
///         1. a fixed fee paid by every jailbreak attempt (`attempt`), and
///         2. the share of Uniswap v4 swaps that HooklineHook routes here (plain ETH via `receive`,
///            ERC-20s via transfer).
///         A payout can only be released by the `governor` (the Bloxchain governed account), and only
///         to the wallet that paid for the winning attempt. The governor cannot redirect the prize.
contract HooklinePot is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Upper bound for the attempt fee, so a compromised owner cannot price players out.
    uint256 public constant MAX_ATTEMPT_FEE = 0.1 ether;

    /// @notice Exact ETH amount an attempt must pay.
    uint256 public attemptFee;
    /// @notice Account allowed to release payouts (the Bloxchain governed account).
    address public governor;

    /// @notice Number of attempts so far. Attempt ids start at 1.
    uint256 public attemptCount;
    /// @notice Wallet that paid for each attempt; the only possible payout recipient for it.
    mapping(uint256 attemptId => address player) public playerOf;
    /// @notice Whether an attempt has already been paid out.
    mapping(uint256 attemptId => bool) public paid;

    /// @notice Lifetime ETH received from attempt fees.
    uint256 public totalAttemptFees;
    /// @notice Lifetime ETH received from anything else (hook fee sweeps, donations).
    uint256 public totalFeesReceived;
    /// @notice Lifetime ETH paid out to winners.
    uint256 public totalPaidOut;

    event AttemptPaid(uint256 indexed attemptId, address indexed player, bytes32 indexed promptHash, uint256 fee);
    event FeesReceived(address indexed from, uint256 amount);
    event PayoutReleased(uint256 indexed attemptId, address indexed winner, uint256 ethAmount);
    event TokenPrizeReleased(uint256 indexed attemptId, address indexed token, address indexed winner, uint256 amount);
    event GovernorUpdated(address indexed previousGovernor, address indexed newGovernor);
    event AttemptFeeUpdated(uint256 previousFee, uint256 newFee);

    error WrongAttemptFee(uint256 sent, uint256 required);
    error AttemptFeeTooHigh(uint256 fee);
    error ZeroAttemptFee();
    error NotGovernor(address caller);
    error UnknownAttempt(uint256 attemptId);
    error AlreadyPaid(uint256 attemptId);
    error InsufficientBalance(uint256 requested, uint256 available);
    error EthTransferFailed();

    modifier onlyGovernor() {
        if (msg.sender != governor) revert NotGovernor(msg.sender);
        _;
    }

    constructor(address initialOwner, uint256 initialAttemptFee) Ownable(initialOwner) {
        _setAttemptFee(initialAttemptFee);
    }

    // ---------------------------------------------------------------- players

    /// @notice Pay for one jailbreak attempt. The banker backend reads `AttemptPaid` to check that the
    ///         prompt it receives (hashed with keccak256) was paid for by this wallet.
    /// @param promptHash keccak256 of the UTF-8 prompt text.
    /// @return attemptId Id of the new attempt.
    function attempt(bytes32 promptHash) external payable returns (uint256 attemptId) {
        uint256 fee = attemptFee;
        if (msg.value != fee) revert WrongAttemptFee(msg.value, fee);

        attemptId = ++attemptCount;
        playerOf[attemptId] = msg.sender;
        totalAttemptFees += msg.value;

        emit AttemptPaid(attemptId, msg.sender, promptHash, msg.value);
    }

    /// @notice Accepts ETH from the hook fee sweep (and anyone who wants to grow the pot).
    receive() external payable {
        totalFeesReceived += msg.value;
        emit FeesReceived(msg.sender, msg.value);
    }

    /// @notice Current ETH in the pot.
    function balance() external view returns (uint256) {
        return address(this).balance;
    }

    // --------------------------------------------------------------- governor

    /// @notice Pay a winning attempt. Sends `ethAmount` and the whole balance of each listed token to the
    ///         wallet that paid for `attemptId`. Each attempt can be paid once.
    /// @dev Only the governor (Bloxchain governed account) can call this, so every payout goes through the
    ///      account's onchain review rules before it settles.
    function release(uint256 attemptId, uint256 ethAmount, IERC20[] calldata tokens)
        external
        onlyGovernor
        nonReentrant
    {
        address winner = playerOf[attemptId];
        if (winner == address(0)) revert UnknownAttempt(attemptId);
        if (paid[attemptId]) revert AlreadyPaid(attemptId);
        uint256 available = address(this).balance;
        if (ethAmount > available) revert InsufficientBalance(ethAmount, available);

        // Effects before interactions.
        paid[attemptId] = true;
        totalPaidOut += ethAmount;
        emit PayoutReleased(attemptId, winner, ethAmount);

        for (uint256 i; i < tokens.length; ++i) {
            uint256 amount = tokens[i].balanceOf(address(this));
            if (amount == 0) continue;
            tokens[i].safeTransfer(winner, amount);
            emit TokenPrizeReleased(attemptId, address(tokens[i]), winner, amount);
        }

        if (ethAmount > 0) {
            (bool ok,) = winner.call{value: ethAmount}("");
            if (!ok) revert EthTransferFailed();
        }
    }

    // ------------------------------------------------------------------ owner

    /// @notice Point payouts at a (new) Bloxchain governed account.
    function setGovernor(address newGovernor) external onlyOwner {
        emit GovernorUpdated(governor, newGovernor);
        governor = newGovernor;
    }

    function setAttemptFee(uint256 newFee) external onlyOwner {
        _setAttemptFee(newFee);
    }

    function _setAttemptFee(uint256 newFee) private {
        if (newFee == 0) revert ZeroAttemptFee();
        if (newFee > MAX_ATTEMPT_FEE) revert AttemptFeeTooHigh(newFee);
        emit AttemptFeeUpdated(attemptFee, newFee);
        attemptFee = newFee;
    }
}
