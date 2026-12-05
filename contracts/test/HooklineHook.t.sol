// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Deployers} from "@uniswap/v4-core/test/utils/Deployers.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

import {HooklineDeployer} from "../script/HooklineDeployer.sol";
import {HooklineHook} from "../src/HooklineHook.sol";

contract HooklineHookTest is Deployers, HooklineDeployer {
    uint24 constant FEE_PIPS = 10_000; // 1%
    Currency constant ETH = Currency.wrap(address(0));

    Deployment d;
    Currency hookToken;

    function setUp() public {
        deployFreshManagerAndRouters();
        d = _deployHookline(
            DeployConfig({
                poolManager: manager,
                liquidityRouter: modifyLiquidityRouter,
                owner: address(this),
                attemptFeeWei: 0.001 ether,
                hookFeePips: FEE_PIPS,
                tokenSupply: 1_000_000 ether,
                liquidityEth: 10 ether,
                liquidityTokens: 10_000 ether
            })
        );
        hookToken = d.key.currency1;
        d.token.approve(address(swapRouter), type(uint256).max);
    }

    // ------------------------------------------------------------ helpers

    function _swap(bool zeroForOne, int256 amountSpecified, uint256 value) internal returns (BalanceDelta) {
        return swapRouter.swap{value: value}(
            d.key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: amountSpecified,
                sqrtPriceLimitX96: zeroForOne ? MIN_PRICE_LIMIT : MAX_PRICE_LIMIT
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
    }

    /// @dev The fee must equal floor(rawUnspecified * pips / 1e6), where rawUnspecified is the swap's
    ///      unspecified amount before the hook takes its cut.
    function _assertFee(uint256 fee, uint256 rawUnspecified, uint24 pips) internal pure {
        assertEq(fee, FullMath.mulDiv(rawUnspecified, pips, 1e6), "fee != pips share of unspecified amount");
    }

    function _abs(int128 x) internal pure returns (uint256) {
        return uint256(uint128(x < 0 ? -x : x));
    }

    // -------------------------------------------------------------- setup

    function test_hookAddressHasOnlyAfterSwapFlags() public view {
        IHooks hooks = IHooks(address(d.hook));
        assertTrue(Hooks.hasPermission(hooks, Hooks.AFTER_SWAP_FLAG));
        assertTrue(Hooks.hasPermission(hooks, Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG));
        assertFalse(Hooks.hasPermission(hooks, Hooks.BEFORE_SWAP_FLAG));
        assertFalse(Hooks.hasPermission(hooks, Hooks.BEFORE_ADD_LIQUIDITY_FLAG));
        assertEq(uint160(address(hooks)) & Hooks.ALL_HOOK_MASK, HOOK_FLAGS);
    }

    function test_deploymentWiring() public view {
        assertEq(d.hook.pot(), address(d.pot));
        assertEq(d.hook.owner(), address(this));
        assertEq(d.hook.hookFeePips(), FEE_PIPS);
        assertEq(address(d.hook.poolManager()), address(manager));
        assertEq(Currency.unwrap(d.key.currency0), address(0));
    }

    // ----------------------------------------------------- fee on 4 paths

    /// Sell HOOK for ETH, exact input: unspecified = ETH output, fee taken in ETH.
    function test_exactIn_tokenToEth_feeInEth() public {
        BalanceDelta delta = _swap(false, -100 ether, 0);
        uint256 fee = d.hook.pendingFees(ETH);
        assertGt(fee, 0);
        _assertFee(fee, _abs(delta.amount0()) + fee, FEE_PIPS);
        assertEq(d.hook.pendingFees(hookToken), 0);
    }

    /// Buy HOOK with ETH, exact input: unspecified = HOOK output, fee taken in HOOK.
    function test_exactIn_ethToToken_feeInToken() public {
        BalanceDelta delta = _swap(true, -0.1 ether, 0.1 ether);
        uint256 fee = d.hook.pendingFees(hookToken);
        assertGt(fee, 0);
        _assertFee(fee, _abs(delta.amount1()) + fee, FEE_PIPS);
        assertEq(d.hook.pendingFees(ETH), 0);
    }

    /// Exact ETH out, paying HOOK: unspecified = HOOK input, the trader pays the fee on top.
    function test_exactOut_tokenToEth_feeInToken() public {
        BalanceDelta delta = _swap(false, 0.05 ether, 0);
        assertEq(_abs(delta.amount0()), 0.05 ether, "trader gets the exact output");
        uint256 fee = d.hook.pendingFees(hookToken);
        assertGt(fee, 0);
        _assertFee(fee, _abs(delta.amount1()) - fee, FEE_PIPS);
    }

    /// Exact HOOK out, paying ETH: unspecified = ETH input, the trader pays the fee on top.
    function test_exactOut_ethToToken_feeInEth() public {
        BalanceDelta delta = _swap(true, 50 ether, 1 ether); // router refunds unused ETH
        assertEq(_abs(delta.amount1()), 50 ether, "trader gets the exact output");
        uint256 fee = d.hook.pendingFees(ETH);
        assertGt(fee, 0);
        _assertFee(fee, _abs(delta.amount0()) - fee, FEE_PIPS);
    }

    function testFuzz_feeMatchesPips(uint24 pips, uint256 amountIn) public {
        pips = uint24(bound(pips, 0, d.hook.MAX_HOOK_FEE_PIPS()));
        amountIn = bound(amountIn, 1e9, 1 ether);
        d.hook.setHookFee(pips);

        BalanceDelta delta = _swap(true, -int256(amountIn), amountIn);
        uint256 fee = d.hook.pendingFees(hookToken);
        _assertFee(fee, _abs(delta.amount1()) + fee, pips);
        if (pips == 0) assertEq(fee, 0);
    }

    function test_zeroFeeTakesNothing() public {
        d.hook.setHookFee(0);
        _swap(false, -100 ether, 0);
        _swap(true, -0.1 ether, 0.1 ether);
        assertEq(d.hook.pendingFees(ETH), 0);
        assertEq(d.hook.pendingFees(hookToken), 0);
    }

    // ----------------------------------------------------------- sweeping

    function test_anyoneCanSweepFeesToPot() public {
        _swap(false, -100 ether, 0);
        _swap(true, -0.1 ether, 0.1 ether);
        uint256 ethFee = d.hook.pendingFees(ETH);
        uint256 tokenFee = d.hook.pendingFees(hookToken);

        Currency[] memory currencies = new Currency[](2);
        currencies[0] = ETH;
        currencies[1] = hookToken;
        vm.prank(makeAddr("stranger"));
        d.hook.handleHookFees(currencies);

        assertEq(address(d.pot).balance, ethFee);
        assertEq(d.token.balanceOf(address(d.pot)), tokenFee);
        assertEq(d.pot.totalFeesReceived(), ethFee);
        assertEq(d.hook.pendingFees(ETH), 0);
        assertEq(d.hook.pendingFees(hookToken), 0);
    }

    function test_sweepWithNothingPendingIsNoop() public {
        Currency[] memory currencies = new Currency[](1);
        currencies[0] = ETH;
        d.hook.handleHookFees(currencies);
        assertEq(address(d.pot).balance, 0);
    }

    function test_unlockCallbackOnlyPoolManager() public {
        vm.expectRevert();
        d.hook.unlockCallback(abi.encode(new Currency[](0)));
    }

    // ------------------------------------------------------------- owner

    function test_setHookFee_onlyOwner() public {
        address stranger = makeAddr("stranger");
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger));
        d.hook.setHookFee(1);
    }

    function testFuzz_setHookFee_bounded(uint24 pips) public {
        if (pips > d.hook.MAX_HOOK_FEE_PIPS()) {
            vm.expectRevert(abi.encodeWithSelector(HooklineHook.HookFeeAboveMax.selector, pips));
            d.hook.setHookFee(pips);
        } else {
            d.hook.setHookFee(pips);
            assertEq(d.hook.hookFeePips(), pips);
        }
    }
}
