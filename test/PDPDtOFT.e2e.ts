/**
 * PeggyTheDeadPoolDogCoin — Comprehensive End-to-End Tests
 *
 * Covers every branch, error path, cross-chain admin message, bridge guard,
 * ownership flow, and fee/refund behaviour that the foundational + extra
 * suites leave untested.
 */
import { expect } from "chai";
import { ethers } from "hardhat";

// ─── EIDs ────────────────────────────────────────────────────────────────────
const SRC_EID = 40161;
const DST_EID = 40102;
const EID_C   = 40231;
const EID_D   = 40232;
const EID_E   = 40233;
const EID_F   = 40234; // 6th peer — should overflow MAX_PEERS=5

// Admin message header matches the constant in the contract
const ADMIN_HEADER = ethers.keccak256(
    ethers.toUtf8Bytes("PeggyTheDeadPoolDogCoin.AdminMessage.v1")
);

// ─── Helpers ─────────────────────────────────────────────────────────────────
function addressToBytes32(addr: string) {
    return ethers.zeroPadValue(addr, 32);
}

/** Deploy two fully-wired token instances (SRC ↔ DST). */
async function deployFixture() {
    const [owner, alice, bob, carol] = await ethers.getSigners();
    const Endpoint = await ethers.getContractFactory("EndpointV2Mock");
    const Token    = await ethers.getContractFactory("PeggyTheDeadPoolDogCoin");

    const srcEndpoint = await Endpoint.deploy(SRC_EID);
    const dstEndpoint = await Endpoint.deploy(DST_EID);

    const srcToken = await Token.deploy(await srcEndpoint.getAddress(), owner.address);
    const dstToken = await Token.deploy(await dstEndpoint.getAddress(), owner.address);

    await srcToken.setPeer(DST_EID, addressToBytes32(await dstToken.getAddress()));
    await dstToken.setPeer(SRC_EID, addressToBytes32(await srcToken.getAddress()));

    return { owner, alice, bob, carol, srcEndpoint, dstEndpoint, srcToken, dstToken };
}

/** Deploy a single token with NO peers (for no-peer branch tests). */
async function deployNoPeers() {
    const [owner, alice] = await ethers.getSigners();
    const Endpoint = await ethers.getContractFactory("EndpointV2Mock");
    const Token    = await ethers.getContractFactory("PeggyTheDeadPoolDogCoin");

    const ep    = await Endpoint.deploy(SRC_EID);
    const token = await Token.deploy(await ep.getAddress(), owner.address);

    return { owner, alice, ep, token };
}

/**
 * Replay the last LZ message captured by `srcEndpoint` into `dstEndpoint`.
 * This simulates LayerZero delivering the packet cross-chain.
 */
async function deliverLastMessage(
    sourceToken:       any,
    sourceEndpoint:    any,
    destinationToken:  any,
    destinationEndpoint: any,
    srcEid: number
) {
    const origin = {
        srcEid,
        sender: addressToBytes32(await sourceToken.getAddress()),
        nonce:  await sourceEndpoint.lastNonce(),
    };
    return destinationEndpoint.deliverMessage(
        await destinationToken.getAddress(),
        origin,
        await sourceEndpoint.lastGuid(),
        await sourceEndpoint.lastMessage()
    );
}

/**
 * Manually deliver a raw payload that appears to come from srcToken → dstToken.
 * Used to test BadAdminMsg and replay protection with custom payloads.
 */
async function deliverRaw(
    srcToken:  any,
    dstToken:  any,
    dstEndpoint: any,
    payload:   string,
    guid?:     string
) {
    const origin = {
        srcEid: SRC_EID,
        sender: addressToBytes32(await srcToken.getAddress()),
        nonce:  1n,
    };
    return dstEndpoint.deliverMessage(
        await dstToken.getAddress(),
        origin,
        guid ?? ethers.keccak256(ethers.randomBytes(32)),
        payload
    );
}

// ─────────────────────────────────────────────────────────────────────────────
describe("PeggyTheDeadPoolDogCoin — Comprehensive E2E", function () {

    // =========================================================================
    // 1. MINT VALIDATION
    // =========================================================================
    describe("Mint validation", () => {
        it("reverts when minting to zero address", async () => {
            const { srcToken } = await deployFixture();
            await expect(srcToken.mint(ethers.ZeroAddress, 1))
                .to.be.revertedWithCustomError(srcToken, "ZeroAddress");
        });

        it("reverts when minting zero amount", async () => {
            const { srcToken, alice } = await deployFixture();
            await expect(srcToken.mint(alice.address, 0))
                .to.be.revertedWithCustomError(srcToken, "ZeroAmount");
        });

        it("reverts when minting while contract is paused", async () => {
            const { srcToken, alice } = await deployFixture();
            const fee = await srcToken.getPauseFee();
            await srcToken.pause({ value: fee });
            await expect(srcToken.mint(alice.address, 1))
                .to.be.revertedWithCustomError(srcToken, "EnforcedPause");
        });

        it("reverts mint to blacklisted recipient", async () => {
            const { srcToken, alice } = await deployFixture();
            const fee = await srcToken.getBlacklistFee(alice.address);
            await srcToken.blacklist(alice.address, { value: fee });
            await expect(srcToken.mint(alice.address, 100))
                .to.be.revertedWithCustomError(srcToken, "RecipientBlacklisted");
        });
    });

    // =========================================================================
    // 2. BURN VALIDATION
    // =========================================================================
    describe("Burn validation", () => {
        it("reverts on zero burn amount", async () => {
            const { srcToken } = await deployFixture();
            await expect(srcToken.burn(0))
                .to.be.revertedWithCustomError(srcToken, "ZeroAmount");
        });

        it("reverts when burning while paused", async () => {
            const { srcToken, alice } = await deployFixture();
            await srcToken.mint(alice.address, 100);
            const fee = await srcToken.getPauseFee();
            await srcToken.pause({ value: fee });
            await expect(srcToken.connect(alice).burn(10))
                .to.be.revertedWithCustomError(srcToken, "EnforcedPause");
        });

        it("reverts when burning more than balance", async () => {
            const { srcToken, alice } = await deployFixture();
            await srcToken.mint(alice.address, 50);
            await expect(srcToken.connect(alice).burn(100))
                .to.be.reverted; // ERC20InsufficientBalance
        });

        it("burn emits Burned event", async () => {
            const { srcToken, alice } = await deployFixture();
            const amount = ethers.parseEther("100");
            await srcToken.mint(alice.address, amount);
            await expect(srcToken.connect(alice).burn(amount))
                .to.emit(srcToken, "Burned").withArgs(alice.address, amount);
        });
    });

    // =========================================================================
    // 3. TRANSFER EDGE CASES
    // =========================================================================
    describe("Transfer edge cases", () => {
        it("reverts transfer to blacklisted recipient", async () => {
            const { srcToken, alice, bob } = await deployFixture();
            await srcToken.mint(alice.address, 100);
            const fee = await srcToken.getBlacklistFee(bob.address);
            await srcToken.blacklist(bob.address, { value: fee });
            await expect(srcToken.connect(alice).transfer(bob.address, 10))
                .to.be.revertedWithCustomError(srcToken, "RecipientBlacklisted");
        });

        it("reverts transfer while paused", async () => {
            const { srcToken, alice, bob } = await deployFixture();
            await srcToken.mint(alice.address, 100);
            const fee = await srcToken.getPauseFee();
            await srcToken.pause({ value: fee });
            await expect(srcToken.connect(alice).transfer(bob.address, 10))
                .to.be.revertedWithCustomError(srcToken, "EnforcedPause");
        });
    });

    // =========================================================================
    // 4. BLACKLIST VALIDATION
    // =========================================================================
    describe("Blacklist validation", () => {
        it("reverts blacklisting zero address", async () => {
            const { srcToken } = await deployFixture();
            await expect(srcToken.blacklist(ethers.ZeroAddress, { value: 1 }))
                .to.be.revertedWithCustomError(srcToken, "ZeroAddress");
        });

        it("reverts double-blacklisting", async () => {
            const { srcToken, alice } = await deployFixture();
            const fee = await srcToken.getBlacklistFee(alice.address);
            await srcToken.blacklist(alice.address, { value: fee });
            await expect(srcToken.blacklist(alice.address, { value: fee }))
                .to.be.revertedWithCustomError(srcToken, "AlreadyBlacklisted");
        });

        it("reverts blacklist with no peers", async () => {
            const { token, alice } = await deployNoPeers();
            await expect(token.blacklist(alice.address, { value: 1 }))
                .to.be.revertedWithCustomError(token, "NoPeers");
        });

        it("reverts unblacklist of zero address", async () => {
            const { srcToken } = await deployFixture();
            await expect(srcToken.unblacklist(ethers.ZeroAddress, { value: 1 }))
                .to.be.revertedWithCustomError(srcToken, "ZeroAddress");
        });

        it("reverts unblacklist of non-blacklisted address", async () => {
            const { srcToken, alice } = await deployFixture();
            const fee = await srcToken.getUnblacklistFee(alice.address);
            await expect(srcToken.unblacklist(alice.address, { value: fee }))
                .to.be.revertedWithCustomError(srcToken, "NotBlacklisted");
        });

        it("reverts unblacklist with no peers", async () => {
            // Setup: a token that has no peers currently.
            // We need a token that had alice blacklisted locally but no peers now.
            // This tests the NoPeers path in unblacklist().
            const [owner, alice] = await ethers.getSigners();
            const Endpoint = await ethers.getContractFactory("EndpointV2Mock");
            const Token    = await ethers.getContractFactory("PeggyTheDeadPoolDogCoin");
            const ep1      = await Endpoint.deploy(SRC_EID);
            const ep2      = await Endpoint.deploy(DST_EID);
            const t1       = await Token.deploy(await ep1.getAddress(), owner.address);
            const t2       = await Token.deploy(await ep2.getAddress(), owner.address);

            // Wire them so blacklist works
            await t1.setPeer(DST_EID, addressToBytes32(await t2.getAddress()));
            await t2.setPeer(SRC_EID, addressToBytes32(await t1.getAddress()));

            // Blacklist alice (requires peers)
            const fee = await t1.getBlacklistFee(alice.address);
            await t1.blacklist(alice.address, { value: fee });
            expect(await t1.blacklisted(alice.address)).to.be.true;

            // Remove peer so unblacklist hits NoPeers
            await t1.setPeer(DST_EID, ethers.ZeroHash);

            // getUnblacklistFee() returns 0 (no peers), so we must pass a non-zero
            // value manually to get past the ZeroAmount guard and reach NoPeers.
            await expect(t1.unblacklist(alice.address, { value: 1 }))
                .to.be.revertedWithCustomError(t1, "NoPeers");
        });
    });

    // =========================================================================
    // 5. setRemoteGas
    // =========================================================================
    describe("setRemoteGas", () => {
        it("reverts on zero gas", async () => {
            const { srcToken } = await deployFixture();
            await expect(srcToken.setRemoteGas(0))
                .to.be.revertedWithCustomError(srcToken, "ZeroAmount");
        });

        it("updates remoteGas correctly", async () => {
            const { srcToken } = await deployFixture();
            await srcToken.setRemoteGas(200_000);
            expect(await srcToken.remoteGas()).to.equal(200_000n);
        });
    });

    // =========================================================================
    // 6. withdrawNative
    // =========================================================================
    describe("withdrawNative", () => {
        it("owner can withdraw ETH held by contract", async () => {
            const { srcToken, owner, alice } = await deployFixture();
            // Fund contract via receive()
            await owner.sendTransaction({ to: await srcToken.getAddress(), value: ethers.parseEther("1") });
            expect(await ethers.provider.getBalance(await srcToken.getAddress())).to.equal(ethers.parseEther("1"));

            const before = await ethers.provider.getBalance(alice.address);
            await srcToken.withdrawNative(alice.address, ethers.parseEther("1"));
            const after = await ethers.provider.getBalance(alice.address);
            expect(after - before).to.equal(ethers.parseEther("1"));
        });

        it("reverts on zero address recipient", async () => {
            const { srcToken, owner } = await deployFixture();
            await owner.sendTransaction({ to: await srcToken.getAddress(), value: 1 });
            await expect(srcToken.withdrawNative(ethers.ZeroAddress, 1))
                .to.be.revertedWithCustomError(srcToken, "ZeroAddress");
        });

        it("reverts on zero amount", async () => {
            const { srcToken, alice } = await deployFixture();
            await expect(srcToken.withdrawNative(alice.address, 0))
                .to.be.revertedWithCustomError(srcToken, "ZeroAmount");
        });

        it("non-owner cannot withdraw", async () => {
            const { srcToken, alice } = await deployFixture();
            await expect(srcToken.connect(alice).withdrawNative(alice.address, 1))
                .to.be.revertedWithCustomError(srcToken, "OwnableUnauthorizedAccount");
        });
    });

    // =========================================================================
    // 7. receive() — ETH acceptance
    // =========================================================================
    describe("receive()", () => {
        it("contract accepts plain ETH transfers", async () => {
            const { srcToken, owner } = await deployFixture();
            const addr = await srcToken.getAddress();
            await owner.sendTransaction({ to: addr, value: ethers.parseEther("0.5") });
            expect(await ethers.provider.getBalance(addr)).to.be.gte(ethers.parseEther("0.5"));
        });
    });

    // =========================================================================
    // 8. Peer management — TooManyPeers, getPeers, ordering
    // =========================================================================
    describe("Peer management", () => {
        it("rejects a 6th peer (MAX_PEERS = 5)", async () => {
            const { srcToken, owner } = await deployFixture();
            // already has 1 peer (DST_EID)
            await srcToken.setPeer(EID_C, addressToBytes32(owner.address));
            await srcToken.setPeer(EID_D, addressToBytes32(owner.address));
            await srcToken.setPeer(EID_E, addressToBytes32(owner.address));
            // 5th peer already set (DST_EID + C + D + E = 4); add one more → 5
            await srcToken.setPeer(EID_F, addressToBytes32(owner.address));
            // 6th
            await expect(srcToken.setPeer(40235, addressToBytes32(owner.address)))
                .to.be.revertedWithCustomError(srcToken, "TooManyPeers");
        });

        it("getPeers() reflects additions and removals", async () => {
            const { srcToken, owner } = await deployFixture();
            expect(await srcToken.getPeers()).to.deep.equal([BigInt(DST_EID)]);

            await srcToken.setPeer(EID_C, addressToBytes32(owner.address));
            const after = await srcToken.getPeers();
            expect(after).to.have.lengthOf(2);
            expect(after).to.include.members([BigInt(DST_EID), BigInt(EID_C)]);

            await srcToken.setPeer(DST_EID, ethers.ZeroHash);
            const final = await srcToken.getPeers();
            expect(final).to.have.lengthOf(1);
            expect(final[0]).to.equal(BigInt(EID_C));
        });

        it("removing the only peer leaves empty list", async () => {
            const { srcToken } = await deployFixture();
            await srcToken.setPeer(DST_EID, ethers.ZeroHash);
            expect(await srcToken.getPeers()).to.deep.equal([]);
        });

        it("removing a non-registered EID is a no-op", async () => {
            const { srcToken } = await deployFixture();
            await srcToken.setPeer(9999, ethers.ZeroHash); // no-op, should not revert
            expect(await srcToken.getPeers()).to.have.lengthOf(1);
        });
    });

    // =========================================================================
    // 9. Pause / Unpause — no-peer branch
    // =========================================================================
    describe("Pause / Unpause with no peers", () => {
        it("pause() without peers requires no fee", async () => {
            const { token } = await deployNoPeers();
            // No peers → no value needed
            await token.pause();
            expect(await token.paused()).to.be.true;
        });

        it("pause() without peers refunds excess ETH", async () => {
            const { token, owner } = await deployNoPeers();
            const before = await ethers.provider.getBalance(owner.address);
            const tx = await token.pause({ value: ethers.parseEther("1") });
            const receipt = await tx.wait();
            const gasSpent = receipt!.gasUsed * receipt!.gasPrice;
            const after = await ethers.provider.getBalance(owner.address);
            // after + gasSpent ≈ before (refund returned the 1 ETH)
            expect(after + gasSpent).to.be.closeTo(before, ethers.parseEther("0.0001"));
        });

        it("unpause() without peers requires no fee", async () => {
            const { token } = await deployNoPeers();
            await token.pause();
            await token.unpause(); // should not revert with no fee
            expect(await token.paused()).to.be.false;
        });
    });

    // =========================================================================
    // 10. _payNative exact-match enforcement
    // =========================================================================
    // NOTE: OAppSender._payNative requires msg.value == _nativeFee exactly.
    // The comment in OAppSender.sol warns that multi-LzSend OApps must override
    // _payNative (cf. OmniCounterAbstract). PeggyTheDeadPoolDogCoin does NOT
    // override it, so pause() only works with exactly one peer in the current
    // implementation. Sending any value other than exact fee reverts.
    describe("_payNative exact-match enforcement", () => {
        it("pause() reverts when value exceeds the exact fee", async () => {
            const { srcToken } = await deployFixture();
            const fee = await srcToken.getPauseFee();
            await expect(srcToken.pause({ value: fee + 1n }))
                .to.be.revertedWithCustomError(srcToken, "NotEnoughNative");
        });

        it("pause() reverts when value is below the exact fee", async () => {
            const { srcToken } = await deployFixture();
            const fee = await srcToken.getPauseFee();
            await expect(srcToken.pause({ value: fee - 1n }))
                .to.be.revertedWithCustomError(srcToken, "InsufficientFee");
        });

        it("pause() succeeds with exact fee", async () => {
            const { srcToken } = await deployFixture();
            const fee = await srcToken.getPauseFee();
            await expect(srcToken.pause({ value: fee })).to.not.be.reverted;
        });
    });

    // =========================================================================
    // 11. Fee getters return 0 when there are no peers
    // =========================================================================
    describe("Fee getters with no peers", () => {
        it("getPauseFee() returns 0 with no peers", async () => {
            const { token } = await deployNoPeers();
            expect(await token.getPauseFee()).to.equal(0n);
        });

        it("getUnpauseFee() returns 0 with no peers", async () => {
            const { token } = await deployNoPeers();
            expect(await token.getUnpauseFee()).to.equal(0n);
        });
    });

    // =========================================================================
    // 12. getChainState reflects live state
    // =========================================================================
    describe("getChainState live accuracy", () => {
        it("isPaused updates after pause/unpause", async () => {
            const { srcToken } = await deployFixture();
            expect((await srcToken.getChainState()).isPaused).to.be.false;

            const pFee = await srcToken.getPauseFee();
            await srcToken.pause({ value: pFee });
            expect((await srcToken.getChainState()).isPaused).to.be.true;

            const uFee = await srcToken.getUnpauseFee();
            await srcToken.unpause({ value: uFee });
            expect((await srcToken.getChainState()).isPaused).to.be.false;
        });

        it("gas updates after setRemoteGas", async () => {
            const { srcToken } = await deployFixture();
            await srcToken.setRemoteGas(250_000);
            expect((await srcToken.getChainState()).gas).to.equal(250_000n);
        });
    });

    // =========================================================================
    // 13. Cross-chain admin messages — CMD_PAUSE
    // =========================================================================
    describe("Cross-chain: CMD_PAUSE delivery", () => {
        it("pause() sends admin msg; delivery pauses the destination chain", async () => {
            const { srcToken, srcEndpoint, dstToken, dstEndpoint } = await deployFixture();

            const fee = await srcToken.getPauseFee();
            await srcToken.pause({ value: fee });
            expect(await srcToken.paused()).to.be.true;

            // Deliver the admin message to dstToken
            await expect(deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID))
                .to.emit(dstToken, "GlobalPause").withArgs(ethers.ZeroAddress)
                .and.to.emit(dstToken, "AdminMessageReceived");

            expect(await dstToken.paused()).to.be.true;
        });

        it("CMD_PAUSE on already-paused dst is idempotent (no event, no revert)", async () => {
            const { srcToken, srcEndpoint, dstToken, dstEndpoint } = await deployFixture();

            // First delivery — pauses dst
            const fee = await srcToken.getPauseFee();
            await srcToken.pause({ value: fee });
            await deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID);
            expect(await dstToken.paused()).to.be.true;

            // Manually deliver a second CMD_PAUSE with a fresh guid
            const payload = ethers.concat([ADMIN_HEADER, "0x01"]);
            // Use a fresh unique guid so replay check passes
            await expect(deliverRaw(srcToken, dstToken, dstEndpoint, payload))
                .to.not.be.reverted;
            expect(await dstToken.paused()).to.be.true; // still paused
        });
    });

    // =========================================================================
    // 14. Cross-chain admin messages — CMD_UNPAUSE
    // =========================================================================
    describe("Cross-chain: CMD_UNPAUSE delivery", () => {
        it("unpause() sends admin msg; delivery unpauses the destination chain", async () => {
            const { srcToken, srcEndpoint, dstToken, dstEndpoint } = await deployFixture();

            // Step 1: pause both chains
            const pFee = await srcToken.getPauseFee();
            await srcToken.pause({ value: pFee });
            await deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID);
            expect(await dstToken.paused()).to.be.true;

            // Step 2: unpause src, deliver admin message to dst
            const uFee = await srcToken.getUnpauseFee();
            await srcToken.unpause({ value: uFee });

            await expect(deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID))
                .to.emit(dstToken, "GlobalUnpause").withArgs(ethers.ZeroAddress)
                .and.to.emit(dstToken, "AdminMessageReceived");

            expect(await dstToken.paused()).to.be.false;
        });

        it("CMD_UNPAUSE on already-unpaused dst is idempotent", async () => {
            const { srcToken, srcEndpoint, dstToken, dstEndpoint } = await deployFixture();
            // Pause then unpause src, then deliver CMD_UNPAUSE to dst (which was never paused)
            const pFee = await srcToken.getPauseFee();
            await srcToken.pause({ value: pFee });
            const uFee = await srcToken.getUnpauseFee();
            await srcToken.unpause({ value: uFee });

            // dst was never explicitly paused, deliver CMD_UNPAUSE → should be fine
            await expect(deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID))
                .to.not.be.reverted;
            expect(await dstToken.paused()).to.be.false;
        });
    });

    // =========================================================================
    // 15. Cross-chain admin messages — CMD_BL_ADD
    // =========================================================================
    describe("Cross-chain: CMD_BL_ADD delivery", () => {
        it("blacklist() sends admin msg; delivery blacklists the address on dst", async () => {
            const { srcToken, srcEndpoint, dstToken, dstEndpoint, alice } = await deployFixture();

            const fee = await srcToken.getBlacklistFee(alice.address);
            await srcToken.blacklist(alice.address, { value: fee });
            expect(await srcToken.blacklisted(alice.address)).to.be.true;

            await expect(deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID))
                .to.emit(dstToken, "Blacklisted").withArgs(alice.address)
                .and.to.emit(dstToken, "AdminMessageReceived");

            expect(await dstToken.blacklisted(alice.address)).to.be.true;
        });

        it("CMD_BL_ADD for already-blacklisted address on dst is idempotent", async () => {
            const { srcToken, srcEndpoint, dstToken, dstEndpoint, alice } = await deployFixture();

            // Blacklist alice and deliver
            const fee = await srcToken.getBlacklistFee(alice.address);
            await srcToken.blacklist(alice.address, { value: fee });
            await deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID);
            expect(await dstToken.blacklisted(alice.address)).to.be.true;

            // Deliver a second CMD_BL_ADD with fresh guid — should not revert
            const blAddPayload = ethers.concat([
                ADMIN_HEADER,
                new Uint8Array([0x03]),
                ethers.getBytes(alice.address),
            ]);
            await expect(deliverRaw(srcToken, dstToken, dstEndpoint, ethers.hexlify(blAddPayload)))
                .to.not.be.reverted;
            expect(await dstToken.blacklisted(alice.address)).to.be.true;
        });
    });

    // =========================================================================
    // 16. Cross-chain admin messages — CMD_BL_REMOVE
    // =========================================================================
    describe("Cross-chain: CMD_BL_REMOVE delivery", () => {
        it("unblacklist() sends admin msg; delivery removes blacklist on dst", async () => {
            const { srcToken, srcEndpoint, dstToken, dstEndpoint, alice } = await deployFixture();

            // Step 1: blacklist and deliver
            const bFee = await srcToken.getBlacklistFee(alice.address);
            await srcToken.blacklist(alice.address, { value: bFee });
            await deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID);
            expect(await dstToken.blacklisted(alice.address)).to.be.true;

            // Step 2: unblacklist and deliver
            const uFee = await srcToken.getUnblacklistFee(alice.address);
            await srcToken.unblacklist(alice.address, { value: uFee });

            await expect(deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID))
                .to.emit(dstToken, "Unblacklisted").withArgs(alice.address)
                .and.to.emit(dstToken, "AdminMessageReceived");

            expect(await dstToken.blacklisted(alice.address)).to.be.false;
        });
    });

    // =========================================================================
    // 17. forceSync edge cases
    // =========================================================================
    describe("forceSync edge cases", () => {
        it("reverts with zero value", async () => {
            const { srcToken } = await deployFixture();
            await expect(srcToken.forceSync(DST_EID, { value: 0 }))
                .to.be.revertedWithCustomError(srcToken, "ZeroAmount");
        });

        it("forceSync with exact fee delivers the current pause state to dst", async () => {
            const { srcToken, srcEndpoint, dstToken, dstEndpoint } = await deployFixture();

            // Pause srcToken; dst is NOT yet paused
            const pFee = await srcToken.getPauseFee();
            await srcToken.pause({ value: pFee });
            // Do NOT deliver the pause message — dst is still unpaused

            // Now forceSync should re-send CMD_PAUSE
            const syncFee = await srcToken.getForceSyncFee(DST_EID);
            await srcToken.forceSync(DST_EID, { value: syncFee });
            await deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID);

            expect(await dstToken.paused()).to.be.true;
        });
    });

    // =========================================================================
    // 18. BadAdminMsg paths
    // =========================================================================
    describe("BadAdminMsg paths", () => {
        it("rejects admin message with unknown command byte", async () => {
            const { srcToken, dstToken, dstEndpoint } = await deployFixture();
            // Build: ADMIN_HEADER + cmd=0x99
            const payload = ethers.concat([
                ADMIN_HEADER,
                new Uint8Array([0x99]),
            ]);
            await expect(deliverRaw(srcToken, dstToken, dstEndpoint, ethers.hexlify(payload)))
                .to.be.revertedWithCustomError(dstToken, "BadAdminMsg");
        });

        it("rejects CMD_BL_ADD with payload too short to contain an address", async () => {
            const { srcToken, dstToken, dstEndpoint } = await deployFixture();
            // BL_ADD needs at least 53 bytes total: 32 header + 1 cmd + 20 address
            // We send only 33 bytes (header + cmd, no address)
            const payload = ethers.concat([
                ADMIN_HEADER,
                new Uint8Array([0x03]), // CMD_BL_ADD but no address bytes
            ]);
            await expect(deliverRaw(srcToken, dstToken, dstEndpoint, ethers.hexlify(payload)))
                .to.be.revertedWithCustomError(dstToken, "BadAdminMsg");
        });

        it("rejects CMD_BL_REMOVE with payload too short", async () => {
            const { srcToken, dstToken, dstEndpoint } = await deployFixture();
            const payload = ethers.concat([
                ADMIN_HEADER,
                new Uint8Array([0x04]), // CMD_BL_REMOVE, no address
            ]);
            await expect(deliverRaw(srcToken, dstToken, dstEndpoint, ethers.hexlify(payload)))
                .to.be.revertedWithCustomError(dstToken, "BadAdminMsg");
        });
    });

    // =========================================================================
    // 19. Bridging guard — pause and blacklist on OFT send/receive
    // =========================================================================
    describe("Bridge guards", () => {
        async function buildSendParam(dstEid: number, to: string, amount: bigint) {
            return {
                dstEid,
                to: addressToBytes32(to),
                amountLD: amount,
                minAmountLD: amount,
                extraOptions: "0x",
                composeMsg: "0x",
                oftCmd: "0x",
            };
        }

        it("_debit reverts if contract is paused (bridge out while paused)", async () => {
            const { srcToken, alice, bob } = await deployFixture();
            const amount = ethers.parseEther("10");
            await srcToken.mint(alice.address, amount);

            const pFee = await srcToken.getPauseFee();
            await srcToken.pause({ value: pFee });

            const sendParam = await buildSendParam(DST_EID, bob.address, amount);
            const quotedFee = await srcToken.quoteSend(sendParam, false);
            const feeArg = { nativeFee: quotedFee.nativeFee, lzTokenFee: quotedFee.lzTokenFee };

            await expect(
                srcToken.connect(alice).send(sendParam, feeArg, alice.address, { value: quotedFee.nativeFee })
            ).to.be.revertedWithCustomError(srcToken, "EnforcedPause");
        });

        it("_debit reverts if sender is blacklisted (bridge out while blacklisted)", async () => {
            const { srcToken, alice, bob } = await deployFixture();
            const amount = ethers.parseEther("10");
            await srcToken.mint(alice.address, amount);

            const blFee = await srcToken.getBlacklistFee(alice.address);
            await srcToken.blacklist(alice.address, { value: blFee });

            const sendParam = await buildSendParam(DST_EID, bob.address, amount);
            const quotedFee = await srcToken.quoteSend(sendParam, false);
            const feeArg = { nativeFee: quotedFee.nativeFee, lzTokenFee: quotedFee.lzTokenFee };

            await expect(
                srcToken.connect(alice).send(sendParam, feeArg, alice.address, { value: quotedFee.nativeFee })
            ).to.be.revertedWithCustomError(srcToken, "SenderBlacklisted");
        });

        it("_credit reverts if destination address is blacklisted on receiving chain", async () => {
            const { srcToken, srcEndpoint, dstToken, dstEndpoint, alice, bob } = await deployFixture();
            const amount = ethers.parseEther("10");
            await srcToken.mint(alice.address, amount);

            // Bridge alice→bob on dst chain
            const sendParam = await buildSendParam(DST_EID, bob.address, amount);
            const quotedFee = await srcToken.quoteSend(sendParam, false);
            const feeArg = { nativeFee: quotedFee.nativeFee, lzTokenFee: quotedFee.lzTokenFee };
            await srcToken.connect(alice).send(sendParam, feeArg, alice.address, { value: quotedFee.nativeFee });

            // Now blacklist bob on dstToken directly (simulate that dst chain admin has done so)
            // Since dstToken also has srcToken as peer, blacklist() requires value
            const blFee = await dstToken.getBlacklistFee(bob.address);
            await dstToken.blacklist(bob.address, { value: blFee });

            // Delivering the bridge message should now revert
            await expect(
                deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID)
            ).to.be.revertedWithCustomError(dstToken, "RecipientBlacklisted");
        });
    });

    // =========================================================================
    // 20. Ownable2Step — two-phase ownership transfer
    // =========================================================================
    describe("Ownable2Step", () => {
        it("transferOwnership sets pendingOwner, does NOT transfer immediately", async () => {
            const { srcToken, owner, alice } = await deployFixture();
            await srcToken.transferOwnership(alice.address);
            expect(await srcToken.owner()).to.equal(owner.address);
            expect(await srcToken.pendingOwner()).to.equal(alice.address);
        });

        it("acceptOwnership completes the transfer", async () => {
            const { srcToken, alice } = await deployFixture();
            await srcToken.transferOwnership(alice.address);
            await srcToken.connect(alice).acceptOwnership();
            expect(await srcToken.owner()).to.equal(alice.address);
        });

        it("only pendingOwner can accept ownership", async () => {
            const { srcToken, alice, bob } = await deployFixture();
            await srcToken.transferOwnership(alice.address);
            await expect(srcToken.connect(bob).acceptOwnership())
                .to.be.revertedWithCustomError(srcToken, "OwnableUnauthorizedAccount");
        });
    });

    // =========================================================================
    // 21. Admin-message replay guard (processedMessages)
    // =========================================================================
    // NOTE: Standard OFT bridge messages rely on the LZ endpoint's nonce system
    // for replay protection. The mock does not enforce nonces, so OFT replay
    // cannot be meaningfully tested here. Admin messages, however, are tracked
    // by processedMessages inside the contract itself — those tests live in the
    // extra suite.  This section verifies the dispatch logic that separates
    // admin vs OFT paths: a payload WITHOUT the ADMIN_HEADER is routed to the
    // parent OFT receiver and NOT checked against processedMessages.
    describe("Admin vs OFT message dispatch", () => {
        it("non-admin payload is routed to OFT receiver (does not hit processedMessages)", async () => {
            const { srcToken, srcEndpoint, dstToken, dstEndpoint, alice, bob } = await deployFixture();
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
            const quotedFee = await srcToken.quoteSend(sendParam, false);
            const feeArg = { nativeFee: quotedFee.nativeFee, lzTokenFee: quotedFee.lzTokenFee };
            await srcToken.connect(alice).send(sendParam, feeArg, alice.address, { value: quotedFee.nativeFee });

            // Capture the OFT message hash — it should NOT be in processedMessages
            const msgHash = ethers.keccak256(
                ethers.solidityPacked(
                    ["bytes32", "bytes"],
                    [await srcEndpoint.lastGuid(), await srcEndpoint.lastMessage()]
                )
            );
            expect(await dstToken.processedMessages(msgHash)).to.be.false;

            // Delivery succeeds and credits bob
            await deliverLastMessage(srcToken, srcEndpoint, dstToken, dstEndpoint, SRC_EID);
            expect(await dstToken.balanceOf(bob.address)).to.equal(amount);

            // processedMessages still false for this hash (OFT path never sets it)
            expect(await dstToken.processedMessages(msgHash)).to.be.false;
        });
    });

    // =========================================================================
    // 22. 3-chain scenario via forceSync
    // =========================================================================
    // NOTE: Because OAppSender._payNative requires msg.value == _nativeFee
    // exactly, _broadcast cannot send to 2+ peers in one tx (the per-peer fee
    // won't match msg.value which contains the total).  The intended fix is to
    // override _payNative as documented in OAppSender.sol.  Until then, the
    // canonical way to push state to multiple peers is forceSync, which issues
    // one _lzSend per call so msg.value matches exactly each time.
    describe("3-chain scenario via forceSync", () => {
        it("pause state propagates to two peers independently via forceSync", async () => {
            const [owner] = await ethers.getSigners();
            const Endpoint = await ethers.getContractFactory("EndpointV2Mock");
            const Token    = await ethers.getContractFactory("PeggyTheDeadPoolDogCoin");

            const srcEp  = await Endpoint.deploy(SRC_EID);
            const dstEp1 = await Endpoint.deploy(DST_EID);
            const dstEp2 = await Endpoint.deploy(EID_C);

            const src  = await Token.deploy(await srcEp.getAddress(),  owner.address);
            const dst1 = await Token.deploy(await dstEp1.getAddress(), owner.address);
            const dst2 = await Token.deploy(await dstEp2.getAddress(), owner.address);

            // Wire: src knows both peers; each dst only knows src
            await src.setPeer(DST_EID, addressToBytes32(await dst1.getAddress()));
            await src.setPeer(EID_C,   addressToBytes32(await dst2.getAddress()));
            await dst1.setPeer(SRC_EID, addressToBytes32(await src.getAddress()));
            await dst2.setPeer(SRC_EID, addressToBytes32(await src.getAddress()));

            // Pause src using only its first peer (DST_EID) to satisfy exact-match
            // Remove EID_C temporarily so _broadcast targets only 1 peer
            await src.setPeer(EID_C, ethers.ZeroHash);
            const pFee1 = await src.getPauseFee();
            await src.pause({ value: pFee1 });
            expect(await src.paused()).to.be.true;

            // Deliver CMD_PAUSE to dst1
            const origin1 = {
                srcEid: SRC_EID,
                sender: addressToBytes32(await src.getAddress()),
                nonce:  await srcEp.lastNonce(),
            };
            await dstEp1.deliverMessage(await dst1.getAddress(), origin1, await srcEp.lastGuid(), await srcEp.lastMessage());
            expect(await dst1.paused()).to.be.true;

            // Re-add EID_C peer and forceSync to propagate pause to dst2
            await src.setPeer(EID_C, addressToBytes32(await dst2.getAddress()));
            const syncFee = await src.getForceSyncFee(EID_C);
            await src.forceSync(EID_C, { value: syncFee });

            const origin2 = {
                srcEid: SRC_EID,
                sender: addressToBytes32(await src.getAddress()),
                nonce:  await srcEp.lastNonce(),
            };
            await dstEp2.deliverMessage(await dst2.getAddress(), origin2, await srcEp.lastGuid(), await srcEp.lastMessage());
            expect(await dst2.paused()).to.be.true;
        });
    });

    // =========================================================================
    // 23. Minted/Burned event coverage
    // =========================================================================
    describe("Minted / Burned events", () => {
        it("mint emits Minted", async () => {
            const { srcToken, alice } = await deployFixture();
            const amount = ethers.parseEther("500");
            await expect(srcToken.mint(alice.address, amount))
                .to.emit(srcToken, "Minted").withArgs(alice.address, amount);
        });

        it("totalMinted and totalBurned accumulate correctly over multiple ops", async () => {
            const { srcToken, alice } = await deployFixture();
            await srcToken.mint(alice.address, 300);
            await srcToken.mint(alice.address, 200);
            expect(await srcToken.totalMinted()).to.equal(500n);

            await srcToken.connect(alice).burn(100);
            await srcToken.connect(alice).burn(150);
            expect(await srcToken.totalBurned()).to.equal(250n);
            expect(await srcToken.balanceOf(alice.address)).to.equal(250n);
        });
    });

    // =========================================================================
    // 24. PeerSet / PeerRemoved event coverage
    // =========================================================================
    describe("PeerSet / PeerRemoved events", () => {
        it("emits PeerRemoved when zeroing out a registered peer", async () => {
            const { srcToken } = await deployFixture();
            await expect(srcToken.setPeer(DST_EID, ethers.ZeroHash))
                .to.emit(srcToken, "PeerRemoved").withArgs(DST_EID);
        });

        it("emits PeerSet when registering a new peer", async () => {
            const { srcToken, owner } = await deployFixture();
            const addr = addressToBytes32(owner.address);
            await expect(srcToken.setPeer(EID_C, addr))
                .to.emit(srcToken, "PeerSet");
        });

        it("updating an existing peer (same EID, new address) does NOT add a duplicate entry", async () => {
            const { srcToken, owner, alice } = await deployFixture();
            // DST_EID already registered → update it in-place
            await srcToken.setPeer(DST_EID, addressToBytes32(alice.address));
            // Still only 1 peer
            expect(await srcToken.getPeers()).to.have.lengthOf(1);
            expect(await srcToken.getPeers()).to.deep.equal([BigInt(DST_EID)]);
        });
    });

    // =========================================================================
    // 25. ZeroAmount guards on payable governance functions
    // =========================================================================
    describe("ZeroAmount guards on payable functions (value == 0 with peers)", () => {
        it("pause() with peers and value == 0 reverts with ZeroAmount", async () => {
            const { srcToken } = await deployFixture();
            await expect(srcToken.pause({ value: 0 }))
                .to.be.revertedWithCustomError(srcToken, "ZeroAmount");
        });

        it("unpause() with peers and value == 0 reverts with ZeroAmount", async () => {
            const { srcToken } = await deployFixture();
            // First pause (no-peer mode: temporarily remove peer)
            await srcToken.setPeer(DST_EID, ethers.ZeroHash);
            await srcToken.pause(); // no fee needed
            // Re-add peer
            const [,, dstToken] = [
                await ethers.getContractFactory("EndpointV2Mock"),
                await ethers.getContractFactory("PeggyTheDeadPoolDogCoin"),
            ];
            // Simplest approach: just test the ZeroAmount path directly
            // by deploying a fresh token, adding a peer, pausing without peer, then re-adding
            const [owner] = await ethers.getSigners();
            const Endpoint = await ethers.getContractFactory("EndpointV2Mock");
            const Token    = await ethers.getContractFactory("PeggyTheDeadPoolDogCoin");
            const ep1 = await Endpoint.deploy(SRC_EID);
            const ep2 = await Endpoint.deploy(DST_EID);
            const t1  = await Token.deploy(await ep1.getAddress(), owner.address);
            const t2  = await Token.deploy(await ep2.getAddress(), owner.address);
            await t1.setPeer(DST_EID, addressToBytes32(await t2.getAddress()));

            // Pause locally (no peers at this point to avoid _payNative issues)
            // ... actually t1 has 1 peer so pause needs exact fee
            const pFee = await t1.getPauseFee();
            await t1.pause({ value: pFee });
            // Now unpause with value == 0 → ZeroAmount
            await expect(t1.unpause({ value: 0 }))
                .to.be.revertedWithCustomError(t1, "ZeroAmount");
        });

        it("blacklist() with value == 0 reverts with ZeroAmount (before NoPeers/target checks)", async () => {
            const { srcToken, alice } = await deployFixture();
            await expect(srcToken.blacklist(alice.address, { value: 0 }))
                .to.be.revertedWithCustomError(srcToken, "ZeroAmount");
        });

        it("unblacklist() with value == 0 reverts with ZeroAmount", async () => {
            const { srcToken, alice } = await deployFixture();
            // alice must be blacklisted first to pass earlier guards
            const bFee = await srcToken.getBlacklistFee(alice.address);
            await srcToken.blacklist(alice.address, { value: bFee });
            await expect(srcToken.unblacklist(alice.address, { value: 0 }))
                .to.be.revertedWithCustomError(srcToken, "ZeroAmount");
        });
    });

    // =========================================================================
    // 26. forceSync — InsufficientFee path
    // =========================================================================
    describe("forceSync — InsufficientFee path", () => {
        it("forceSync with value below quoted fee reverts with InsufficientFee", async () => {
            const { srcToken } = await deployFixture();
            const fee = await srcToken.getForceSyncFee(DST_EID);
            // Pass exactly fee-1 wei (non-zero so it clears ZeroAmount, below fee so InsufficientFee fires)
            await expect(srcToken.forceSync(DST_EID, { value: fee - 1n }))
                .to.be.revertedWithCustomError(srcToken, "InsufficientFee");
        });

        it("getForceSyncFee() matches endpoint quoted fee for paused state", async () => {
            const { srcToken } = await deployFixture();
            // In unpaused state, forceSync sends CMD_UNPAUSE
            const fee = await srcToken.getForceSyncFee(DST_EID);
            // The mock endpoint quotes 0.001 ETH for every message
            expect(fee).to.equal(ethers.parseEther("0.001"));
        });

        it("getForceSyncFee() returns paused-state fee when contract is paused", async () => {
            const { srcToken } = await deployFixture();
            const pFee = await srcToken.getPauseFee();
            await srcToken.pause({ value: pFee });
            // After pausing, getForceSyncFee should quote CMD_PAUSE fee
            const syncFee = await srcToken.getForceSyncFee(DST_EID);
            expect(syncFee).to.equal(ethers.parseEther("0.001"));
        });
    });

    // =========================================================================
    // 27. CMD_BL_REMOVE idempotent path — address not blacklisted on dst
    // =========================================================================
    describe("CMD_BL_REMOVE on non-blacklisted address is idempotent", () => {
        it("delivering BL_REMOVE for an address not blacklisted on dst emits only AdminMessageReceived", async () => {
            const { srcToken, dstToken, dstEndpoint, alice } = await deployFixture();
            // alice is NOT blacklisted on dstToken
            expect(await dstToken.blacklisted(alice.address)).to.be.false;

            // Craft CMD_BL_REMOVE payload directly and deliver from trusted source
            const blRemovePayload = ethers.hexlify(ethers.concat([
                ADMIN_HEADER,
                new Uint8Array([0x04]), // CMD_BL_REMOVE
                ethers.getBytes(alice.address),
            ]));
            await expect(deliverRaw(srcToken, dstToken, dstEndpoint, blRemovePayload))
                .to.emit(dstToken, "AdminMessageReceived")
                .and.not.to.emit(dstToken, "Unblacklisted");

            expect(await dstToken.blacklisted(alice.address)).to.be.false;
        });
    });
});
