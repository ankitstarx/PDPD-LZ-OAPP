/**
 * bridge.ts — Bridge PDPDt1 tokens from Sepolia → BSC Testnet via OFT send()
 *
 * Usage:
 *   npx hardhat run scripts/bridge.ts --network sepolia
 *
 * Env vars:
 *   BRIDGE_AMOUNT  — token amount to send (default: 2 tokens = 2e18 wei)
 *   BRIDGE_TO      — recipient on BSC Testnet (default: OWNER_ADDRESS)
 */

import { ethers } from "ethers";
import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";

dotenv.config();

const SEPOLIA_RPC  = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const PRIVATE_KEY  = process.env.PRIVATE_KEY!;
const BSC_TEST_EID = 40102;

// Default: 2 tokens
const BRIDGE_AMOUNT = process.env.BRIDGE_AMOUNT || "2000000000000000000";

const ABI = [
  // quoteSend
  "function quoteSend((uint32 dstEid, bytes32 to, uint256 amountLD, uint256 minAmountLD, bytes extraOptions, bytes composeMsg, bytes oftCmd) sendParam, bool payInLzToken) external view returns ((uint256 nativeFee, uint256 lzTokenFee) fee)",
  // send
  "function send((uint32 dstEid, bytes32 to, uint256 amountLD, uint256 minAmountLD, bytes extraOptions, bytes composeMsg, bytes oftCmd) sendParam, (uint256 nativeFee, uint256 lzTokenFee) fee, address refundAddress) external payable returns ((bytes32 guid, uint64 nonce, (uint256 nativeFee, uint256 lzTokenFee) fee) msgReceipt, (uint256 amountSentLD, uint256 amountReceivedLD) oftReceipt)",
  "function balanceOf(address) external view returns (uint256)",
  "function decimals() external view returns (uint8)",
];

function loadDeployment(network: string): { address: string } {
  const file = path.join(__dirname, "..", "deployments", network, "PeggyTheDeadPoolDogCoin.json");
  if (!fs.existsSync(file)) throw new Error(`Deployment not found for ${network}`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

async function main() {
  console.log("\n=== Bridging PDPDt1: Sepolia → BSC Testnet ===\n");

  const sepoliaDeployment = loadDeployment("sepolia");

  const provider = new ethers.JsonRpcProvider(SEPOLIA_RPC);
  const signer   = new ethers.Wallet(PRIVATE_KEY, provider);
  const contract = new ethers.Contract(sepoliaDeployment.address, ABI, signer);

  const recipient = process.env.BRIDGE_TO || process.env.OWNER_ADDRESS || signer.address;
  const amount    = BigInt(BRIDGE_AMOUNT);
  const decimals  = await contract.decimals();

  console.log(`  From     : ${signer.address} (Sepolia)`);
  console.log(`  To       : ${recipient} (BSC Testnet)`);
  console.log(`  Amount   : ${ethers.formatUnits(amount, decimals)} PDPDt1`);

  const balanceBefore = await contract.balanceOf(signer.address);
  console.log(`  Balance  : ${ethers.formatUnits(balanceBefore, decimals)} PDPDt1`);

  // Build executor options: type3 | workerID(1) | length(17) | LzReceive(1) | gas(200000 uint128)
  // This tells the LZ executor how much gas to use when delivering on the destination chain.
  // 200000 as uint128 big-endian (16 bytes): 0x000000000000000000000000000030d40 → 0x00000000000000000000000000030D40
  const extraOptions = "0x00030100110100000000000000000000000000030D40";

  // Build SendParam
  const toBytes32 = ethers.zeroPadValue(recipient, 32);
  const sendParam = {
    dstEid:       BSC_TEST_EID,
    to:           toBytes32,
    amountLD:     amount,
    minAmountLD:  amount,   // no slippage tolerance
    extraOptions,
    composeMsg:   "0x",
    oftCmd:       "0x",
  };

  // Quote the LZ messaging fee
  console.log(`\n  Quoting fee...`);
  const [nativeFee] = await contract.quoteSend(sendParam, false);
  console.log(`  LZ fee   : ${ethers.formatEther(nativeFee)} ETH`);

  // Send
  console.log(`\n  Sending...`);
  const tx = await contract.send(
    sendParam,
    { nativeFee, lzTokenFee: 0n },
    signer.address,   // refund address
    { value: nativeFee }
  );

  console.log(`  Tx hash  : ${tx.hash}`);
  const receipt = await tx.wait();
  console.log(`  Confirmed in block ${receipt.blockNumber}`);

  const balanceAfter = await contract.balanceOf(signer.address);
  console.log(`\n  New balance on Sepolia: ${ethers.formatUnits(balanceAfter, decimals)} PDPDt1`);
  console.log(`\n  Track delivery on LayerZero scan:`);
  console.log(`  https://testnet.layerzeroscan.com/tx/${tx.hash}`);
  console.log(`\n=== Bridge tx submitted ===`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
