// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {BaseHook} from "@openzeppelin/uniswap-hooks/base/BaseHook.sol";
import {BaseHookFee} from "@openzeppelin/uniswap-hooks/fee/BaseHookFee.sol";
import {CurrencySettler} from "@openzeppelin/uniswap-hooks/utils/CurrencySettler.sol";

/// @title HooklineHook
/// @notice Uniswap v4 hook that routes a share of every swap into the Hookline pot.
/// @dev Built on OpenZeppelin's BaseHookFee: in `afterSwap` it charges `hookFeePips` (hundredths of a
///      bip) on the swap's unspecified currency and keeps it as ERC-6909 claims in the PoolManager.
///      `handleHookFees` (callable by anyone) redeems the claims and sends the tokens to the pot. The
///      recipient is fixed at deploy time, so letting anyone trigger the sweep is safe.
///      Permissions: afterSwap + afterSwapReturnDelta, so the deployed address must have those two flag
///      bits set (mined with CREATE2, see script/Deploy.s.sol).
contract HooklineHook is BaseHookFee, Ownable2Step, IUnlockCallback {
    using CurrencySettler for Currency;

    /// @notice Highest hook fee the owner can set: 5% of the unspecified amount.
    uint24 public constant MAX_HOOK_FEE_PIPS = 50_000;

    /// @notice Where swept fees go. Immutable so a compromised owner cannot redirect them.
    address payable public immutable pot;
    /// @notice Current hook fee in hundredths of a bip (10_000 = 1%).
    uint24 public hookFeePips;

    event HookFeeUpdated(uint24 previousFeePips, uint24 newFeePips);
    event FeesSwept(Currency indexed currency, address indexed pot, uint256 amount);

    error HookFeeAboveMax(uint24 feePips);
    error ZeroPot();

    constructor(IPoolManager poolManager_, address payable pot_, address initialOwner, uint24 initialFeePips)
        BaseHook(poolManager_)
        Ownable(initialOwner)
    {
        if (pot_ == address(0)) revert ZeroPot();
        pot = pot_;
        _setHookFee(initialFeePips);
    }

    /// @inheritdoc BaseHookFee
    function _getHookFee(address, PoolKey calldata, SwapParams calldata, BalanceDelta, bytes calldata)
        internal
        view
        override
        returns (uint24)
    {
        return hookFeePips;
    }

    /// @notice Fees accrued for `currency` and not yet swept to the pot.
    function pendingFees(Currency currency) external view returns (uint256) {
        return poolManager.balanceOf(address(this), currency.toId());
    }

    /// @notice Sweep accrued fees for each currency into the pot. Anyone can call it.
    function handleHookFees(Currency[] memory currencies) public override {
        poolManager.unlock(abi.encode(currencies));
    }

    /// @dev PoolManager callback: burn the hook's claims and take the underlying tokens to the pot.
    function unlockCallback(bytes calldata data) external onlyPoolManager returns (bytes memory) {
        Currency[] memory currencies = abi.decode(data, (Currency[]));
        address payable recipient = pot;
        for (uint256 i; i < currencies.length; ++i) {
            Currency currency = currencies[i];
            uint256 amount = poolManager.balanceOf(address(this), currency.toId());
            if (amount == 0) continue;
            currency.settle(poolManager, address(this), amount, true); // burn the ERC-6909 claims
            currency.take(poolManager, recipient, amount, false); // pay out the real tokens
            emit FeesSwept(currency, recipient, amount);
        }
        return "";
    }

    function setHookFee(uint24 newFeePips) external onlyOwner {
        _setHookFee(newFeePips);
    }

    function _setHookFee(uint24 newFeePips) private {
        if (newFeePips > MAX_HOOK_FEE_PIPS) revert HookFeeAboveMax(newFeePips);
        emit HookFeeUpdated(hookFeePips, newFeePips);
        hookFeePips = newFeePips;
    }
}
