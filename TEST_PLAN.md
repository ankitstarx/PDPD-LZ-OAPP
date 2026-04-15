# Contract Test Plan

This document lists the tests we should perform for the `PeggyTheDeadPoolDogCoin` omnichain token contract before considering it production-ready.

## Planned Tests

- `Deployment`: verify name, symbol, owner, endpoint, `remoteGas`, and initial total supply.
- `Constructor validation`: reject zero owner and invalid endpoint setup.
- `Access control`: confirm `onlyOwner` protection on `mint`, `setPeer`, `setRemoteGas`, `pauseLocal`, `unpauseLocal`, `pauseAllChains`, `unpauseAllChains`, `blacklistLocal`, `unblacklistLocal`, `blacklistAllChains`, `unblacklistAllChains`, and `withdrawNative`.
- `Mint`: owner can mint, total supply increases, recipient balance increases, zero address reverts, zero amount reverts.
- `Burn`: holder can burn own tokens, total supply decreases, zero amount reverts.
- `BurnFrom`: approved spender can burn, allowance decreases correctly, insufficient allowance reverts, zero amount reverts.
- `ERC20 transfer`: normal `transfer` and `transferFrom` work as expected.
- `ERC20 failure cases`: insufficient balance and insufficient allowance revert.
- `Pause local`: owner can pause and unpause, paused state flips correctly.
- `Pause enforcement`: while paused, `transfer`, `transferFrom`, `mint`, `burn`, and bridge debit/credit paths must fail.
- `Blacklist local`: owner can blacklist and unblacklist addresses.
- `Blacklist validation`: zero address, owner address, duplicate blacklist, and removing non-blacklisted address should revert.
- `Blacklist enforcement`: blacklisted sender cannot transfer or bridge out.
- `Blacklist enforcement`: blacklisted recipient cannot receive transfer or mint/bridge credit.
- `Peer management`: `setPeer` adds peer, updates peer, removes peer, and does not duplicate peer tracking.
- `Remote gas config`: `setRemoteGas` updates value and rejects zero.
- `Fee getters`: `getPauseFee`, `getUnpauseFee`, `getBlacklistFee`, and `getUnblacklistFee` return correct values with zero, one, and multiple peers.
- `Global pause broadcast`: `pauseAllChains` pauses locally and builds/sends admin message.
- `Global unpause broadcast`: `unpauseAllChains` unpauses locally and builds/sends admin message.
- `Global blacklist broadcast`: `blacklistAllChains` blacklists locally and sends remote admin message.
- `Global unblacklist broadcast`: `unblacklistAllChains` unblacklists locally and sends remote admin message.
- `Fee protection`: global actions revert when peers are missing or native fee is insufficient.
- `Replay protection`: the same admin message cannot be processed twice.
- `Trusted source check`: admin delivery from unknown peer or wrong sender must revert.
- `Bad admin payloads`: malformed command, short payload, or invalid command byte must revert.
- `Cross-chain pause receive`: remote `CMD_PAUSE` pauses destination chain.
- `Cross-chain unpause receive`: remote `CMD_UNPAUSE` unpauses destination chain.
- `Cross-chain blacklist receive`: remote `CMD_BL_ADD` blacklists target on destination chain.
- `Cross-chain unblacklist receive`: remote `CMD_BL_REMOVE` clears blacklist on destination chain.
- `OFT bridge send`: source burns/debits correctly, message is produced, destination credits/mints correctly.
- `OFT bridge restrictions`: paused destination should reject incoming credit if `_update` enforces pause there.
- `Withdraw native`: owner can withdraw ETH/BNB from contract, zero address and zero amount revert.
- `Events`: verify `Minted`, `Burned`, `Blacklisted`, `Unblacklisted`, `GlobalPause`, and `GlobalUnpause`.

## Test Types Needed

- `Unit tests`: each function in isolation.
- `Integration tests`: two token instances plus mocked LayerZero endpoints to simulate cross-chain behavior.
- `Negative/security tests`: unauthorized calls, malformed packets, replay attacks, blacklist/pause enforcement, and insufficient fee cases.
- `State transition tests`: verify balances, supply, pause state, peer state, and blacklist state after each action.
- `Testnet end-to-end tests`: after local tests pass, deploy to Sepolia and BSC testnet and verify real bridge messaging, fee quoting, and admin synchronization.
- `Optional advanced tests`: fuzz or invariant tests for balance conservation, replay safety, and blacklist/pause invariants.
- `Optional non-functional tests`: gas snapshots for mint, burn, send, and admin broadcasts.

## Suggested Order

1. Start with unit tests for local token logic.
2. Add integration tests using mocked LayerZero endpoints.
3. Add negative and security-focused tests.
4. Run testnet end-to-end validation on deployed contracts.
5. Add optional fuzz, invariant, and gas tests if this is moving toward production.
