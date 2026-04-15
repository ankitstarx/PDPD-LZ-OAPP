# Tools For Testing

This document explains which testing tools we should use for this omnichain contract project and why.

## Recommended Tooling

### 1. Hardhat

Use `Hardhat` as the main testing tool for this repository.

It is the best fit because:

- this repo is already built with Hardhat
- the contracts are already configured for Hardhat compile and deploy flows
- it works well with mocked LayerZero endpoints for local cross-chain testing
- it is the most practical choice for contract-level end-to-end tests in this codebase

Use Hardhat for:

- unit tests
- integration tests
- local cross-chain end-to-end tests
- admin flow tests
- pause and blacklist tests
- fee and peer configuration tests
- bridge send and receive tests using mocks

### 2. Foundry

Use `Foundry` as a secondary testing tool for advanced contract validation.

It is especially useful for:

- fuzz testing
- invariant testing
- edge-case and security-heavy validation
- gas-focused benchmarking

Use Foundry when we want stronger assurance around:

- replay protection
- blacklist and pause invariants
- token supply consistency across operations
- unexpected input combinations

### 3. Playwright

Use `Playwright` only if we also want frontend end-to-end testing.

Use Playwright for:

- wallet connection flow
- bridge UI flow
- admin panel flow
- form validation in the frontend
- browser-based user journey tests

This is not the main contract testing tool, but it is the right tool for full app-level E2E testing.

## Best Tool By Test Type

- `Unit tests`: Hardhat
- `Contract integration tests`: Hardhat
- `Local end-to-end contract tests`: Hardhat
- `Cross-chain mocked delivery tests`: Hardhat
- `Security negative tests`: Hardhat
- `Fuzz tests`: Foundry
- `Invariant tests`: Foundry
- `Gas profiling`: Foundry
- `Frontend/browser E2E`: Playwright
- `Real deployed testnet validation`: Hardhat scripts plus manual/test automation support

## Final Recommendation

For this project, the best overall setup is:

- `Hardhat` for main contract testing
- `Foundry` for advanced security and invariant testing
- `Playwright` for frontend/browser end-to-end testing

If we only choose one tool for contract end-to-end testing in this repo, choose `Hardhat`.
