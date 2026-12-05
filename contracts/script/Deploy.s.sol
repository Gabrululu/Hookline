// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";

import {HooklineDeployer} from "./HooklineDeployer.sol";

/// @notice Deploys the pot and the hook (CREATE2-mined address) on Sepolia, creates the ETH/USDC pool and
///         seeds it with liquidity from the deployer. Writes the addresses to deployments/sepolia.json.
///
///   forge script script/Deploy.s.sol --rpc-url sepolia --account <keystore>
///     --broadcast --slow --skip-simulation --verify
///
///   --skip-simulation is required on Sepolia (Amsterdam hardfork gas pricing, see README).
contract Deploy is Script, HooklineDeployer {
    function run() external returns (Deployment memory d) {
        require(block.chainid == 11155111, "Deploy: Sepolia only");

        DeployConfig memory cfg = DeployConfig({
            poolManager: SEPOLIA_POOL_MANAGER,
            liquidityRouter: PoolModifyLiquidityTest(SEPOLIA_LIQUIDITY_ROUTER),
            stable: SEPOLIA_USDC,
            owner: address(0), // set below from the broadcaster
            attemptFeeWei: vm.envOr("ATTEMPT_FEE_WEI", uint256(0.001 ether)),
            hookFeePips: uint24(vm.envOr("HOOK_FEE_PIPS", uint256(10_000))),
            liquidityEth: vm.envOr("LIQUIDITY_ETH_WEI", uint256(0.005 ether)),
            liquidityStable: vm.envOr("LIQUIDITY_USDC", uint256(10e6)) // USDC has 6 decimals
        });

        vm.startBroadcast();
        (VmSafe.CallerMode mode, address deployer,) = vm.readCallers();
        require(mode == VmSafe.CallerMode.RecurrentBroadcast, "Deploy: no broadcaster");
        cfg.owner = deployer;

        // Preflight: fail early with a readable message instead of a revert deep in the router.
        uint256 usdcBalance = SEPOLIA_USDC.balanceOf(deployer);
        if (usdcBalance < cfg.liquidityStable) {
            console2.log("USDC needed (6 decimals):", cfg.liquidityStable, "have:", usdcBalance);
            revert("Deploy: not enough Sepolia USDC (https://faucet.circle.com)");
        }
        if (deployer.balance < cfg.liquidityEth + 0.01 ether) {
            console2.log("ETH needed (wei, liquidity + 0.01 gas):", cfg.liquidityEth + 0.01 ether);
            console2.log("ETH have (wei):", deployer.balance);
            revert("Deploy: not enough Sepolia ETH");
        }

        d = _deployHookline(cfg);
        vm.stopBroadcast();

        bytes32 poolId = PoolId.unwrap(d.key.toId());
        console2.log("owner        ", deployer);
        console2.log("USDC         ", address(d.stable));
        console2.log("HooklinePot  ", address(d.pot));
        console2.log("HooklineHook ", address(d.hook));
        console2.log("poolId");
        console2.logBytes32(poolId);

        string memory o = "sepolia";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeUint(o, "deployBlock", block.number);
        vm.serializeAddress(o, "owner", deployer);
        vm.serializeAddress(o, "poolManager", address(SEPOLIA_POOL_MANAGER));
        vm.serializeAddress(o, "swapRouter", SEPOLIA_SWAP_ROUTER);
        vm.serializeAddress(o, "liquidityRouter", SEPOLIA_LIQUIDITY_ROUTER);
        vm.serializeAddress(o, "usdc", address(d.stable));
        vm.serializeAddress(o, "pot", address(d.pot));
        vm.serializeAddress(o, "hook", address(d.hook));
        vm.serializeBytes32(o, "hookSalt", d.salt);
        vm.serializeUint(o, "lpFee", LP_FEE);
        vm.serializeInt(o, "tickSpacing", TICK_SPACING);
        string memory json = vm.serializeBytes32(o, "poolId", poolId);
        vm.writeJson(json, "./deployments/sepolia.json");
    }
}
