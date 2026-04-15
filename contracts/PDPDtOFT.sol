// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {OFT} from "@layerzerolabs/lz-evm-oapp-v2/contracts/oft/OFT.sol";
import {Origin} from "@layerzerolabs/lz-evm-oapp-v2/contracts/oapp/OAppReceiver.sol";
import {MessagingFee} from "@layerzerolabs/lz-evm-oapp-v2/contracts/oapp/OAppSender.sol";
import {OptionsBuilder} from "@layerzerolabs/lz-evm-oapp-v2/contracts/oapp/libs/OptionsBuilder.sol";
import {Ownable2Step,Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";

/**
 * @title  Peggy The DeadPool Dog Coin (PDPD)
 * @notice Omnichain token built on LayerZero V2.
 */
contract PeggyTheDeadPoolDogCoin is
    OFT,
    Pausable,
    ReentrancyGuard,
    Ownable2Step
{
    using OptionsBuilder for bytes;
    using Address for address payable;

    // -------------------------------------------------------------------------
    // Constants
    // -------------------------------------------------------------------------

    /// @dev Identifies admin messages from normal OFT bridge messages.
    ///      Normal OFT messages always start with 12 zero bytes — no collision.
    bytes32 private constant ADMIN_HEADER =
        keccak256("PeggyTheDeadPoolDogCoin.AdminMessage.v1");

    uint8 private constant CMD_PAUSE = 0x01;
    uint8 private constant CMD_UNPAUSE = 0x02;
    uint8 private constant CMD_BL_ADD = 0x03;
    uint8 private constant CMD_BL_REMOVE = 0x04;

    /// @notice Max peer chains: ETH + BSC + 3 spare slots.
    uint8 public constant MAX_PEERS = 5;

    // -------------------------------------------------------------------------
    // Storage
    // -------------------------------------------------------------------------

    /// @notice Gas forwarded to each remote chain for admin execution.
    ///         Default 100k covers all admin commands. Increase via setRemoteGas()
    ///         only if LZ starts reverting with out-of-gas on the receiving chain.
    uint128 public remoteGas = 100_000;

    /// @notice Running total of all tokens ever minted on this chain.
    uint256 public totalMinted;

    /// @notice Running total of all tokens ever burned on this chain.
    uint256 public totalBurned;

    /// @notice Ordered list of registered peer chain EIDs.
    uint32[] private _peers;

    /// @notice 1-based index of each EID inside _peers. 0 = not registered.
    mapping(uint32 => uint256) private _peerIndex;

    /// @notice Addresses blocked from sending or receiving tokens on any chain.
    mapping(address => bool) public blacklisted;

    /// @notice Replay protection: hashes of admin messages already executed.
    mapping(bytes32 => bool) public processedMessages;

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------

    event Minted(address indexed to, uint256 amount);
    event Burned(address indexed from, uint256 amount);
    event Blacklisted(address indexed account);
    event Unblacklisted(address indexed account);
    event GlobalPause(address indexed caller);
    event GlobalUnpause(address indexed caller);
    event PeerRemoved(uint32 indexed eid);
    event RemoteGasUpdated(uint128 oldGas, uint128 newGas);
    event AdminMessageReceived(uint8 cmd, address account, uint32 srcEid);

    // -------------------------------------------------------------------------
    // Errors
    // -------------------------------------------------------------------------

    error ZeroAddress();
    error ZeroAmount();
    error SenderBlacklisted();
    error RecipientBlacklisted();
    error OwnerCannotBeBlacklisted();
    error AlreadyBlacklisted();
    error NotBlacklisted();
    error NoPeers();
    error TooManyPeers();
    error InsufficientFee();
    error BadAdminMsg();
    error UntrustedSource();
    error ReplayedMessage();
    error PeerNotRegistered();

    // -------------------------------------------------------------------------
    // Constructor
    // -------------------------------------------------------------------------

    constructor(
        address _endpoint,
        address _owner
    )
        OFT("Peggy The DeadPool Dog Coin", "PDPD", _endpoint, _owner)
        Ownable(_owner)
    {
        if (_endpoint == address(0)) revert ZeroAddress();
        if (_owner == address(0)) revert ZeroAddress();
    }

    // -------------------------------------------------------------------------
    // Peer management
    // -------------------------------------------------------------------------

    /// @notice Registers or deregisters a peer chain.
    ///         Pass bytes32(0) as the peer to remove a chain.
    function setPeer(uint32 _eid, bytes32 _peer) public override onlyOwner {
        super.setPeer(_eid, _peer);
        uint256 cachedIndex = _peerIndex[_eid];
        if (_peer != bytes32(0)) {
            if (cachedIndex == 0) {
                if (_peers.length >= MAX_PEERS) revert TooManyPeers();
                _peers.push(_eid);
                _peerIndex[_eid] = _peers.length;
            }
            emit PeerSet(_eid, _peer);
        } else {
            if (cachedIndex != 0) {
                _removePeer(_eid);
                emit PeerRemoved(_eid);
            }
        }
    }

    /// @notice Returns all registered peer chain EIDs.
    function getPeers() external view returns (uint32[] memory) {
        return _peers;
    }

    // -------------------------------------------------------------------------
    // Config
    // -------------------------------------------------------------------------

    /// @notice Adjusts the gas budget forwarded to each remote chain.
    /// Only increase this if LZ reports out-of-gas on the receiving end.
    function setRemoteGas(uint128 _gas) external onlyOwner {
        if (_gas == 0) revert ZeroAmount();
        emit RemoteGasUpdated(remoteGas, _gas);
        remoteGas = _gas;
    }

    // -------------------------------------------------------------------------
    // Cross-chain state inspection
    // -------------------------------------------------------------------------

    /// @notice Returns this chain's current admin state for cross-chain comparison.
    /// Call on each deployed chain and compare outputs to verify consistency.
    function getChainState()
        external
        view
        returns (bool isPaused, uint128 gas, uint32[] memory chainPeers)
    {
        return (paused(), remoteGas, _peers);
    }

    /// @notice Re-sends the current pause state to one specific peer that may
    /// have fallen out of sync after a failed LZ delivery.

    function forceSync(uint32 _eid) external payable onlyOwner nonReentrant {
        if (msg.value == 0) revert ZeroAmount();
        if (_peerIndex[_eid] == 0) revert PeerNotRegistered();
        uint8 cmd = paused() ? CMD_PAUSE : CMD_UNPAUSE;
        bytes memory msg_ = _encode(cmd, "");
        bytes memory opts = _opts();
        uint256 fee = _quote(_eid, msg_, opts, false).nativeFee;
        if (msg.value < fee) revert InsufficientFee();
        _lzSend(_eid, msg_, opts, MessagingFee(fee, 0), payable(msg.sender));
        uint256 remaining = msg.value - fee;
        if (remaining > 0) payable(msg.sender).sendValue(remaining);
    }

    /// @notice Returns the LZ fee needed to force-sync a specific peer.
    function getForceSyncFee(uint32 _eid) external view returns (uint256) {
        uint8 cmd = paused() ? CMD_PAUSE : CMD_UNPAUSE;
        return _quote(_eid, _encode(cmd, ""), _opts(), false).nativeFee;
    }

    // -------------------------------------------------------------------------
    // Fee getters — ALWAYS call first, pass the result as msg.value
    // -------------------------------------------------------------------------

    function getPauseFee() external view returns (uint256) {
        return _totalFee(_encode(CMD_PAUSE, ""));
    }

    function getUnpauseFee() external view returns (uint256) {  
        return _totalFee(_encode(CMD_UNPAUSE, ""));
    }

    function getBlacklistFee(address _a) external view returns (uint256) {
        return _totalFee(_encode(CMD_BL_ADD, abi.encodePacked(_a)));
    }

    function getUnblacklistFee(address _a) external view returns (uint256) {
        return _totalFee(_encode(CMD_BL_REMOVE, abi.encodePacked(_a)));
    }

    // -------------------------------------------------------------------------
    // Mint & Burn
    // -------------------------------------------------------------------------

    /// @notice Creates `_amount` new tokens and sends them to `_to`.
    function mint(address _to, uint256 _amount) external onlyOwner {
        if (_to == address(0)) revert ZeroAddress();
        if (_amount == 0) revert ZeroAmount();
        totalMinted += _amount;
        _mint(_to, _amount);
        emit Minted(_to, _amount);
    }

    /// @notice Permanently destroys `_amount` of the caller's own tokens.
    function burn(uint256 _amount) external {
        if (_amount == 0) revert ZeroAmount();
        totalBurned += _amount;
        _burn(msg.sender, _amount);
        emit Burned(msg.sender, _amount);
    }

    // -------------------------------------------------------------------------
    // Global Pause — single function, works with or without peers
    // -------------------------------------------------------------------------

    /// @notice Pauses transfers on this chain and all registered peers.
    /// Works immediately after deployment — no peers required.
    function pause() external payable onlyOwner nonReentrant {
        if (_peers.length > 0) {
            if (msg.value == 0) revert ZeroAmount();
            _broadcast(CMD_PAUSE, "");
        } else if (msg.value > 0) {
            payable(msg.sender).sendValue(msg.value);
        }
        _pause();
        emit GlobalPause(msg.sender);
    }

    /// @notice Unpauses transfers on this chain and all registered peers.
    function unpause() external payable onlyOwner nonReentrant {
        if (_peers.length > 0) {
            if (msg.value == 0) revert ZeroAmount();
            _unpause();
            _broadcast(CMD_UNPAUSE, "");
        } else {
            if (msg.value > 0) payable(msg.sender).sendValue(msg.value);
            _unpause();
        }
        emit GlobalUnpause(msg.sender);
    }

    // -------------------------------------------------------------------------
    // Global Blacklist
    // -------------------------------------------------------------------------

    /// @notice Blacklists `_a` on this chain and all registered peers.
    function blacklist(address _a) external payable onlyOwner nonReentrant {
        if (msg.value == 0) revert ZeroAmount();
        _checkTarget(_a);
        if (blacklisted[_a]) revert AlreadyBlacklisted();
        if (_peers.length == 0) revert NoPeers();
        blacklisted[_a] = true;
        emit Blacklisted(_a);
        _broadcast(CMD_BL_ADD, abi.encodePacked(_a));
    }

    /// @notice Removes `_a` from the blacklist on this chain and all peers.
    function unblacklist(address _a) external payable onlyOwner nonReentrant {
        if (msg.value == 0) revert ZeroAmount();
        if (_a == address(0)) revert ZeroAddress();
        if (!blacklisted[_a]) revert NotBlacklisted();
        if (_peers.length == 0) revert NoPeers();
        delete blacklisted[_a];
        emit Unblacklisted(_a);
        _broadcast(CMD_BL_REMOVE, abi.encodePacked(_a));
    }

    // -------------------------------------------------------------------------
    // ETH / BNB recovery
    // -------------------------------------------------------------------------

    /// @notice Withdraws ETH/BNB that has collected in the contract.
    function withdrawNative(
        address payable _to,
        uint256 _amount
    ) external onlyOwner nonReentrant {
        if (_to == address(0)) revert ZeroAddress();
        if (_amount == 0) revert ZeroAmount();
        _to.sendValue(_amount);
    }

    /// @dev Accepts ETH from any source. Recover excess with withdrawNative().
    receive() external payable {}

    // -------------------------------------------------------------------------
    // Ownership — resolves Ownable vs Ownable2Step diamond conflict
    // -------------------------------------------------------------------------

    function transferOwnership(
        address newOwner
    ) public override(Ownable, Ownable2Step) onlyOwner {
        super.transferOwnership(newOwner);
    }

    function _transferOwnership(
        address newOwner
    ) internal override(Ownable, Ownable2Step) {
        super._transferOwnership(newOwner);
    }

    // -------------------------------------------------------------------------
    // Internal — transfer hook
    // Runs on every token movement: transfer, mint, burn, and bridge debit.
    // Single checkpoint for pause and blacklist — nothing bypasses this.
    // -------------------------------------------------------------------------

    function _update(
        address from,
        address to,
        uint256 amount
    ) internal override {
        _requireNotPaused();
        bool isFromBlacklisted = blacklisted[from];
        bool isToBlacklisted = blacklisted[to];
        if (from != address(0) && isFromBlacklisted) revert SenderBlacklisted();
        if (to != address(0) && isToBlacklisted) revert RecipientBlacklisted();
        super._update(from, to, amount);
    }

    // -------------------------------------------------------------------------
    // Internal — bridge hooks (defensive depth on top of _update)
    // -------------------------------------------------------------------------

    /// @dev Runs on the sending chain when a user bridges tokens out.
    ///      Explicit early-fail layer before _update runs internally via _burn.
    function _debit(
        address _from,
        uint256 _amount,
        uint256 _minAmount,
        uint32 _dstEid
    ) internal override returns (uint256, uint256) {
        _requireNotPaused();
        if (blacklisted[_from]) revert SenderBlacklisted();
        return super._debit(_from, _amount, _minAmount, _dstEid);
    }

    /// @dev Runs on the receiving chain when bridged tokens arrive.
    function _credit(
        address _to,
        uint256 _amount,
        uint32 _srcEid
    ) internal override returns (uint256) {
        _requireNotPaused();
        if (blacklisted[_to]) revert RecipientBlacklisted();
        return super._credit(_to, _amount, _srcEid);
    }

    // -------------------------------------------------------------------------
    // Internal — LZ receive
    // -------------------------------------------------------------------------

    function _lzReceive(
        Origin calldata _origin,
        bytes32 _guid,
        bytes calldata _msg,
        address _executor,
        bytes calldata _extra
    ) internal override {
        bytes32 expected = peers[_origin.srcEid];
        if (expected == bytes32(0)) revert UntrustedSource();
        if (_origin.sender != expected) revert UntrustedSource();

        if (_msg.length >= 33 && bytes32(_msg[0:32]) == ADMIN_HEADER) {
            bytes32 msgHash = keccak256(abi.encodePacked(_guid, _msg));
            if (processedMessages[msgHash]) revert ReplayedMessage();
            processedMessages[msgHash] = true;
            _handleAdmin(_msg, _origin.srcEid);
        } else {
            super._lzReceive(_origin, _guid, _msg, _executor, _extra);
        }
    }

    // -------------------------------------------------------------------------
    // Internal — helpers
    // -------------------------------------------------------------------------

    function _opts() internal view returns (bytes memory) {
        return
            OptionsBuilder.newOptions().addExecutorLzReceiveOption(
                remoteGas,
                0
            );
    }

    function _encode(
        uint8 _cmd,
        bytes memory _payload
    ) internal pure returns (bytes memory) {
        return abi.encodePacked(ADMIN_HEADER, _cmd, _payload);
    }

    function _totalFee(
        bytes memory _msg
    ) internal view returns (uint256 total) {
        bytes memory opts = _opts();
        uint256 len = _peers.length;
        for (uint256 i = 0; i < len; ) {
            total += _quote(_peers[i], _msg, opts, false).nativeFee;
            unchecked {
                ++i;
            }
        }
    }

    function _broadcast(uint8 _cmd, bytes memory _payload) internal {
        bytes memory msg_ = _encode(_cmd, _payload);
        bytes memory opts = _opts();
        uint256 len = _peers.length;

        // ── Pass 1: compute total required fee 
        uint256 totalRequired;
        for (uint256 i = 0; i < len; ) {
            totalRequired += _quote(_peers[i], msg_, opts, false).nativeFee;
            unchecked {
                ++i;
            }
        }

        // ── Pre-flight check: revert cleanly before touching LZ 
        if (msg.value < totalRequired) revert InsufficientFee();

        // ── Pass 2: send to every peer 
        uint256 remaining = msg.value;
        for (uint256 i = 0; i < len; ) {
            uint32 eid = _peers[i];
            uint256 fee = _quote(eid, msg_, opts, false).nativeFee;
            unchecked {
                remaining -= fee;
            }
            _lzSend(eid, msg_, opts, MessagingFee(fee, 0), payable(msg.sender));
            unchecked {
                ++i;
            }
        }

        // ── Refund any excess ETH 
        if (remaining > 0) payable(msg.sender).sendValue(remaining);
    }

    function _handleAdmin(bytes calldata _msg, uint32 _srcEid) internal {
        uint8 cmd = uint8(_msg[32]);
        bool isPaused = paused();

        if (cmd == CMD_PAUSE) {
            if (!isPaused) {
                _pause();
                emit GlobalPause(address(0));
            }
            emit AdminMessageReceived(cmd, address(0), _srcEid);
            return;
        }

        if (cmd == CMD_UNPAUSE) {
            if (isPaused) {
                _unpause();
                emit GlobalUnpause(address(0));
            }
            emit AdminMessageReceived(cmd, address(0), _srcEid);
            return;
        }

        if (cmd == CMD_BL_ADD || cmd == CMD_BL_REMOVE) {
            if (_msg.length < 53) revert BadAdminMsg();
            address account = address(bytes20(_msg[33:53]));
            if (cmd == CMD_BL_ADD && !blacklisted[account]) {
                blacklisted[account] = true;
                emit Blacklisted(account);
            } else if (cmd == CMD_BL_REMOVE && blacklisted[account]) {
                delete blacklisted[account];
                emit Unblacklisted(account);
            }
            emit AdminMessageReceived(cmd, account, _srcEid);
            return;
        }

        revert BadAdminMsg();
    }

    function _checkTarget(address _a) internal view {
        if (_a == address(0)) revert ZeroAddress();
        if (_a == owner()) revert OwnerCannotBeBlacklisted();
    }

    function _removePeer(uint32 _eid) internal {
        uint256 idx = _peerIndex[_eid] - 1;
        uint32 last = _peers[_peers.length - 1];
        _peers[idx] = last;
        _peerIndex[last] = idx + 1;
        _peers.pop();
        delete _peerIndex[_eid];
    }
}
