import { expect } from 'chai';
import { loadFixture } from '@nomicfoundation/hardhat-network-helpers';
import hre from 'hardhat';
import { isHash, keccak256, stringToHex, zeroAddress, zeroHash } from 'viem';
import { artistRuntimeFixture, rehearseMetadataAdd } from './artistRuntimeFixture';

async function refused(call: Promise<unknown>, reason: string) {
  try {
    await call;
  } catch (error) {
    expect(String(error)).to.include(reason);
    return;
  }
  throw new Error('Expected refusal');
}

describe('Artist and listener balances across a reviewed module repair', () => {
  it('restores editing without changing a paid listen, pending split or reviewed support payment', async () => {
    const f = await loadFixture(artistRuntimeFixture);
    const [, , , listener, collaborator] = await hre.viem.getWalletClients();
    const registry = await hre.viem.getContractAt('MusicRegistryPallet', f.runtime);
    const second = await hre.viem.getContractAt('MusicRegistryPallet', f.other);
    const access = await hre.viem.getContractAt('MusicAccessPallet', f.runtime);
    const royalties = await hre.viem.getContractAt('MusicRoyaltiesPallet', f.runtime, { client: { wallet: listener } });
    const contributions = await hre.viem.getContractAt('MusicContributionsPallet', f.runtime);
    const recipient = await hre.viem.deployContract('GasConsumingRoyaltyRecipient');
    const contentHash = keccak256(stringToHex('held split fixture'));
    const pricePlanck = 10n ** 12n;
    const metadataRef = 'paseo-bulletin:metadata';
    const track = {
      contentHash,
      title: 'The other shore',
      artistName: 'Alba',
      description: 'First take',
      imageRef: 'ipfs://art',
      audioRef: 'ipfs://song',
      metadataRef,
      artistContractRef: 'dotify:self-certified:' + contentHash,
      accessMode: 1,
      pricePlanck,
      requiredPersonhood: 0
    };
    await registry.write.musicRegRegister([track, [recipient.address], [2500]]);
    await royalties.write.musicRoyPayAccess([contentHash], { value: pricePlanck });
    const policy = {
      version: 0n,
      startsAt: 0n,
      endsAt: 0n,
      hostBps: 0,
      roomAttestor: zeroAddress,
      campaign: keccak256(stringToHex('studio')),
      description: 'Studio',
      recipients: [collaborator.account.address],
      shares: [2000]
    };
    await contributions.write.musicGiftSetPolicy([zeroHash, policy]);
    const context = {
      contentHash: zeroHash,
      intentId: keccak256(stringToHex('approved support')),
      host: zeroAddress,
      room: zeroHash,
      expiresAt: (await f.client.getBlock()).timestamp + 600n
    };
    const balance = (address: `0x${string}`) => f.client.getBalance({ address });
    const read = async () => ({
      recording: await registry.read.musicRegGetTrack([contentHash]),
      precision: await registry.read.musicRegNativeDecimals(),
      paid: await access.read.musicAccHasPaid([contentHash, listener.account.address]),
      canListen: await access.read.musicAccCanAccess([contentHash, listener.account.address]),
      split: await royalties.read.musicRoySplitAt([contentHash, 0n]),
      held: await royalties.read.musicRoyClaimable([recipient.address]),
      available: await balance(f.runtime),
      policy: await contributions.read.musicGiftPolicy([zeroHash]),
      quote: await contributions.read.musicGiftQuote([context, pricePlanck]),
      registeredElsewhere: await second.read.musicRegIsRegistered([contentHash])
    });
    const before = await read();
    const quote = before.quote;
    if (!quote || typeof quote !== 'object' || !('digest' in quote) || typeof quote.digest !== 'string' || !isHash(quote.digest))
      throw new Error('Expected the original contribution digest');
    expect(before.paid && before.canListen).to.equal(true);
    expect(before.held).to.equal(pricePlanck / 4n);
    expect(before.available).to.equal(before.held);
    expect(before.registeredElsewhere).to.equal(false);
    expect(Number(before.precision)).to.equal(10);

    await f.remove();
    await f.ownership.write.transferOwnership([f.admin.account.address]);
    const admin = { client: { wallet: f.admin } };
    const ownership = await hre.viem.getContractAt('OwnershipPallet', f.runtime, admin);
    await ownership.write.acceptOwnership();
    expect((await rehearseMetadataAdd(f, f.admin)).state).to.equal('finalized');
    expect(await read()).to.deep.equal(before);
    await refused(royalties.write.musicRoyPayAccess([contentHash], { value: pricePlanck }), 'already paid');

    const edits = [contentHash, 'The other shore (live)', 'Second note', 'ipfs://new-art', metadataRef] as const;
    const adminMetadata = await hre.viem.getContractAt('MusicMetadataPallet', f.runtime, admin);
    await refused(adminMetadata.write.musicRegUpdateMetadata(edits), 'not artist');
    const adminPolicy = await hre.viem.getContractAt('MusicContributionsPallet', f.runtime, admin);
    await refused(adminPolicy.write.musicGiftSetPolicy([zeroHash, { ...policy, version: 1n }]), 'not artist');
    const adminRoyalties = await hre.viem.getContractAt('MusicRoyaltiesPallet', f.runtime, admin);
    await refused(adminRoyalties.write.musicRoyClaim([recipient.address]), 'claim self only');
    const metadata = await hre.viem.getContractAt('MusicMetadataPallet', f.runtime);
    await metadata.write.musicRegUpdateMetadata(edits);
    expect(await registry.read.musicRegGetTrack([contentHash])).to.have.property('title', edits[1]);
    expect(await access.read.musicAccHasPaid([contentHash, listener.account.address])).to.equal(true);

    const donor = await hre.viem.getContractAt('MusicContributionsPallet', f.runtime, { client: { wallet: listener } });
    const artistBefore = await balance(f.artist.account.address);
    const adminBefore = await balance(f.admin.account.address);
    const partnerBefore = await balance(collaborator.account.address);
    await donor.write.musicGiftContribute([context, quote.digest, '0x'], { value: pricePlanck });
    expect(await balance(f.artist.account.address)).to.equal(artistBefore + (pricePlanck * 4n) / 5n);
    expect(await balance(collaborator.account.address)).to.equal(partnerBefore + pricePlanck / 5n);
    expect(await balance(f.admin.account.address)).to.equal(adminBefore);
    const unpaid = await balance(recipient.address);
    // The beneficiary still cannot receive. The obligation must survive
    // both the repair and a second failed payout before a successful claim.
    await recipient.write.claimFrom([f.runtime]);
    expect(await royalties.read.musicRoyClaimable([recipient.address])).to.equal(before.held);
    expect(await balance(recipient.address)).to.equal(unpaid);
    await recipient.write.setBurnGas([false]);
    await recipient.write.claimFrom([f.runtime]);
    expect(await balance(recipient.address)).to.equal(unpaid + pricePlanck / 4n);
    expect(await royalties.read.musicRoyClaimable([recipient.address])).to.equal(0n);
    expect(await balance(f.runtime)).to.equal(0n);
    await refused(recipient.write.claimFrom([f.runtime]), 'nothing to claim');
  });
});
