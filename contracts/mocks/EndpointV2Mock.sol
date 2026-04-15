// SPDX-License-Identifier: MIT
pragma solidity ^0.8.22;

import { ILayerZeroEndpointV2, MessagingParams, MessagingReceipt, MessagingFee, Origin } from "@layerzerolabs/lz-evm-protocol-v2/contracts/interfaces/ILayerZeroEndpointV2.sol";
import { SetConfigParam } from "@layerzerolabs/lz-evm-protocol-v2/contracts/interfaces/IMessageLibManager.sol";
import { ILayerZeroReceiver } from "@layerzerolabs/lz-evm-protocol-v2/contracts/interfaces/ILayerZeroReceiver.sol";

/**
 * @dev Minimal mock of LayerZero EndpointV2 for local unit testing.
 *      Implements functions called by OFT/OApp; all other methods are no-op stubs.
 */
contract EndpointV2Mock is ILayerZeroEndpointV2 {

    uint32 private _eid;
    uint64 public nonce;

    // configurable fee returned by quote()
    uint256 public quotedFee = 0.001 ether;
    uint32 public lastDstEid;
    bytes32 public lastReceiver;
    bytes public lastMessage;
    bytes public lastOptions;
    bool public lastPayInLzToken;
    address public lastRefundAddress;
    uint256 public lastValue;
    bytes32 public lastGuid;
    uint64 public lastNonce;

    constructor(uint32 eid_) {
        _eid = eid_;
        nonce = 1;
    }

    function eid() external view returns (uint32) { return _eid; }

    function setQuotedFee(uint256 _fee) external { quotedFee = _fee; }

    // -------------------------------------------------------------------------
    // Core functions called by OApp/OFT
    // -------------------------------------------------------------------------

    function setDelegate(address) external {}

    function quote(MessagingParams calldata, address)
        external view returns (MessagingFee memory)
    {
        return MessagingFee(quotedFee, 0);
    }

    function send(MessagingParams calldata _params, address _refundAddress)
        external payable returns (MessagingReceipt memory)
    {
        lastDstEid = _params.dstEid;
        lastReceiver = _params.receiver;
        lastMessage = _params.message;
        lastOptions = _params.options;
        lastPayInLzToken = _params.payInLzToken;
        lastRefundAddress = _refundAddress;
        lastValue = msg.value;
        lastGuid = keccak256(
            abi.encodePacked(address(this), msg.sender, _params.dstEid, _params.receiver, nonce, _params.message)
        );

        uint64 currentNonce = nonce;
        lastNonce = currentNonce;
        nonce += 1;

        return MessagingReceipt(lastGuid, currentNonce, MessagingFee(msg.value, 0));
    }

    // -------------------------------------------------------------------------
    // Test helper: deliver a message to an OApp as if from the endpoint
    // -------------------------------------------------------------------------

    function deliverMessage(
        address _receiver,
        Origin calldata _origin,
        bytes32 _guid,
        bytes calldata _message
    ) external {
        ILayerZeroReceiver(_receiver).lzReceive(_origin, _guid, _message, address(this), "");
    }

    // -------------------------------------------------------------------------
    // IMessagingChannel
    // -------------------------------------------------------------------------

    function skip(address, uint32, bytes32, uint64) external {}
    function nilify(address, uint32, bytes32, uint64, bytes32) external {}
    function burn(address, uint32, bytes32, uint64, bytes32) external {}
    function nextGuid(address, uint32, bytes32) external pure returns (bytes32) { return bytes32(0); }
    function inboundNonce(address, uint32, bytes32) external pure returns (uint64) { return 0; }
    function outboundNonce(address, uint32, bytes32) external pure returns (uint64) { return 0; }
    function inboundPayloadHash(address, uint32, bytes32, uint64) external pure returns (bytes32) { return bytes32(0); }
    function lazyInboundNonce(address, uint32, bytes32) external pure returns (uint64) { return 0; }

    // -------------------------------------------------------------------------
    // IMessageLibManager
    // -------------------------------------------------------------------------

    function registerLibrary(address) external {}
    function isRegisteredLibrary(address) external pure returns (bool) { return false; }
    function getRegisteredLibraries() external pure returns (address[] memory) { return new address[](0); }
    function setDefaultSendLibrary(uint32, address) external {}
    function defaultSendLibrary(uint32) external pure returns (address) { return address(0); }
    function setDefaultReceiveLibrary(uint32, address, uint256) external {}
    function defaultReceiveLibrary(uint32) external pure returns (address) { return address(0); }
    function setDefaultReceiveLibraryTimeout(uint32, address, uint256) external {}
    function defaultReceiveLibraryTimeout(uint32) external pure returns (address, uint256) { return (address(0), 0); }
    function isSupportedEid(uint32) external pure returns (bool) { return true; }
    function isValidReceiveLibrary(address, uint32, address) external pure returns (bool) { return true; }
    function setSendLibrary(address, uint32, address) external {}
    function getSendLibrary(address, uint32) external pure returns (address) { return address(0); }
    function isDefaultSendLibrary(address, uint32) external pure returns (bool) { return true; }
    function setReceiveLibrary(address, uint32, address, uint256) external {}
    function getReceiveLibrary(address, uint32) external pure returns (address, bool) { return (address(0), true); }
    function setReceiveLibraryTimeout(address, uint32, address, uint256) external {}
    function receiveLibraryTimeout(address, uint32) external pure returns (address, uint256) { return (address(0), 0); }
    function setConfig(address, address, SetConfigParam[] calldata) external {}
    function getConfig(address, address, uint32, uint32) external pure returns (bytes memory) { return ""; }

    // -------------------------------------------------------------------------
    // IMessagingComposer
    // -------------------------------------------------------------------------

    function composeQueue(address, address, bytes32, uint16) external pure returns (bytes32) { return bytes32(0); }
    function sendCompose(address, bytes32, uint16, bytes calldata) external {}
    function lzCompose(address, address, bytes32, uint16, bytes calldata, bytes calldata) external payable {}

    // -------------------------------------------------------------------------
    // IMessagingContext
    // -------------------------------------------------------------------------

    function isSendingMessage() external pure returns (bool) { return false; }
    function getSendContext() external pure returns (uint32, address) { return (0, address(0)); }

    // -------------------------------------------------------------------------
    // ILayerZeroEndpointV2 remaining
    // -------------------------------------------------------------------------

    function verify(Origin calldata, address, bytes32) external {}
    function verifiable(Origin calldata, address) external pure returns (bool) { return false; }
    function initializable(Origin calldata, address) external pure returns (bool) { return false; }
    function lzReceive(Origin calldata, address, bytes32, bytes calldata, bytes calldata) external payable {}
    function clear(address, Origin calldata, bytes32, bytes calldata) external {}
    function setLzToken(address) external {}
    function lzToken() external pure returns (address) { return address(0); }
    function nativeToken() external pure returns (address) { return address(0); }
}
