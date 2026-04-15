import { expect } from "chai";
import { ethers } from "hardhat";
import { Interface } from "ethers";

const SRC_EID = 40161;
const DST_EID = 40102;
const DEFAULT_QUOTED_FEE = ethers.parseEther("0.001");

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
]);

function addressToBytes32(address: string) {
    return ethers.zeroPadValue(address, 32);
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

    await destinationEndpoint.deliverMessage(
        await destinationToken.getAddress(),
        origin,
        await sourceEndpoint.lastGuid(),
        await sourceEndpoint.lastMessage()
    );
}

async function deployFixture() {
    const [owner, alice, bob] = await ethers.getSigners();
    const Endpoint = await ethers.getContractFactory("EndpointV2Mock");
    const Token    = await ethers.getContractFactory("PeggyTheDeadPoolDogCoin");

    const srcEndpoint = await Endpoint.deploy(SRC_EID);
    const dstEndpoint = await Endpoint.deploy(DST_EID);

    const srcToken = await Token.deploy(await srcEndpoint.getAddress(), owner.address);
    const dstToken = await Token.deploy(await dstEndpoint.getAddress(), owner.address);

    // Default wiring
    await srcToken.setPeer(DST_EID, addressToBytes32(await dstToken.getAddress()));
    await dstToken.setPeer(SRC_EID, addressToBytes32(await srcToken.getAddress()));

    return { owner, alice, bob, srcEndpoint, dstEndpoint, srcToken, dstToken };
}

describe("PeggyTheDeadPoolDogCoin - Foundational Tests", function () {

    describe("Deployment & Metadata", () => {
        it("should have correct initial state", async () => {
            const { srcToken, owner, srcEndpoint } = await deployFixture();
            expect(await srcToken.name()).to.equal("Peggy The DeadPool Dog Coin");
            expect(await srcToken.symbol()).to.equal("PDPDt5");
            expect(await srcToken.owner()).to.equal(owner.address);
            expect(await srcToken.endpoint()).to.equal(await srcEndpoint.getAddress());
            expect(await srcToken.remoteGas()).to.equal(100_000n);
        });

        it("should reject zero addresses in constructor", async () => {
            const [owner] = await ethers.getSigners();
            const Token = await ethers.getContractFactory("PeggyTheDeadPoolDogCoin");
            await expect(Token.deploy(ethers.ZeroAddress, owner.address)).to.be.reverted;
            await expect(Token.deploy(owner.address, ethers.ZeroAddress)).to.be.reverted;
        });
    });

    describe("Core Token Logic (Mint/Burn/Transfer)", () => {
        it("mint() should increase balance and totalMinted", async () => {
            const { srcToken, alice } = await deployFixture();
            const amount = ethers.parseEther("1000");
            await srcToken.mint(alice.address, amount);
            expect(await srcToken.balanceOf(alice.address)).to.equal(amount);
            expect(await srcToken.totalMinted()).to.equal(amount);
        });

        it("burn() should decrease balance and increase totalBurned", async () => {
            const { srcToken, alice } = await deployFixture();
            const mintAmount = ethers.parseEther("1000");
            const burnAmount = ethers.parseEther("400");
            await srcToken.mint(alice.address, mintAmount);
            await srcToken.connect(alice).burn(burnAmount);
            expect(await srcToken.balanceOf(alice.address)).to.equal(mintAmount - burnAmount);
            expect(await srcToken.totalBurned()).to.equal(burnAmount);
        });

        it("standard transfer should work", async () => {
            const { srcToken, alice, bob } = await deployFixture();
            await srcToken.mint(alice.address, 100);
            await srcToken.connect(alice).transfer(bob.address, 40);
            expect(await srcToken.balanceOf(alice.address)).to.equal(60n);
            expect(await srcToken.balanceOf(bob.address)).to.equal(40n);
        });
    });

    describe("Basic Governance (Pause/Blacklist)", () => {
        it("pause() should block transfers", async () => {
            const { srcToken, alice, bob } = await deployFixture();
            await srcToken.mint(alice.address, 100);
            const fee = await srcToken.getPauseFee();
            await srcToken.pause({ value: fee });
            expect(await srcToken.paused()).to.be.true;

            await expect(srcToken.connect(alice).transfer(bob.address, 10))
                .to.be.revertedWithCustomError(srcToken, "EnforcedPause");
        });

        it("unpause() should restore transfers", async () => {
            const { srcToken, alice, bob } = await deployFixture();
            await srcToken.mint(alice.address, 100);
            const pFee = await srcToken.getPauseFee();
            await srcToken.pause({ value: pFee });
            
            const uFee = await srcToken.getUnpauseFee();
            await srcToken.unpause({ value: uFee });
            expect(await srcToken.paused()).to.be.false;

            await srcToken.connect(alice).transfer(bob.address, 10);
            expect(await srcToken.balanceOf(bob.address)).to.equal(10n);
        });

        it("blacklist() should block actor", async () => {
            const { srcToken, alice, bob } = await deployFixture();
            await srcToken.mint(alice.address, 100);
            const fee = await srcToken.getBlacklistFee(alice.address);
            await srcToken.blacklist(alice.address, { value: fee });
            expect(await srcToken.blacklisted(alice.address)).to.be.true;

            await expect(srcToken.connect(alice).transfer(bob.address, 10))
                .to.be.revertedWithCustomError(srcToken, "SenderBlacklisted");
        });
    });

    describe("Bridging (OFT)", () => {
        it("bridges tokens end-to-end", async () => {
            const { srcToken, dstToken, alice, bob, srcEndpoint, dstEndpoint } = await deployFixture();
            const amount = ethers.parseEther("10");
            await srcToken.mint(alice.address, amount);

            const sendParam = {
                dstEid: DST_EID,
                to: addressToBytes32(bob.address),
                amountLD: amount,
                minAmountLD: amount,
                extraOptions: "0x",
                composeMsg: "0x",
                oftCmd: "0x",
            };

            const fee = await srcToken.quoteSend(sendParam, false);
            const feeArg = { nativeFee: fee.nativeFee, lzTokenFee: fee.lzTokenFee };
            await srcToken.connect(alice).send(sendParam, feeArg, alice.address, { value: fee.nativeFee });
            
            expect(await srcToken.balanceOf(alice.address)).to.equal(0n);
            await deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID);
            expect(await dstToken.balanceOf(bob.address)).to.equal(amount);
        });
    });
});
