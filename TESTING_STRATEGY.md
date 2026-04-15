# Testing Strategy

This document combines the contract test plan and the recommended tooling for this omnichain token project.

## Main Tooling

- `Hardhat`: main tool for contract unit, integration, and local end-to-end testing
- `Foundry`: best for fuzz, invariant, and deeper security testing
- `Playwright`: best for frontend and browser-based end-to-end testing

## Tool Choice By Test Type

- `Unit tests`: Hardhat
- `Contract integration tests`: Hardhat
- `Local cross-chain end-to-end tests`: Hardhat
- `Mocked LayerZero delivery tests`: Hardhat
- `Negative and security tests`: Hardhat
- `Fuzz tests`: Foundry
- `Invariant tests`: Foundry
- `Gas profiling`: Foundry
- `Frontend/browser E2E`: Playwright
- `Real testnet validation`: Hardhat scripts with deployed contracts

## Planned Contract Tests

- `Deployment`: verify name, symbol, owner, endpoint, `remoteGas`, and initial total supply
- `Constructor validation`: reject zero owner and invalid endpoint setup
- `Access control`: confirm `onlyOwner` protection on admin functions
- `Mint`: success path and invalid input checks
- `Burn`: success path and invalid input checks
- `BurnFrom`: allowance and burn behavior checks
- `ERC20 transfer`: normal `transfer` and `transferFrom` flows
- `ERC20 failure cases`: insufficient balance and allowance reverts
- `Pause local`: pause and unpause behavior
- `Pause enforcement`: paused token blocks transfer, mint, burn, and bridge paths
- `Blacklist local`: blacklist and unblacklist behavior
- `Blacklist validation`: zero address, owner address, duplicate add, invalid remove
- `Blacklist enforcement`: blocked sender and blocked recipient behavior
- `Peer management`: add, update, remove, and deduplicate peers
- `Remote gas config`: update and zero-value rejection
- `Fee getters`: correct results with zero, one, and multiple peers
- `Global pause broadcast`: local pause plus remote admin message creation
- `Global unpause broadcast`: local unpause plus remote admin message creation
- `Global blacklist broadcast`: local blacklist plus remote admin message creation
- `Global unblacklist broadcast`: local unblacklist plus remote admin message creation
- `Fee protection`: revert when peers are missing or fee is too low
- `Replay protection`: reject duplicate admin message processing
- `Trusted source check`: reject unknown or spoofed peer delivery
- `Bad admin payloads`: reject malformed payloads and unknown commands
- `Cross-chain pause receive`: destination pauses from remote admin message
- `Cross-chain unpause receive`: destination unpauses from remote admin message
- `Cross-chain blacklist receive`: destination blacklists target from remote admin message
- `Cross-chain unblacklist receive`: destination clears blacklist from remote admin message
- `OFT bridge send`: source debit plus destination credit behavior
- `OFT bridge restrictions`: paused destination rejects incoming token credit
- `Withdraw native`: owner-only withdrawal and invalid input checks
- `Events`: validate `Minted`, `Burned`, `Blacklisted`, `Unblacklisted`, `GlobalPause`, and `GlobalUnpause`

## Recommended Execution Order

1. Write and review Hardhat unit tests for local token logic
2. Add Hardhat integration tests using mocked LayerZero endpoints
3. Add Hardhat negative and security-focused cases
4. Run testnet validation on Sepolia and BSC testnet
5. Add Foundry fuzz and invariant tests if the project is moving toward production
6. Add Playwright tests if the frontend bridge/admin flows also need end-to-end coverage

## Repo Docs

- [TEST_PLAN.md](/home/starxuser/pdpd-lz-oapp/TEST_PLAN.md)
- [TOOLS_FOR_TESTING.md](/home/starxuser/pdpd-lz-oapp/TOOLS_FOR_TESTING.md)
