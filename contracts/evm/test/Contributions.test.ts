import { expect } from 'chai';
import hre from 'hardhat';
import { loadFixture, time } from '@nomicfoundation/hardhat-network-helpers';
import { keccak256, toBytes, zeroAddress, zeroHash, parseEther, encodeAbiParameters, toFunctionSelector, type Abi, type AbiFunction } from 'viem';

const hash = keccak256(toBytes('free-work'));
const policy = {
  version: 0n,
  startsAt: 0n,
  endsAt: 0n,
  hostBps: 0,
  roomAttestor: zeroAddress,
  campaign: zeroHash,
  description: '',
  recipients: [] as `0x${string}`[],
  shares: [] as number[]
};
const selectors = (abi: Abi) => abi.filter((x): x is AbiFunction => x.type === 'function').map(toFunctionSelector);
async function fixture() {
  const [artist, donor, collaborator, host, cause, attestor] = await hre.viem.getWalletClients();
  const cut = await hre.viem.deployContract('DiamondCutPallet');
  const registry = await hre.viem.deployContract('MusicRegistryPallet');
  const royalty = await hre.viem.deployContract('MusicRoyaltiesPallet');
  const access = await hre.viem.deployContract('MusicAccessPallet');
  const runtime = await hre.viem.deployContract('SmartRuntime', [
    artist.account.address,
    artist.account.address,
    18,
    [cut, registry, royalty, access].map(item => ({ facetAddress: item.address, action: 0, functionSelectors: selectors(item.abi) })),
    zeroAddress,
    '0x'
  ]);
  const reg = await hre.viem.getContractAt('MusicRegistryPallet', runtime.address);
  const gifts = await hre.viem.getContractAt('MusicContributionsPallet', runtime.address);
  await reg.write.musicRegRegister([
    {
      contentHash: hash,
      title: 'Free work',
      artistName: 'Artist',
      description: 'Description',
      imageRef: 'ipfs://cover',
      audioRef: 'ipfs://audio',
      metadataRef: 'ipfs://metadata',
      artistContractRef: 'rights',
      accessMode: 2,
      pricePlanck: 0n,
      requiredPersonhood: 0
    },
    [artist.account.address, collaborator.account.address],
    [7000, 3000]
  ]);
  const context = {
    contentHash: hash,
    intentId: keccak256(toBytes('intent')),
    host: zeroAddress,
    room: zeroHash,
    expiresAt: BigInt((await time.latest()) + 600)
  };
  return { artist, donor, collaborator, host, cause, attestor, runtime, reg, gifts, context, client: await hre.viem.getPublicClient() };
}
async function rejects(promise: Promise<unknown>, message: string) {
  try {
    await promise;
    expect.fail('Expected rejection');
  } catch (error) {
    expect(String(error)).to.include(message);
  }
}

describe('Native gifts and tips', () => {
  it('records the exact agreement revision and pays an odd tip without changing the registered access split', async () => {
    const { gifts, client, artist, donor, collaborator, context } = await loadFixture(fixture);
    const agreement = keccak256(toBytes('synthetic signed track support revision'));
    await gifts.write.musicGiftSetPolicy([hash, { ...policy, campaign: agreement }]);
    const quote = await gifts.read.musicGiftQuote([context, 101n]);
    expect(quote.campaign).to.equal(agreement);
    const before = await Promise.all([artist, collaborator].map(party => client.getBalance({ address: party.account.address })));
    const tx = await gifts.write.musicGiftContribute([context, quote.digest, '0x'], { account: donor.account, value: 101n });
    const receipt = await client.waitForTransactionReceipt({ hash: tx });
    const event = (await gifts.getEvents.ContributionReceived({}, { fromBlock: receipt.blockNumber, toBlock: receipt.blockNumber }))[0];
    expect(event.args.campaign).to.equal(agreement);
    const after = await Promise.all([artist, collaborator].map(party => client.getBalance({ address: party.account.address })));
    expect(after[0] - before[0]).to.equal(71n);
    expect(after[1] - before[1]).to.equal(30n);
  });

  it('distinguishes unknown scopes from profile gifts and registered works without a policy', async () => {
    const { gifts, reg, context } = await loadFixture(fixture);
    const unknown = keccak256(toBytes('unregistered-work'));
    await rejects(gifts.read.musicGiftPolicy([unknown]), 'MusicRegistry: track not found');
    await rejects(gifts.write.musicGiftSetPolicy([unknown, policy]), 'MusicRegistry: track not found');
    await rejects(gifts.read.musicGiftQuote([{ ...context, contentHash: unknown }, 1000n]), 'MusicRegistry: track not found');
    expect(await gifts.read.musicGiftPolicy([zeroHash])).to.deep.equal(policy);
    expect(await gifts.read.musicGiftPolicy([hash])).to.deep.equal(policy);
    await reg.write.musicRegDeactivate([hash]);
    expect(await gifts.read.musicGiftPolicy([hash])).to.deep.equal(policy);
    // Deactivation prevents payment, but does not prevent an artist managing policy.
    await gifts.write.musicGiftSetPolicy([hash, { ...policy, description: 'Paused work' }]);
    expect((await gifts.read.musicGiftPolicy([hash])).version).to.equal(1n);
    await rejects(gifts.read.musicGiftQuote([context, 1000n]), 'MusicRegistry: track inactive');
  });
  it('keeps policy authorization, versions and bounded allocation validation with typed errors', async () => {
    const { gifts, donor, cause, runtime } = await loadFixture(fixture);
    await rejects(gifts.write.musicGiftSetPolicy([hash, policy], { account: donor.account }), 'ContributionArtistOnly');
    const invalid = [
      [{ ...policy, version: 1n }, 'ContributionPolicyChanged'],
      [{ ...policy, hostBps: 10001 }, 'ContributionInvalidHostShare'],
      [{ ...policy, startsAt: 10n, endsAt: 10n }, 'ContributionInvalidDates'],
      [{ ...policy, description: 'a'.repeat(281) }, 'ContributionDescriptionTooLong'],
      [{ ...policy, recipients: [cause.account.address], shares: [] }, 'ContributionInvalidRecipients'],
      [{ ...policy, recipients: Array(17).fill(cause.account.address), shares: Array(17).fill(1) }, 'ContributionInvalidRecipients'],
      [{ ...policy, recipients: [zeroAddress], shares: [100] }, 'ContributionInvalidRecipient'],
      [{ ...policy, recipients: [runtime.address], shares: [100] }, 'ContributionInvalidRecipient'],
      [{ ...policy, recipients: [cause.account.address], shares: [0] }, 'ContributionInvalidRecipient'],
      [{ ...policy, recipients: [cause.account.address], shares: [10001] }, 'ContributionInvalidShares']
    ] as const;
    for (const [next, error] of invalid) {
      await rejects(gifts.write.musicGiftSetPolicy([hash, next]), error);
      expect((await gifts.read.musicGiftPolicy([hash])).version).to.equal(0n);
    }
    await rejects(gifts.write.musicGiftSetPolicy([zeroHash, { ...policy, hostBps: 1 }]), 'ContributionInvalidHostShare');
    await gifts.write.musicGiftSetPolicy([hash, policy]);
    await rejects(gifts.write.musicGiftSetPolicy([hash, policy]), 'ContributionPolicyChanged');
    expect((await gifts.read.musicGiftPolicy([hash])).version).to.equal(1n);
  });
  it('conserves odd amounts across sixteen destinations and at schedule boundaries', async () => {
    const { gifts, context, donor, artist, client } = await loadFixture(fixture);
    const destinations = (await hre.viem.getWalletClients()).slice(4, 20);
    const recipients = destinations.map(wallet => wallet.account.address);
    const startsAt = BigInt((await time.latest()) + 60);
    const endsAt = startsAt + 60n;
    await gifts.write.musicGiftSetPolicy([zeroHash, { ...policy, startsAt, endsAt, campaign: hash, recipients, shares: recipients.map(() => 625) }]);
    const gift = { ...context, contentHash: zeroHash };
    const amount = 10001n;
    const beforeStart = await gifts.read.musicGiftQuote([gift, amount]);
    expect(beforeStart.amounts).to.deep.equal([amount]);
    expect(beforeStart.campaign).to.equal(zeroHash);
    await time.increaseTo(startsAt);
    const quote = await gifts.read.musicGiftQuote([gift, amount]);
    expect(quote.amounts).to.deep.equal([...recipients.map(() => 625n), 1n]);
    expect(quote.amounts.reduce((total, value) => total + value, 0n)).to.equal(amount);
    expect(quote.recipients.at(-1)?.toLowerCase()).to.equal(artist.account.address);
    const before = await Promise.all(recipients.map(address => client.getBalance({ address })));
    await gifts.write.musicGiftContribute([gift, quote.digest, '0x'], { account: donor.account, value: amount });
    const after = await Promise.all(recipients.map(address => client.getBalance({ address })));
    expect(after.map((balance, i) => balance - before[i])).to.deep.equal(recipients.map(() => 625n));
    await time.increaseTo(endsAt);
    const expired = await gifts.read.musicGiftQuote([gift, amount]);
    expect(expired.amounts).to.deep.equal([amount]);
    expect(expired.campaign).to.equal(zeroHash);
    expect(expired.digest).not.to.equal(quote.digest);
  });
  it('preserves cross-pallet reentrancy protection while settling contributions', async () => {
    const { gifts, context, donor, runtime, client } = await loadFixture(fixture);
    const recipient = await hre.viem.deployContract('ReentrantRoyaltyRecipient');
    await recipient.write.configure([runtime.address, hash]);
    await gifts.write.musicGiftSetPolicy([zeroHash, { ...policy, recipients: [recipient.address], shares: [10000] }]);
    const gift = { ...context, contentHash: zeroHash };
    const quote = await gifts.read.musicGiftQuote([gift, 1000n]);
    await gifts.write.musicGiftContribute([gift, quote.digest, '0x'], { account: donor.account, value: 1000n });
    expect(await recipient.read.attempted()).to.equal(true);
    expect(await recipient.read.reenterSucceeded()).to.equal(false);
    expect(await client.getBalance({ address: recipient.address })).to.equal(1000n);
  });
  it('tips a free work repeatedly, preserving splits without granting paid access', async () => {
    const { gifts, context, donor, runtime, collaborator, client } = await loadFixture(fixture);
    const before = await client.getBalance({ address: collaborator.account.address });
    const amount = parseEther('10');
    const q = await gifts.read.musicGiftQuote([context, amount]);
    await gifts.write.musicGiftContribute([context, q.digest, '0x'], { account: donor.account, value: amount });
    expect((await client.getBalance({ address: collaborator.account.address })) - before).to.equal(parseEther('3'));
    const access = await hre.viem.getContractAt('MusicAccessPallet', runtime.address);
    expect(await access.read.musicAccHasPaid([hash, donor.account.address])).to.equal(false);
    await rejects(gifts.write.musicGiftContribute([context, q.digest, '0x'], { account: donor.account, value: amount }), 'ContributionAlreadySubmitted');
    const second = { ...context, intentId: keccak256(toBytes('second')) };
    const quote = await gifts.read.musicGiftQuote([second, amount]);
    await gifts.write.musicGiftContribute([second, quote.digest, '0x'], { account: donor.account, value: amount });
  });
  it('directs personal gifts to causes and rejects stale confirmations and unauthorized changes', async () => {
    const { gifts, context, cause, donor } = await loadFixture(fixture);
    const gift = { ...context, contentHash: zeroHash };
    const old = await gifts.read.musicGiftQuote([gift, 1000n]);
    const next = { ...policy, recipients: [cause.account.address], shares: [10000], campaign: hash };
    await rejects(gifts.write.musicGiftSetPolicy([zeroHash, next], { account: donor.account }), 'not artist');
    await gifts.write.musicGiftSetPolicy([zeroHash, next]);
    await rejects(gifts.write.musicGiftContribute([gift, old.digest, '0x'], { account: donor.account, value: 1000n }), 'ContributionDistributionChanged');
    const q = await gifts.read.musicGiftQuote([gift, 1000n]);
    expect(q.recipients[0].toLowerCase()).to.equal(cause.account.address);
    expect(q.amounts[0]).to.equal(1000n);
    expect(q.campaign).to.equal(hash);
  });
  it('takes the host share from the tip before splitting the remainder among rights holders', async () => {
    const { gifts, context, host, cause, collaborator, attestor, donor, runtime, client } = await loadFixture(fixture);
    await gifts.write.musicGiftSetPolicy([
      hash,
      { ...policy, hostBps: 2000, roomAttestor: attestor.account.address, recipients: [cause.account.address], shares: [10000] }
    ]);
    const ctx = { ...context, host: host.account.address, room: keccak256(toBytes('room')) };
    const amount = parseEther('10');
    const q = await gifts.read.musicGiftQuote([ctx, amount]);
    expect(q.roles).to.deep.equal([2, 1, 0, 0]);
    expect(q.amounts).to.deep.equal([parseEther('2'), parseEther('2.4'), parseEther('5.6'), 0n]);
    expect(q.amounts.reduce((total, share) => total + share, 0n)).to.equal(amount);
    const type = {
      type: 'tuple',
      components: [
        { name: 'contentHash', type: 'bytes32' },
        { name: 'intentId', type: 'bytes32' },
        { name: 'host', type: 'address' },
        { name: 'room', type: 'bytes32' },
        { name: 'expiresAt', type: 'uint64' }
      ]
    } as const;
    const digest = keccak256(
      encodeAbiParameters(
        [{ type: 'uint256' }, { type: 'address' }, { type: 'address' }, type, { type: 'uint256' }],
        [BigInt(await client.getChainId()), runtime.address, donor.account.address, ctx, amount]
      )
    );
    const proof = await attestor.signMessage({ message: { raw: digest } });
    await rejects(gifts.write.musicGiftContribute([ctx, q.digest, '0x'], { account: donor.account, value: amount }), 'ContributionInvalidProofLength');
    await rejects(gifts.write.musicGiftContribute([ctx, q.digest, proof], { account: host.account, value: amount }), 'ContributionInvalidRoomProof');
    const before = await Promise.all([host, collaborator, cause].map(({ account }) => client.getBalance({ address: account.address })));
    await gifts.write.musicGiftContribute([ctx, q.digest, proof], { account: donor.account, value: amount });
    const after = await Promise.all([host, collaborator, cause].map(({ account }) => client.getBalance({ address: account.address })));
    expect(after.map((balance, i) => balance - before[i])).to.deep.equal([parseEther('2'), parseEther('2.4'), parseEther('5.6')]);
  });
  it('conserves a 34-entry Room quote with gas-consuming recipients and a late healthy artist remainder', async () => {
    const { gifts, reg, context, host, attestor, donor, runtime, client, artist } = await loadFixture(fixture);
    const burn = await hre.viem.deployContract('GasConsumingRoyaltyRecipient');
    const work = keccak256(toBytes('maximum-fanout'));
    const record = await reg.read.musicRegGetTrack([hash]);
    const recipients = Array(16).fill(burn.address) as `0x${string}`[];
    await reg.write.musicRegRegister([{ ...record, contentHash: work }, recipients, Array(16).fill(100)]);
    await gifts.write.musicGiftSetPolicy([work, { ...policy, hostBps: 1000, roomAttestor: attestor.account.address, recipients, shares: Array(16).fill(500) }]);
    const ctx = { ...context, contentHash: work, host: host.account.address, room: keccak256(toBytes('max-room')) };
    const amount = 1000000n;
    const q = await gifts.read.musicGiftQuote([ctx, amount]);
    expect(q.recipients.length).to.equal(34);
    expect(q.amounts.reduce((a, b) => a + b, 0n)).to.equal(amount);
    const contextType = {
      type: 'tuple',
      components: [
        { name: 'contentHash', type: 'bytes32' },
        { name: 'intentId', type: 'bytes32' },
        { name: 'host', type: 'address' },
        { name: 'room', type: 'bytes32' },
        { name: 'expiresAt', type: 'uint64' }
      ]
    } as const;
    const digest = keccak256(
      encodeAbiParameters(
        [{ type: 'uint256' }, { type: 'address' }, { type: 'address' }, contextType, { type: 'uint256' }],
        [BigInt(await client.getChainId()), runtime.address, donor.account.address, ctx, amount]
      )
    );
    const proof = await attestor.signMessage({ message: { raw: digest } });
    const artistBefore = await client.getBalance({ address: artist.account.address });
    const hostBefore = await client.getBalance({ address: host.account.address });
    await gifts.write.musicGiftContribute([ctx, q.digest, proof], { account: donor.account, value: amount, gas: 8000000n });
    const id = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [donor.account.address, ctx.intentId]));
    const debt = await gifts.read.musicGiftPending([id, burn.address]);
    const artistPaid = (await client.getBalance({ address: artist.account.address })) - artistBefore;
    const hostPaid = (await client.getBalance({ address: host.account.address })) - hostBefore;
    expect(artistPaid).to.equal(q.amounts.at(-1));
    expect(hostPaid).to.equal(q.amounts[0]);
    expect(debt + artistPaid + hostPaid).to.equal(amount);
    expect(await client.getBalance({ address: runtime.address })).to.equal(debt);
    await burn.write.setBurnGas([false]);
    await burn.write.claimContribution([runtime.address, id], { gas: 1000000n });
    expect(await gifts.read.musicGiftPending([id, burn.address])).to.equal(0n);
    expect(await client.getBalance({ address: burn.address })).to.equal(debt);
    expect(await client.getBalance({ address: runtime.address })).to.equal(0n);
  });
  it('expires scheduled allocations and timestamps receipts using block time', async () => {
    const { gifts, context, donor, cause, client, artist } = await loadFixture(fixture);
    const end = BigInt((await time.latest()) + 60);
    await gifts.write.musicGiftSetPolicy([zeroHash, { ...policy, endsAt: end, recipients: [cause.account.address], shares: [10000] }]);
    const gift = { ...context, contentHash: zeroHash };
    const before = await gifts.read.musicGiftQuote([gift, 1000n]);
    await time.increaseTo(end);
    const after = await gifts.read.musicGiftQuote([gift, 1000n]);
    expect(after.digest).not.to.equal(before.digest);
    expect(after.recipients.map(address => address.toLowerCase())).to.deep.equal([artist.account.address]);
    const tx = await gifts.write.musicGiftContribute([gift, after.digest, '0x'], { account: donor.account, value: 1000n });
    const receipt = await client.getTransactionReceipt({ hash: tx });
    const events = await gifts.getEvents.ContributionReceived({}, { fromBlock: receipt.blockNumber, toBlock: receipt.blockNumber });
    expect(events[0].args.timestamp).to.equal((await client.getBlock({ blockNumber: receipt.blockNumber })).timestamp);
  });
  it('isolates a rejected destination and keeps its amount claimable per receipt', async () => {
    const { gifts, context, donor } = await loadFixture(fixture);
    const recipient = await hre.viem.deployContract('RejectingRoyaltyRecipient');
    await gifts.write.musicGiftSetPolicy([zeroHash, { ...policy, recipients: [recipient.address], shares: [10000] }]);
    const gift = { ...context, contentHash: zeroHash };
    const q = await gifts.read.musicGiftQuote([gift, 1000n]);
    await gifts.write.musicGiftContribute([gift, q.digest, '0x'], { account: donor.account, value: 1000n });
    const id = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [donor.account.address, context.intentId]));
    expect(await gifts.read.musicGiftPending([id, recipient.address])).to.equal(1000n);
    await rejects(gifts.write.musicGiftClaim([id], { account: donor.account }), 'ContributionNothingToClaim');
  });
  it('lets only a failed recipient recover its own share once, separately from royalties', async () => {
    const { gifts, context, donor, runtime, client } = await loadFixture(fixture);
    const recipient = await hre.viem.deployContract('GasConsumingRoyaltyRecipient');
    await gifts.write.musicGiftSetPolicy([zeroHash, { ...policy, recipients: [recipient.address], shares: [10000] }]);
    const gift = { ...context, contentHash: zeroHash };
    const q = await gifts.read.musicGiftQuote([gift, 1000n]);
    await gifts.write.musicGiftContribute([gift, q.digest, '0x'], { account: donor.account, value: 1000n });
    const id = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [donor.account.address, context.intentId]));
    await rejects(recipient.write.claimContribution([runtime.address, id]), 'ContributionClaimRejected');
    expect(await gifts.read.musicGiftPending([id, recipient.address])).to.equal(1000n);
    const royalty = await hre.viem.getContractAt('MusicRoyaltiesPallet', runtime.address);
    expect(await royalty.read.musicRoyClaimable([recipient.address])).to.equal(0n);
    await recipient.write.setBurnGas([false]);
    await recipient.write.claimContribution([runtime.address, id]);
    expect(await gifts.read.musicGiftPending([id, recipient.address])).to.equal(0n);
    expect(await client.getBalance({ address: recipient.address })).to.equal(1000n);
    await rejects(recipient.write.claimContribution([runtime.address, id]), 'ContributionNothingToClaim');
  });
});
