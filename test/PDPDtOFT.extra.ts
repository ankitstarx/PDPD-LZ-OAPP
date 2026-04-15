import { expect } from "chai";
import { ethers } from "hardhat";
import { Interface } from "ethers";

const SRC_EID = 40161;
const DST_EID = 40102;
const EID_C   = 40231;
const EID_D   = 40232;

const DEFAULT_QUOTED_FEE = ethers.parseEther("0.001");
const MAGIC = `0x${"ff".repeat(32)}`;

const sharedErrors = new Interface([
    "error OwnableUnauthorizedAccount(address account)",
    "error EnforcedPause()",
    "error ExpectedPause()",
    "error ZeroAddress()",
    "error ZeroAmount()",
    "error SenderBlacklisted()",
    "error RecipientBlacklisted()",
    "error NoPeers()",
    "error InsufficientFee()",
    "error NotEnoughNative(uint256 msgValue)",
    "error PeerNotRegistered()",
    "error AlreadyBlacklisted()",
    "error NotBlacklisted()",
    "error BadAdminMsg()",
    "error UntrustedSource()",
    "error ReplayedMessage()",
    "error OwnerCannotBeBlacklisted()",
]);

function addressToBytes32(address: string) {
    return ethers.zeroPadValue(address, 32);
}

async function deployFixture() {
    const [owner, alice, bob] = await ethers.getSigners();
    const Endpoint = await ethers.getContractFactory("EndpointV2Mock");
    const Token    = await ethers.getContractFactory("PeggyTheDeadPoolDogCoin");

    const srcEndpoint = await Endpoint.deploy(SRC_EID);
    const dstEndpoint = await Endpoint.deploy(DST_EID);

    const srcToken = await Token.deploy(await srcEndpoint.getAddress(), owner.address);
    const dstToken = await Token.deploy(await dstEndpoint.getAddress(), owner.address);

    await srcToken.setPeer(DST_EID, addressToBytes32(await dstToken.getAddress()));
    await dstToken.setPeer(SRC_EID, addressToBytes32(await srcToken.getAddress()));

    return { owner, alice, bob, srcEndpoint, dstEndpoint, srcToken, dstToken };
}

async function deliverLastMessage(
    sourceToken: any,
    sourceEndpoint: any,
    destinationToken: any,
    destinationEndpoint: any,
    srcEid: number
) {
    const origin = {
        srcEid,
        sender: addressToBytes32(await sourceToken.getAddress()),
        nonce: await sourceEndpoint.lastNonce(),
    };

    return destinationEndpoint.deliverMessage(
        await destinationToken.getAddress(),
        origin,
        await sourceEndpoint.lastGuid(),
        await sourceEndpoint.lastMessage()
    );
}

describe("PeggyTheDeadPoolDogCoin - Extra Tests", function () {

    describe("Event Emissions", () => {
        it("should emit GlobalPause and GlobalUnpause", async () => {
            const { srcToken, owner } = await deployFixture();
            const feeP = await srcToken.getPauseFee();
            await expect(srcToken.pause({ value: feeP }))
                .to.emit(srcToken, "GlobalPause").withArgs(owner.address);
            
            const feeU = await srcToken.getUnpauseFee();
            await expect(srcToken.unpause({ value: feeU }))
                .to.emit(srcToken, "GlobalUnpause").withArgs(owner.address);
        });

        it("should emit Blacklisted and Unblacklisted", async () => {
            const { srcToken, alice } = await deployFixture();
            const feeB = await srcToken.getBlacklistFee(alice.address);
            await expect(srcToken.blacklist(alice.address, { value: feeB }))
                .to.emit(srcToken, "Blacklisted").withArgs(alice.address);
            
            const feeU = await srcToken.getUnblacklistFee(alice.address);
            await expect(srcToken.unblacklist(alice.address, { value: feeU }))
                .to.emit(srcToken, "Unblacklisted").withArgs(alice.address);
        });

        it("should emit RemoteGasUpdated", async () => {
            const { srcToken } = await deployFixture();
            await expect(srcToken.setRemoteGas(200_000))
                .to.emit(srcToken, "RemoteGasUpdated").withArgs(100_000, 200_000);
        });
    });

    describe("Access Control (onlyOwner)", () => {
        it("onlyOwner functions should revert for non-owners", async () => {
            const { srcToken, alice } = await deployFixture();
            
            await expect(srcToken.connect(alice).setPeer(99, addressToBytes32(alice.address))).to.be.revertedWithCustomError(srcToken, "OwnableUnauthorizedAccount");
            await expect(srcToken.connect(alice).setRemoteGas(1)).to.be.revertedWithCustomError(srcToken, "OwnableUnauthorizedAccount");
            await expect(srcToken.connect(alice).mint(alice.address, 1)).to.be.revertedWithCustomError(srcToken, "OwnableUnauthorizedAccount");
            await expect(srcToken.connect(alice).pause()).to.be.revertedWithCustomError(srcToken, "OwnableUnauthorizedAccount");
            await expect(srcToken.connect(alice).unpause()).to.be.revertedWithCustomError(srcToken, "OwnableUnauthorizedAccount");
            await expect(srcToken.connect(alice).blacklist(alice.address)).to.be.revertedWithCustomError(srcToken, "OwnableUnauthorizedAccount");
            await expect(srcToken.connect(alice).unblacklist(alice.address)).to.be.revertedWithCustomError(srcToken, "OwnableUnauthorizedAccount");
            await expect(srcToken.connect(alice).withdrawNative(alice.address, 1)).to.be.revertedWithCustomError(srcToken, "OwnableUnauthorizedAccount");
            await expect(srcToken.connect(alice).forceSync(DST_EID)).to.be.revertedWithCustomError(srcToken, "OwnableUnauthorizedAccount");
        });
    });

    describe("State Sync & Inspection (New Coverage)", () => {
        it("getChainState() returns accurate snapshots", async () => {
            const { srcToken } = await deployFixture();
            const state = await srcToken.getChainState();
            expect(state.isPaused).to.be.false;
            expect(state.gas).to.equal(100_000n);
            expect(state.chainPeers).to.deep.equal([BigInt(DST_EID)]);
        });

        it("forceSync() should resend state to a specific peer", async () => {
            const { srcToken, owner } = await deployFixture();
            const fee = await srcToken.getForceSyncFee(DST_EID);
            await expect(srcToken.forceSync(DST_EID, { value: fee }))
                .to.not.be.reverted;
        });

        it("forceSync() rejects unregistered peers", async () => {
            const { srcToken } = await deployFixture();
            await expect(srcToken.forceSync(999, { value: 1 }))
                .to.be.revertedWithCustomError(srcToken, "PeerNotRegistered");
        });
    });

    describe("Advanced Edge Cases", () => {
        it("pause() when already paused reverts from Pausable", async () => {
            const { srcToken } = await deployFixture();
            const fee = await srcToken.getPauseFee();
            await srcToken.pause({ value: fee });
            await expect(srcToken.pause({ value: fee }))
                .to.be.revertedWithCustomError(srcToken, "EnforcedPause");
        });

        it("unpause() when not paused reverts from Pausable", async () => {
            const { srcToken } = await deployFixture();
            const fee = await srcToken.getUnpauseFee();
            await expect(srcToken.unpause({ value: fee }))
                .to.be.revertedWithCustomError(srcToken, "ExpectedPause");
        });

        it("reverts if fee is insufficient for broadcast", async () => {
            const { srcToken } = await deployFixture();
            const fee = await srcToken.getPauseFee();
            await expect(srcToken.pause({ value: fee - 1n }))
                .to.be.revertedWithCustomError(srcToken, "InsufficientFee");
        });

        it("prevents blacklisting the owner", async () => {
            const { srcToken, owner } = await deployFixture();
            await expect(srcToken.blacklist(owner.address, { value: 1 }))
                .to.be.revertedWithCustomError(srcToken, "OwnerCannotBeBlacklisted");
        });
    });

    describe("Replay Protection & Security", () => {
        it("rejects replayed admin messages", async function () {
            const { srcEndpoint, dstEndpoint, srcToken, dstToken } = await deployFixture();
            const fee = await srcToken.getPauseFee();
            await srcToken.pause({ value: fee });

            // First delivery
            await deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID);
            expect(await dstToken.paused()).to.be.true;

            // Second delivery (replay)
            await expect(deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID))
                .to.be.revertedWithCustomError(dstToken, "ReplayedMessage");
        });

        it("rejects admin messages from untrusted sources", async function () {
            const { bob, dstToken, dstEndpoint, srcToken } = await deployFixture();
            const ADMIN_HEADER = ethers.keccak256(ethers.toUtf8Bytes("PeggyTheDeadPoolDogCoin.AdminMessage.v1"));
            const payload = ethers.concat([ADMIN_HEADER, "0x01"]); // CMD_PAUSE

            // Build an origin from the REAL endpoint but with a MALICIOUS sender (bob)
            const origin = {
                srcEid: SRC_EID,
                sender: addressToBytes32(bob.address),
                nonce: 1
            };

            await expect(dstEndpoint.deliverMessage(
                await dstToken.getAddress(),
                origin,
                ethers.ZeroHash,
                payload
            )).to.be.revertedWithCustomError(dstToken, "OnlyPeer");
        });
    });

    describe("Peer Removal (Swap-and-Pop)", () => {
        it("correctly handles removal and fee recalculation", async () => {
            const { srcToken, owner } = await deployFixture();
            // Start with 1 peer (DST_EID)
            expect(await srcToken.getPauseFee()).to.equal(DEFAULT_QUOTED_FEE);

            // Add second peer
            await srcToken.setPeer(EID_C, addressToBytes32(owner.address));
            expect(await srcToken.getPauseFee()).to.equal(DEFAULT_QUOTED_FEE * 2n);

            // Add third peer
            await srcToken.setPeer(EID_D, addressToBytes32(owner.address));
            expect(await srcToken.getPauseFee()).to.equal(DEFAULT_QUOTED_FEE * 3n);

            // Remove middle peer (EID_C)
            await srcToken.setPeer(EID_C, ethers.ZeroHash);
            expect(await srcToken.getPauseFee()).to.equal(DEFAULT_QUOTED_FEE * 2n);

            // Check if remaining peers respond correctly (fee check proves membership)
            const state = await srcToken.getChainState();
            expect(state.chainPeers).to.have.lengthOf(2);
            expect(state.chainPeers[0]).to.equal(BigInt(DST_EID));
            expect(state.chainPeers[1]).to.equal(BigInt(EID_D));
        });
    });
});
