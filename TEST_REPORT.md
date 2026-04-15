# PeggyTheDeadPoolDogCoin — Complete Test Report

**Contract:** `PeggyTheDeadPoolDogCoin` (`PDPDt5`)  
**File:** `contracts/PDPDtOFT.sol`  
**Date:** 2026-04-08  
**Total tests:** 93 passing, 0 failing  
**Framework:** Hardhat + Chai + `@nomicfoundation/hardhat-chai-matchers`

---

## 1. How to Run

```bash
# Run all tests (93 tests)
npx hardhat test

# Run only the E2E suite
npx hardhat test test/PDPDtOFT.e2e.ts

# Run individual suites
npx hardhat test test/PDPDtOFT.ts
npx hardhat test test/PDPDtOFT.extra.ts
npx hardhat test test/PDPDtOFT.e2e.ts
```

---

## 2. Test Architecture

### Mock Infrastructure

All tests run locally using `contracts/mocks/EndpointV2Mock.sol` — a minimal stub of the LayerZero V2 endpoint. It records the last outbound message (`lastMessage`, `lastGuid`, `lastNonce`) and exposes a `deliverMessage()` helper that calls `lzReceive` directly on the destination contract, simulating LayerZero packet delivery without any real network.

### Fixture Pattern

Every test file defines a `deployFixture()` that:
1. Deploys two `EndpointV2Mock` instances on distinct EIDs (`SRC_EID = 40161`, `DST_EID = 40102`)
2. Deploys two `PeggyTheDeadPoolDogCoin` tokens, one per endpoint
3. Wires them as peers (`setPeer` both directions)

A second fixture `deployNoPeers()` deploys a single token with no peers, used to test local-only code paths.

### Helper Functions

| Helper | Purpose |
|--------|---------|
| `deliverLastMessage(src, srcEp, dst, dstEp, srcEid)` | Replays the most recent LZ message from `srcEp` into `dstEp` |
| `deliverRaw(srcToken, dstToken, dstEp, payload)` | Injects a hand-crafted payload from a trusted source, used for `BadAdminMsg` and idempotency tests |
| `addressToBytes32(addr)` | Pads an address to the 32-byte format that LayerZero uses for peer identity |

---

## 3. Test Files

| File | Suite name | Tests |
|------|-----------|-------|
| `test/PDPDtOFT.ts` | Foundational Tests | 9 |
| `test/PDPDtOFT.extra.ts` | Extra Tests | 14 |
| `test/PDPDtOFT.e2e.ts` | Comprehensive E2E | 70 |
| **Total** | | **93** |

---

## 4. All Test Cases

### 4.1 Foundational Tests (`PDPDtOFT.ts`)

#### Deployment & Metadata
| # | Test | Result |
|---|------|--------|
| 1 | Initial state: name, symbol, owner, endpoint, remoteGas | PASS |
| 2 | Constructor rejects zero endpoint address | PASS |
| 3 | Constructor rejects zero owner address | PASS |

#### Core Token Logic
| # | Test | Result |
|---|------|--------|
| 4 | `mint()` increases balance and `totalMinted` | PASS |
| 5 | `burn()` decreases balance and increases `totalBurned` | PASS |
| 6 | Standard `transfer()` moves tokens correctly | PASS |

#### Basic Governance
| # | Test | Result |
|---|------|--------|
| 7 | `pause()` blocks transfers with `EnforcedPause` | PASS |
| 8 | `unpause()` restores transfers | PASS |
| 9 | `blacklist()` blocks sender with `SenderBlacklisted` | PASS |

#### Bridging (OFT)
| # | Test | Result |
|---|------|--------|
| 10 | `send()` debits source, `deliverMessage` credits destination | PASS |

---

### 4.2 Extra Tests (`PDPDtOFT.extra.ts`)

#### Event Emissions
| # | Test | Result |
|---|------|--------|
| 11 | `pause()` emits `GlobalPause(owner)`, `unpause()` emits `GlobalUnpause(owner)` | PASS |
| 12 | `blacklist()` emits `Blacklisted`, `unblacklist()` emits `Unblacklisted` | PASS |
| 13 | `setRemoteGas()` emits `RemoteGasUpdated(old, new)` | PASS |

#### Access Control
| # | Test | Result |
|---|------|--------|
| 14 | All `onlyOwner` functions revert with `OwnableUnauthorizedAccount` for non-owner | PASS |

#### State Sync & Inspection
| # | Test | Result |
|---|------|--------|
| 15 | `getChainState()` returns correct `isPaused`, `gas`, `chainPeers` | PASS |
| 16 | `forceSync()` sends state to a registered peer | PASS |
| 17 | `forceSync()` reverts with `PeerNotRegistered` for unknown EID | PASS |

#### Advanced Edge Cases
| # | Test | Result |
|---|------|--------|
| 18 | `pause()` on already-paused contract reverts with `EnforcedPause` | PASS |
| 19 | `unpause()` on already-unpaused contract reverts with `ExpectedPause` | PASS |
| 20 | `pause()` with fee below required reverts with `InsufficientFee` | PASS |
| 21 | `blacklist(owner)` reverts with `OwnerCannotBeBlacklisted` | PASS |

#### Replay Protection & Security
| # | Test | Result |
|---|------|--------|
| 22 | Admin message replayed with same GUID reverts with `ReplayedMessage` | PASS |
| 23 | Admin message from wrong sender reverts with `OnlyPeer` | PASS |

#### Peer Removal (Swap-and-Pop)
| # | Test | Result |
|---|------|--------|
| 24 | Adding/removing peers updates `getPauseFee()` correctly | PASS |

---

### 4.3 Comprehensive E2E Tests (`PDPDtOFT.e2e.ts`)

#### Mint Validation
| # | Test | Result |
|---|------|--------|
| 25 | `mint(address(0), n)` reverts with `ZeroAddress` | PASS |
| 26 | `mint(alice, 0)` reverts with `ZeroAmount` | PASS |
| 27 | `mint()` while paused reverts with `EnforcedPause` | PASS |
| 28 | `mint()` to blacklisted recipient reverts with `RecipientBlacklisted` | PASS |

#### Burn Validation
| # | Test | Result |
|---|------|--------|
| 29 | `burn(0)` reverts with `ZeroAmount` | PASS |
| 30 | `burn()` while paused reverts with `EnforcedPause` | PASS |
| 31 | `burn()` more than balance reverts (ERC20 insufficient balance) | PASS |
| 32 | `burn()` emits `Burned(from, amount)` | PASS |

#### Transfer Edge Cases
| # | Test | Result |
|---|------|--------|
| 33 | `transfer()` to blacklisted recipient reverts with `RecipientBlacklisted` | PASS |
| 34 | `transfer()` while paused reverts with `EnforcedPause` | PASS |

#### Blacklist Validation
| # | Test | Result |
|---|------|--------|
| 35 | `blacklist(address(0))` reverts with `ZeroAddress` | PASS |
| 36 | `blacklist()` on already-blacklisted address reverts with `AlreadyBlacklisted` | PASS |
| 37 | `blacklist()` with no peers reverts with `NoPeers` | PASS |
| 38 | `unblacklist(address(0))` reverts with `ZeroAddress` | PASS |
| 39 | `unblacklist()` on non-blacklisted address reverts with `NotBlacklisted` | PASS |
| 40 | `unblacklist()` with no peers reverts with `NoPeers` | PASS |

#### setRemoteGas
| # | Test | Result |
|---|------|--------|
| 41 | `setRemoteGas(0)` reverts with `ZeroAmount` | PASS |
| 42 | `setRemoteGas(n)` updates `remoteGas` storage correctly | PASS |

#### withdrawNative
| # | Test | Result |
|---|------|--------|
| 43 | Owner withdraws ETH from contract to recipient | PASS |
| 44 | `withdrawNative(address(0), n)` reverts with `ZeroAddress` | PASS |
| 45 | `withdrawNative(addr, 0)` reverts with `ZeroAmount` | PASS |
| 46 | Non-owner `withdrawNative()` reverts with `OwnableUnauthorizedAccount` | PASS |

#### receive()
| # | Test | Result |
|---|------|--------|
| 47 | Contract accepts plain ETH transfers via `receive()` | PASS |

#### Peer Management
| # | Test | Result |
|---|------|--------|
| 48 | Adding a 6th peer reverts with `TooManyPeers` (MAX_PEERS = 5) | PASS |
| 49 | `getPeers()` reflects additions and removals accurately | PASS |
| 50 | Removing the only peer leaves an empty list | PASS |
| 51 | Removing a non-registered EID is a no-op (no revert) | PASS |

#### Pause / Unpause with No Peers
| # | Test | Result |
|---|------|--------|
| 52 | `pause()` with no peers requires no fee | PASS |
| 53 | `pause()` with no peers refunds excess ETH to caller | PASS |
| 54 | `unpause()` with no peers requires no fee | PASS |

#### `_payNative` Exact-Match Enforcement
| # | Test | Result |
|---|------|--------|
| 55 | `pause({value: fee + 1})` reverts with `NotEnoughNative` | PASS |
| 56 | `pause({value: fee - 1})` reverts with `InsufficientFee` | PASS |
| 57 | `pause({value: fee})` succeeds (exact match) | PASS |

#### Fee Getters with No Peers
| # | Test | Result |
|---|------|--------|
| 58 | `getPauseFee()` returns `0` when no peers are registered | PASS |
| 59 | `getUnpauseFee()` returns `0` when no peers are registered | PASS |

#### getChainState Live Accuracy
| # | Test | Result |
|---|------|--------|
| 60 | `isPaused` field updates after `pause()` and `unpause()` | PASS |
| 61 | `gas` field updates after `setRemoteGas()` | PASS |

#### Cross-Chain: CMD_PAUSE Delivery
| # | Test | Result |
|---|------|--------|
| 62 | `pause()` sends admin msg; delivery pauses destination chain, emits `GlobalPause(address(0))` and `AdminMessageReceived` | PASS |
| 63 | `CMD_PAUSE` delivered to already-paused destination is idempotent (no revert) | PASS |

#### Cross-Chain: CMD_UNPAUSE Delivery
| # | Test | Result |
|---|------|--------|
| 64 | `unpause()` sends admin msg; delivery unpauses destination chain, emits `GlobalUnpause(address(0))` and `AdminMessageReceived` | PASS |
| 65 | `CMD_UNPAUSE` delivered to already-unpaused destination is idempotent | PASS |

#### Cross-Chain: CMD_BL_ADD Delivery
| # | Test | Result |
|---|------|--------|
| 66 | `blacklist()` sends admin msg; delivery blacklists address on destination, emits `Blacklisted` and `AdminMessageReceived` | PASS |
| 67 | `CMD_BL_ADD` for already-blacklisted address on destination is idempotent | PASS |

#### Cross-Chain: CMD_BL_REMOVE Delivery
| # | Test | Result |
|---|------|--------|
| 68 | `unblacklist()` sends admin msg; delivery unblacklists address on destination, emits `Unblacklisted` and `AdminMessageReceived` | PASS |

#### forceSync Edge Cases
| # | Test | Result |
|---|------|--------|
| 69 | `forceSync({value: 0})` reverts with `ZeroAmount` | PASS |
| 70 | `forceSync()` with exact fee delivers current pause state to destination | PASS |

#### BadAdminMsg Paths
| # | Test | Result |
|---|------|--------|
| 71 | Admin message with unknown command byte (0x99) reverts with `BadAdminMsg` | PASS |
| 72 | `CMD_BL_ADD` with payload shorter than 53 bytes reverts with `BadAdminMsg` | PASS |
| 73 | `CMD_BL_REMOVE` with payload shorter than 53 bytes reverts with `BadAdminMsg` | PASS |

#### Bridge Guards
| # | Test | Result |
|---|------|--------|
| 74 | `send()` (bridge out) while paused reverts with `EnforcedPause` via `_debit` | PASS |
| 75 | `send()` from blacklisted sender reverts with `SenderBlacklisted` via `_debit` | PASS |
| 76 | Bridged tokens arriving for a blacklisted recipient revert with `RecipientBlacklisted` via `_credit` | PASS |

#### Ownable2Step
| # | Test | Result |
|---|------|--------|
| 77 | `transferOwnership()` sets `pendingOwner` but does not immediately change `owner` | PASS |
| 78 | `acceptOwnership()` by pending owner completes the transfer | PASS |
| 79 | `acceptOwnership()` by a non-pending address reverts with `OwnableUnauthorizedAccount` | PASS |

#### Admin vs OFT Message Dispatch
| # | Test | Result |
|---|------|--------|
| 80 | Normal OFT bridge message is routed to OFT receiver and does NOT set `processedMessages` | PASS |

#### 3-Chain Scenario via forceSync
| # | Test | Result |
|---|------|--------|
| 81 | Pause state propagates to two destination chains using `forceSync` per peer | PASS |

#### Minted / Burned Events
| # | Test | Result |
|---|------|--------|
| 82 | `mint()` emits `Minted(to, amount)` | PASS |
| 83 | `totalMinted` and `totalBurned` accumulate correctly across multiple operations | PASS |

#### PeerSet / PeerRemoved Events
| # | Test | Result |
|---|------|--------|
| 84 | Zeroing a peer via `setPeer(eid, 0x00)` emits `PeerRemoved(eid)` | PASS |
| 85 | Registering a new peer emits `PeerSet` | PASS |
| 86 | Updating an existing peer (same EID, new address) does not create a duplicate entry in `_peers` | PASS |

#### ZeroAmount Guards on Payable Governance Functions
| # | Test | Result |
|---|------|--------|
| 87 | `pause({value: 0})` with peers reverts with `ZeroAmount` | PASS |
| 88 | `unpause({value: 0})` with peers reverts with `ZeroAmount` | PASS |
| 89 | `blacklist(addr, {value: 0})` reverts with `ZeroAmount` | PASS |
| 90 | `unblacklist(addr, {value: 0})` reverts with `ZeroAmount` | PASS |

#### forceSync — InsufficientFee Path
| # | Test | Result |
|---|------|--------|
| 91 | `forceSync({value: fee - 1})` reverts with `InsufficientFee` | PASS |
| 92 | `getForceSyncFee()` returns correct quoted fee in unpaused state | PASS |
| 93 | `getForceSyncFee()` returns correct quoted fee in paused state | PASS |

#### CMD_BL_REMOVE Idempotent Path
| # | Test | Result |
|---|------|--------|
| 94 | Delivering `CMD_BL_REMOVE` for a non-blacklisted address emits only `AdminMessageReceived`, not `Unblacklisted` | PASS |

---

## 5. Contract Function Coverage

| Function | Branches | Covered | Notes |
|----------|---------|---------|-------|
| `constructor` | zero endpoint, zero owner | ✅ | Tests #2, #3 |
| `setPeer` | add new, update existing, remove, TooManyPeers | ✅ | Tests #48–51, #84–86 |
| `getPeers` | empty, populated | ✅ | Test #49 |
| `setRemoteGas` | zero, valid | ✅ | Tests #41–42 |
| `getChainState` | unpaused/paused, gas, peers | ✅ | Tests #15, #60–61 |
| `forceSync` | ZeroAmount, PeerNotRegistered, InsufficientFee, exact fee | ✅ | Tests #69–70, #91 |
| `getForceSyncFee` | unpaused, paused | ✅ | Tests #92–93 |
| `getPauseFee` | zero peers, one peer | ✅ | Tests #58 |
| `getUnpauseFee` | zero peers, one peer | ✅ | Test #59 |
| `getBlacklistFee` | used in all blacklist tests | ✅ | |
| `getUnblacklistFee` | used in all unblacklist tests | ✅ | |
| `mint` | ZeroAddress, ZeroAmount, paused, blacklisted recipient, success | ✅ | Tests #25–28, #82–83 |
| `burn` | ZeroAmount, paused, over-balance, success, event | ✅ | Tests #29–32 |
| `pause` | ZeroAmount (value=0), InsufficientFee, NotEnoughNative (excess), no peers, exact fee, re-pause | ✅ | Tests #7, #18, #20, #52–57, #87 |
| `unpause` | ZeroAmount (value=0), no peers, not paused, success | ✅ | Tests #8, #19, #54, #88 |
| `blacklist` | ZeroAmount, ZeroAddress, OwnerCannotBeBlacklisted, AlreadyBlacklisted, NoPeers, success | ✅ | Tests #21, #35–37, #66, #89 |
| `unblacklist` | ZeroAmount, ZeroAddress, NotBlacklisted, NoPeers, success | ✅ | Tests #38–40, #68, #90 |
| `withdrawNative` | ZeroAddress, ZeroAmount, non-owner, success | ✅ | Tests #43–46 |
| `receive` | plain ETH accepted | ✅ | Test #47 |
| `transferOwnership` | two-step, non-owner acceptOwnership | ✅ | Tests #77–79 |
| `_update` | paused, sender blacklisted, recipient blacklisted, both null (mint/burn) | ✅ | Tests #27–34 |
| `_debit` | paused, sender blacklisted | ✅ | Tests #74–75 |
| `_credit` | paused (implicit), recipient blacklisted | ✅ | Test #76 |
| `_lzReceive` | UntrustedSource, ReplayedMessage, admin path, OFT path | ✅ | Tests #22–23, #62–68, #80 |
| `_handleAdmin` | CMD_PAUSE (paused/unpaused dst), CMD_UNPAUSE (paused/unpaused dst), CMD_BL_ADD (fresh/duplicate), CMD_BL_REMOVE (blacklisted/not-blacklisted), short payload, unknown cmd | ✅ | Tests #62–68, #71–73, #94 |
| `_broadcast` | InsufficientFee, success | ✅ | Tests #20, #56 |
| `_removePeer` | swap-and-pop correctness | ✅ | Tests #24, #49–50 |
| `_checkTarget` | ZeroAddress, owner | ✅ | Tests #21, #35 |

---

## 6. Known Issue — `_payNative` Exact-Match Constraint

### Description

`OAppSender._payNative` (LayerZero dependency) enforces:

```solidity
if (msg.value != _nativeFee) revert NotEnoughNative(msg.value);
```

The contract uses `_lzSend` in a loop inside `_broadcast` (called by `pause`, `unpause`, `blacklist`, `unblacklist`). Each loop iteration calls `_payNative(per_peer_fee)` while `msg.value` still holds the total for all peers. This makes **broadcasting to 2+ peers impossible** in a single transaction, because `per_peer_fee != total_fee`.

The same constraint makes the excess-ETH refund logic in `_broadcast` and `forceSync` structurally unreachable — any value above the exact fee will be rejected before the refund code runs.

### Impact

- `pause()`, `unpause()`, `blacklist()`, `unblacklist()` can only target **1 peer per call** with the current code.
- Deploying with 2+ peers and trying to broadcast will always revert with `NotEnoughNative`.

### Fix

Override `_payNative` in `PeggyTheDeadPoolDogCoin` to use `<` instead of `!=`, exactly as documented in `OAppSender.sol` and implemented in `OmniCounterAbstract`:

```solidity
function _payNative(uint256 _nativeFee) internal override returns (uint256) {
    if (msg.value < _nativeFee) revert NotEnoughNative(msg.value);
    return _nativeFee;
}
```

This allows total `msg.value` to exceed the per-call fee, which is required for multi-peer loops.

---

## 7. Coverage Summary

| Category | Tests |
|----------|-------|
| Constructor & deployment | 3 |
| Mint / Burn / Transfer | 11 |
| Access control (onlyOwner) | 2 |
| Pause / Unpause | 13 |
| Blacklist / Unblacklist | 12 |
| Peer management | 8 |
| Remote gas | 3 |
| withdrawNative | 4 |
| receive() | 1 |
| Cross-chain admin (CMD_PAUSE/UNPAUSE/BL_ADD/BL_REMOVE) | 8 |
| forceSync | 5 |
| BadAdminMsg / security | 5 |
| Bridge guards (_debit / _credit) | 3 |
| Ownable2Step | 3 |
| Events | 7 |
| Fee getters | 5 |
| getChainState | 2 |
| Message dispatch (admin vs OFT) | 1 |
| ZeroAmount guards on payable fns | 4 |
| **Total** | **93** |

---

## 8. What Is NOT Tested Here

| Scenario | Reason |
|----------|--------|
| Multi-peer `pause()` / `blacklist()` broadcast | Blocked by `_payNative` exact-match bug (see §6) |
| Excess ETH refund in `_broadcast` / `forceSync` | Same root cause — code is unreachable |
| ERC20 `transferFrom` / allowance flows | Inherited from OpenZeppelin ERC20; not custom logic |
| Gas consumption benchmarks | Requires Foundry or `hardhat-gas-reporter` |
| Real testnet behavior (Sepolia / BSC testnet) | Requires live deployment; mock endpoints cannot simulate real LZ fees or ordering |
| Foundry fuzz / invariant tests | Out of scope for this Hardhat suite |

---

## 9. Recommended Next Steps

1. **Fix the `_payNative` override** (see §6) and add tests confirming 2-peer broadcast works.
2. **Fuzz testing with Foundry** — balance conservation, blacklist/pause invariants, replay safety.
3. **Testnet validation** — deploy to Sepolia + BSC testnet, run `scripts/wire.ts` and `scripts/bridge.ts`, verify real LZ fee quoting and message delivery.
4. **Gas snapshot** — add `hardhat-gas-reporter` to track gas costs for mint, burn, send, pause, and blacklist.
