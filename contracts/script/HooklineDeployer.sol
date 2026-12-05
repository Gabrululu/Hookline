// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";
import {HookMiner} from "@uniswap/v4-periphery/src/utils/HookMiner.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";

import {HooklinePot} from "../src/HooklinePot.sol";
import {HooklineHook} from "../src/HooklineHook.sol";
import {HooklineToken} from "../src/HooklineToken.sol";

/// @notice Shared deploy logic for script/Deploy.s.sol and the Sepolia fork test, so the test runs the
///         exact code path the real deploy uses.
abstract contract HooklineDeployer {
    /// @dev Deterministic CREATE2 deployer, same address on every chain (also present in forge tests).
    address internal constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;

    /// @dev Uniswap v4 on Sepolia (chain 11155111). Source: Uniswap v4 deployments page; checked onchain
    ///      2026-12-04 (PositionManager and both test routers report this PoolManager).
    IPoolManager internal constant SEPOLIA_POOL_MANAGER = IPoolManager(0xE03A1074c86CFeDd5C142C4F04F1a1536e203543);
    address internal constant SEPOLIA_SWAP_ROUTER = 0x9B6b46e2c869aa39918Db7f52f5557FE577B6eEe; // PoolSwapTest
    address internal constant SEPOLIA_LIQUIDITY_ROUTER = 0x0C478023803a644c94c4CE1C1e7b9A087e411B0A; // PoolModifyLiquidityTest

    /// @dev Pool: native ETH / HOOK, 0.30% LP fee, tick spacing 60.
    uint24 internal constant LP_FEE = 3000;
    int24 internal constant TICK_SPACING = 60;
    /// @dev ~1 ETH = 1000 HOOK (1.0001^69060 ≈ 998.6), rounded to the tick spacing.
    int24 internal constant START_TICK = 69_060;
    /// @dev Liquidity range around the start price, roughly 0.55x to 1.8x.
    int24 internal constant TICK_LOWER = 63_060;
    int24 internal constant TICK_UPPER = 75_060;

    uint160 internal constant HOOK_FLAGS = uint160(Hooks.AFTER_SWAP_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG);

    struct DeployConfig {
        IPoolManager poolManager;
        PoolModifyLiquidityTest liquidityRouter;
        address owner;
        uint256 attemptFeeWei;
        uint24 hookFeePips;
        uint256 tokenSupply;
        uint256 liquidityEth;
        uint256 liquidityTokens;
    }

    struct Deployment {
        HooklineToken token;
        HooklinePot pot;
        HooklineHook hook;
        PoolKey key;
        bytes32 salt;
    }

    /// @dev Must be called by (or broadcast as) `cfg.owner`, who receives the token supply and pays the
    ///      initial liquidity. Sends `cfg.liquidityEth` (excess is refunded by the router).
    function _deployHookline(DeployConfig memory cfg) internal returns (Deployment memory d) {
        d.token = new HooklineToken(cfg.owner, cfg.tokenSupply);
        d.pot = new HooklinePot(cfg.owner, cfg.attemptFeeWei);

        bytes memory args = abi.encode(cfg.poolManager, payable(address(d.pot)), cfg.owner, cfg.hookFeePips);
        address expected;
        (expected, d.salt) = HookMiner.find(CREATE2_DEPLOYER, HOOK_FLAGS, type(HooklineHook).creationCode, args);
        d.hook = _create2Hook(d.salt, args);
        require(address(d.hook) == expected, "Hookline: hook address mismatch");

        d.key = PoolKey({
            currency0: Currency.wrap(address(0)), // native ETH always sorts first
            currency1: Currency.wrap(address(d.token)),
            fee: LP_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(d.hook))
        });
        uint160 startPrice = TickMath.getSqrtPriceAtTick(START_TICK);
        cfg.poolManager.initialize(d.key, startPrice);

        uint128 liquidity = LiquidityAmounts.getLiquidityForAmounts(
            startPrice,
            TickMath.getSqrtPriceAtTick(TICK_LOWER),
            TickMath.getSqrtPriceAtTick(TICK_UPPER),
            cfg.liquidityEth,
            cfg.liquidityTokens
        );
        d.token.approve(address(cfg.liquidityRouter), cfg.liquidityTokens);
        cfg.liquidityRouter.modifyLiquidity{value: cfg.liquidityEth}(
            d.key,
            ModifyLiquidityParams({
                tickLower: TICK_LOWER,
                tickUpper: TICK_UPPER,
                liquidityDelta: int256(uint256(liquidity)),
                salt: bytes32(0)
            }),
            ""
        );
    }

    /// @dev Deploys the hook by calling the CREATE2 deployer directly (calldata = salt ++ initcode), so the
    ///      address matches the mined salt in scripts, fork tests and local tests alike.
    function _create2Hook(bytes32 salt, bytes memory args) internal returns (HooklineHook hook) {
        (bool ok, bytes memory ret) =
            CREATE2_DEPLOYER.call(abi.encodePacked(salt, type(HooklineHook).creationCode, args));
        require(ok && ret.length == 20, "Hookline: CREATE2 deploy failed");
        hook = HooklineHook(payable(address(bytes20(ret))));
    }
}
