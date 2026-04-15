/**
 * wire.ts — Set peers on both chains after deployment
 *
 * Run after both chains are deployed:
 *   npm run wire
 *
 * What it does:
 *   1. Reads deployment artifacts for Sepolia and BSC Testnet
 *   2. Calls setPeer(40102, bscAddress) on Sepolia
 *   3. Calls setPeer(40161, sepoliaAddress) on BSC Testnet
 */

import { ethers } from "ethers";
import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";

dotenv.config();

// LayerZero EIDs
const EIDS: { [key: string]: number } = {
  ethereum: 30101,
  bsc: 30102,
  sepolia: 40161,
  bscTestnet: 40102,
};

const RPC_URLS: { [key: string]: string } = {
  ethereum: process.env.ETHEREUM_RPC_URL || "https://ethereum.publicnode.com",
  bsc: process.env.BSC_RPC_URL || "https://bsc-dataseed1.defibit.io",
  sepolia: process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com",
  bscTestnet: process.env.BSC_TESTNET_RPC_URL || "https://bsc-testnet-rpc.publicnode.com",
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const PRIVATE_KEY = process.env.PRIVATE_KEY!;
if (!PRIVATE_KEY) throw new Error("PRIVATE_KEY not set in .env");

// Minimal ABI — only what we need
const ABI = [
  "function setPeer(uint32 eid, bytes32 peer) external",
  "function peers(uint32 eid) external view returns (bytes32)",
  "function owner() external view returns (address)",
];

function loadDeployment(network: string): { address: string; abi: any[] } {
  const file = path.join(__dirname, "..", "deployments", network, "PeggyTheDeadPoolDogCoin.json");
  if (!fs.existsSync(file)) {
    throw new Error(`Deployment artifact not found: ${file}\nDeploy to ${network} first.`);
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function addressToBytes32(addr: string): string {
  return ethers.zeroPadValue(addr, 32);
}

async function wirePeers(netA: string, netB: string) {
  console.log(`\n--- Wiring ${netA} <-> ${netB} ---\n`);

  const eidA = EIDS[netA];
  const eidB = EIDS[netB];

  if (!eidA || !eidB) throw new Error(`EID missing for ${netA} or ${netB}`);

  const deployA = loadDeployment(netA);
  const deployB = loadDeployment(netB);

  const providerA = new ethers.JsonRpcProvider(RPC_URLS[netA]);
  await sleep(1000);
  const providerB = new ethers.JsonRpcProvider(RPC_URLS[netB]);
  await sleep(1000);

  const signerA = new ethers.Wallet(PRIVATE_KEY, providerA);
  const signerB = new ethers.Wallet(PRIVATE_KEY, providerB);

  const contractA = new ethers.Contract(deployA.address, ABI, signerA);
  const contractB = new ethers.Contract(deployB.address, ABI, signerB);

  // Set Peer A -> B
  const bytesB = addressToBytes32(deployB.address);
  await sleep(2000);
  const currentB = await contractA.peers(eidB);
  if (currentB === bytesB) {
    console.log(`[${netA}] Peer for ${netB} already set.`);
  } else {
    console.log(`[${netA}] Setting peer for ${netB} (${eidB})...`);
    const tx = await contractA.setPeer(eidB, bytesB);
    console.log(`  Tx: ${tx.hash}`);
    await tx.wait();
    console.log(`  Confirmed`);
  }

  // Set Peer B -> A
  const bytesA = addressToBytes32(deployA.address);
  await sleep(2000);
  const currentA = await contractB.peers(eidA);
  if (currentA === bytesA) {
    console.log(`[${netB}] Peer for ${netA} already set.`);
  } else {
    console.log(`[${netB}] Setting peer for ${netA} (${eidA})...`);
    const tx = await contractB.setPeer(eidA, bytesA);
    console.log(`  Tx: ${tx.hash}`);
    await tx.wait();
    console.log(`  Confirmed`);
  }
}

async function main() {
  console.log("\n=== Wiring LayerZero peers ===\n");

  // Determine which networks to wire
  const isMainnet = process.env.NETWORK_TYPE === "mainnet";
  const net1 = isMainnet ? "ethereum" : "sepolia";
  const net2 = isMainnet ? "bsc" : "bscTestnet";

  await wirePeers(net1, net2);

  console.log(`\n=== Peers wired successfully ===`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
