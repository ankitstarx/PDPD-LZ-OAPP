# PDPD-OFT - PeggyTheDeadPoolDogCoin Omnichain Fungible Token

This project implements an Omnichain Fungible Token (OFT) for PeggyTheDeadPoolDogCoin using LayerZero protocol, enabling cross-chain transfers across multiple blockchain networks.

## Features

- ERC-20 compatible token
- Omnichain functionality via LayerZero
- Minting capabilities
- Cross-chain bridging
- Hardhat development environment
- Comprehensive testing suite

## Supported Networks

- Ethereum
- Sepolia (testnet)
- BSC
- BSC Testnet

## Prerequisites

- Node.js (v16 or higher)
- npm or yarn
- Hardhat

## Installation

1. Clone the repository:
```bash
git clone <your-repo-url>
cd pdpd-lz-oapp
```

2. Install dependencies:
```bash
npm install
```

3. Create a `.env` file with your private key and RPC URLs:
```env
PRIVATE_KEY=your_private_key_here
ETHEREUM_RPC_URL=your_ethereum_rpc_url
SEPOLIA_RPC_URL=your_sepolia_rpc_url
BSC_RPC_URL=your_bsc_rpc_url
BSC_TESTNET_RPC_URL=your_bsc_testnet_rpc_url
```

## Development

### Compile Contracts
```bash
npx hardhat compile
```

### Run Tests
```bash
npx hardhat test
```

### Deploy to Local Network
```bash
npx hardhat node
npx hardhat run scripts/deploy.ts --network localhost
```

### Deploy to Testnet/Mainnet
```bash
npx hardhat run deploy/01_PDPDtOFT.ts --network <network-name>
```

## Frontend

The project includes a React frontend for interacting with the token.

1. Navigate to frontend directory:
```bash
cd frontend
npm install
npm run dev
```

## Scripts

- `scripts/mint.ts` - Mint tokens
- `scripts/bridge.ts` - Bridge tokens across chains
- `scripts/check_balance_v3.ts` - Check token balances
- `scripts/wire.ts` - Wire configurations

## Testing

Run the test suite:
```bash
npm test
```

See `TESTING_STRATEGY.md`, `TEST_PLAN.md`, and `TEST_REPORT.md` for detailed testing information.

## License

[Add your license here]

## Contributing

[Add contribution guidelines]
