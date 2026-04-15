import { HardhatRuntimeEnvironment } from "hardhat/types";
import { DeployFunction } from "hardhat-deploy/types";

// LayerZero V2 endpoint — same address on ALL testnets
const LZ_ENDPOINT = "0x6EDCE65403992e310A62460808c4b910D972f10f";

const deploy: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployments, getNamedAccounts, network } = hre;
  const { deploy } = deployments;
  const { deployer } = await getNamedAccounts();

  // Owner defaults to deployer if OWNER_ADDRESS not set
  const owner = process.env.OWNER_ADDRESS || deployer;

  // Determine LZ_ENDPOINT based on network
  let lzEndpoint = "0x6EDCE65403992e310A62460808c4b910D972f10f"; // Default to testnet
  if (network.name === "ethereum" || network.name === "bsc" || network.name === "mainnet") {
    lzEndpoint = "0x1a44076050125825900e736c501f859c50fE728c";
  }

  console.log(`\n--- Deploying PeggyTheDeadPoolDogCoin (PDPDt1) ---`);
  console.log(`  Network  : ${network.name}`);
  console.log(`  Deployer : ${deployer}`);
  console.log(`  Owner    : ${owner}`);
  console.log(`  Endpoint : ${lzEndpoint}`);

  const result = await deploy("PeggyTheDeadPoolDogCoin", {
    from: deployer,
    args: [lzEndpoint, owner],
    log: true,
    autoMine: true,
    // Skip redeploy if already deployed at same bytecode
    skipIfAlreadyDeployed: true,
  });

  if (result.newlyDeployed) {
    console.log(`\n  Deployed  : ${result.address}`);
    console.log(`  Tx hash   : ${result.transactionHash}`);
    console.log(`\n  Next steps:`);
    console.log(`    1. Deploy on the other chain`);
    console.log(`    2. Run: npm run wire`);
    if (network.name === "sepolia") {
      console.log(`    3. Run: npm run mint`);
    }
  } else {
    console.log(`\n  Already deployed at: ${result.address}`);
  }
};

deploy.tags = ["PDPDtOFT"];
export default deploy;