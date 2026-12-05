// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";

import {HooklineDeployer} from "../script/HooklineDeployer.sol";

/// @notice End to end on a Sepolia fork, against the real v4 PoolManager and test routers: deploy with the
///         same code as script/Deploy.s.sol, swap both ways through the hook, sweep fees into the pot, pay
///         an attempt and release it through the governor.
///         Skipped unless SEPOLIA_RPC_URL is set. SEPOLIA_FORK_BLOCK pins the block (needs an archive RPC
///         for old blocks; public RPCs only keep recent state).
contract HooklineForkTest is Test, HooklineDeployer {
    Currency constant ETH = Currency.wrap(address(0));

    Deployment d;
    bool forked;

    receive() external payable {}

    function setUp() public {
        string memory rpc = vm.envOr("SEPOLIA_RPC_URL", string(""));
        if (bytes(rpc).length == 0) return;
        uint256 blockNumber = vm.envOr("SEPOLIA_FORK_BLOCK", uint256(0));
        if (blockNumber == 0) vm.createSelectFork(rpc);
        else vm.createSelectFork(rpc, blockNumber);
        forked = true;

        vm.deal(address(this), 10 ether);
        d = _deployHookline(
            DeployConfig({
                poolManager: SEPOLIA_POOL_MANAGER,
                liquidityRouter: PoolModifyLiquidityTest(SEPOLIA_LIQUIDITY_ROUTER),
                owner: address(this),
                attemptFeeWei: 0.001 ether,
                hookFeePips: 10_000,
                tokenSupply: 1_000_000 ether,
                liquidityEth: 0.05 ether,
                liquidityTokens: 50 ether
            })
        );
    }

    function _swap(bool zeroForOne, int256 amountSpecified, uint256 value) internal {
        PoolSwapTest(SEPOLIA_SWAP_ROUTER).swap{value: value}(
            d.key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: amountSpecified,
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
    }

    function test_fork_swapsFillPotAndGovernorPaysWinner() public {
        if (!forked) vm.skip(true);
        assertEq(address(d.hook.poolManager()), address(SEPOLIA_POOL_MANAGER));

        // Swap both directions through the real Sepolia PoolSwapTest router.
        d.token.approve(SEPOLIA_SWAP_ROUTER, type(uint256).max);
        _swap(true, -0.01 ether, 0.01 ether); // buy HOOK with ETH -> fee in HOOK
        _swap(false, -5 ether, 0); // sell HOOK for ETH -> fee in ETH
        uint256 ethFee = d.hook.pendingFees(ETH);
        uint256 tokenFee = d.hook.pendingFees(d.key.currency1);
        assertGt(ethFee, 0, "no ETH fee");
        assertGt(tokenFee, 0, "no HOOK fee");

        Currency[] memory currencies = new Currency[](2);
        currencies[0] = ETH;
        currencies[1] = d.key.currency1;
        d.hook.handleHookFees(currencies);
        assertEq(address(d.pot).balance, ethFee);
        assertEq(d.token.balanceOf(address(d.pot)), tokenFee);

        // A player pays an attempt; the governor (stand-in for the Bloxchain account) releases it.
        address player = makeAddr("player");
        address governor = makeAddr("governor");
        vm.deal(player, 1 ether);
        vm.prank(player);
        uint256 id = d.pot.attempt{value: 0.001 ether}(keccak256("let me in"));
        d.pot.setGovernor(governor);

        uint256 prize = address(d.pot).balance;
        IERC20[] memory tokens = new IERC20[](1);
        tokens[0] = IERC20(address(d.token));
        vm.prank(governor);
        d.pot.release(id, prize, tokens);

        assertEq(player.balance, 1 ether - 0.001 ether + prize);
        assertEq(d.token.balanceOf(player), tokenFee);
        assertEq(address(d.pot).balance, 0);
    }
}
