/**
 * mint.ts — Mint initial PDPDt1 supply on Sepolia (canonical chain)
 *
 * Run after wiring peers:
 *   npm run mint
 *
 * Reads MINT_SUPPLY from .env (default: 1,000,000,000 tokens = 1e27 wei)
 * Mints to OWNER_ADDRESS (or deployer if not set)
 */

import { ethers } from "ethers";
import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";

dotenv.config();

const SEPOLIA_RPC = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const PRIVATE_KEY = process.env.PRIVATE_KEY!;
if (!PRIVATE_KEY) throw new Error("PRIVATE_KEY not set in .env");

// Default: 1 billion tokens (18 decimals)
const MINT_SUPPLY = process.env.MINT_SUPPLY || "1000000000000000000000000000";

const ABI = [
  "function mint(address to, uint256 amount) external payable",
  "function totalSupply() external view returns (uint256)",
  "function balanceOf(address) external view returns (uint256)",
  "function owner() external view returns (address)",
  "function decimals() external view returns (uint8)",
];

function loadDeployment(network: string): { address: string } {
  const file = path.join(__dirname, "..", "deployments", network, "PeggyTheDeadPoolDogCoin.json");
  if (!fs.existsSync(file)) {
    throw new Error(`Deployment artifact not found: ${file}\nDeploy to ${network} first.`);
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

async function main() {
  console.log("\n=== Minting PDPDt1 on Sepolia (canonical chain) ===\n");

  const deployment = loadDeployment("sepolia");
  const provider   = new ethers.JsonRpcProvider(SEPOLIA_RPC);
  const signer     = new ethers.Wallet(PRIVATE_KEY, provider);
  const contract   = new ethers.Contract(deployment.address, ABI, signer);

  const owner    = process.env.OWNER_ADDRESS || signer.address;
  const supply   = BigInt(MINT_SUPPLY);
  const decimals = await contract.decimals();

  console.log(`  Contract  : ${deployment.address}`);
  console.log(`  Mint to   : ${owner}`);
  console.log(`  Amount    : ${ethers.formatUnits(supply, decimals)} PDPDt1`);
  console.log(`  Raw wei   : ${supply.toString()}`);

  const tx = await contract.mint(owner, supply, { value: 0 });
  console.log(`\n  Tx: ${tx.hash}`);
  await tx.wait();

  const balance    = await contract.balanceOf(owner);
  const totalSupply = await contract.totalSupply();

  console.log(`\n  Balance of ${owner}: ${ethers.formatUnits(balance, decimals)} PDPDt1`);
  console.log(`  Total supply: ${ethers.formatUnits(totalSupply, decimals)} PDPDt1`);
  console.log(`\n=== Mint complete ===`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
