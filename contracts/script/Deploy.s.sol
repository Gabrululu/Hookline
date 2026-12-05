// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";

import {HooklineDeployer} from "./HooklineDeployer.sol";

/// @notice Deploys HOOK token, pot and hook (CREATE2-mined address) on Sepolia, creates the ETH/HOOK pool
///         and seeds it with liquidity. Writes the addresses to deployments/sepolia.json.
///
///   forge script script/Deploy.s.sol --rpc-url sepolia --account <keystore> --broadcast --verify --slow
contract Deploy is Script, HooklineDeployer {
    function run() external returns (Deployment memory d) {
        require(block.chainid == 11155111, "Deploy: Sepolia only");

        vm.startBroadcast();
        (VmSafe.CallerMode mode, address deployer,) = vm.readCallers();
        require(mode == VmSafe.CallerMode.RecurrentBroadcast, "Deploy: no broadcaster");

        d = _deployHookline(
            DeployConfig({
                poolManager: SEPOLIA_POOL_MANAGER,
                liquidityRouter: PoolModifyLiquidityTest(SEPOLIA_LIQUIDITY_ROUTER),
                owner: deployer,
                attemptFeeWei: vm.envOr("ATTEMPT_FEE_WEI", uint256(0.001 ether)),
                hookFeePips: uint24(vm.envOr("HOOK_FEE_PIPS", uint256(10_000))),
                tokenSupply: 1_000_000 ether,
                liquidityEth: vm.envOr("LIQUIDITY_ETH_WEI", uint256(0.05 ether)),
                liquidityTokens: vm.envOr("LIQUIDITY_HOOK_WEI", uint256(50 ether))
            })
        );
        vm.stopBroadcast();

        bytes32 poolId = PoolId.unwrap(d.key.toId());
        console2.log("owner        ", deployer);
        console2.log("HooklineToken", address(d.token));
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
        vm.serializeAddress(o, "token", address(d.token));
        vm.serializeAddress(o, "pot", address(d.pot));
        vm.serializeAddress(o, "hook", address(d.hook));
        vm.serializeBytes32(o, "hookSalt", d.salt);
        vm.serializeUint(o, "lpFee", LP_FEE);
        vm.serializeInt(o, "tickSpacing", TICK_SPACING);
        string memory json = vm.serializeBytes32(o, "poolId", poolId);
        vm.writeJson(json, "./deployments/sepolia.json");
    }
}
