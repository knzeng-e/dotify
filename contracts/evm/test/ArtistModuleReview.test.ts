import { expect } from 'chai';
import { loadFixture } from '@nomicfoundation/hardhat-network-helpers';
import hre from 'hardhat';
import {
  concatHex,
  encodeFunctionData,
  getAddress,
  keccak256,
  padHex,
  stringToHex,
  toHex,
  zeroAddress,
  zeroHash,
  type Abi,
  type Hex,
  type PublicClient
} from 'viem';
import { artistRuntimeFixture, metadataTarget, rehearseMetadataAdd } from './artistRuntimeFixture';
import { reviewMetadataAdd } from '../scripts/artistModuleReview';

async function missingMetadata() {
  const f = await loadFixture(artistRuntimeFixture);
  await f.remove();
  return f;
}

type Fixture = Awaited<ReturnType<typeof missingMetadata>>;
type Review = Awaited<ReturnType<typeof reviewMetadataAdd>>;

function withReader(reader: PublicClient) {
  return { ...hre, viem: { ...hre.viem, getPublicClient: async () => reader } } as typeof hre;
}

async function approve(f: Fixture, review: Review) {
  const result = await review.decide('approve-metadata-add', f.artist.account.address, review.proposal);
  if (result.state !== 'pending') throw new Error('Review rejected');
  return result;
}

async function delegate(f: Fixture) {
  const delegated = await hre.viem.getContractAt('OwnershipPallet', f.runtime, { client: { wallet: f.admin } });
  await delegated.write.acceptOwnership();
}

async function refuses(promise: Promise<unknown>, message: string) {
  try {
    await promise;
  } catch (error) {
    expect(String(error)).to.include(message);
    return;
  }
  throw new Error('Expected refusal');
}

describe('Local review of the metadata module', () => {
  it('shows exactly one zero-value Add and simulates those bytes again at approval', async () => {
    const f = await loadFixture(missingMetadata);
    const calls: Parameters<PublicClient['call']>[0][] = [];
    const reader = withReader({
      ...f.client,
      call: async args => {
        calls.push(args);
        return f.client.call(args);
      }
    });
    const before = await f.client.getBlockNumber();
    const review = await reviewMetadataAdd(reader, metadataTarget(f));
    const { proposal } = review;
    const data = encodeFunctionData({
      abi: (await hre.artifacts.readArtifact('IDiamondCut')).abi as Abi,
      functionName: 'diamondCut',
      args: [[{ facetAddress: f.deployment.pallets.metadataPallet, action: 0, functionSelectors: ['0x100c6f26'] }], zeroAddress, '0x']
    });
    expect(proposal).to.include({ data, action: 'Add', initializer: 'none', value: 0n, nativeTokenDecimals: 10, runtime: f.runtime, chainId: 31337 });
    expect(proposal.effect).to.include('original artist');
    expect(proposal.risk).to.include('all runtime storage');
    expect(() => Object.assign(proposal, { value: 1n })).to.throw();
    expect(() => Object.assign(proposal.latest, { hash: zeroHash })).to.throw();
    const decision = approve(f, review);
    await refuses(approve(f, review), 'already consumed');
    const pending = await decision;
    expect(calls).to.have.length(2);
    for (const call of calls) expect(call).to.include({ data, to: f.runtime, account: getAddress(f.artist.account.address), blockNumber: before, value: 0n });
    expect(await pending.readBack()).to.deep.equal({ state: 'pending' });
    expect(await f.client.getBlockNumber()).to.equal(before);
  });

  it('refuses already installed, wrong chain, target, deployment and native precision', async () => {
    const f = await loadFixture(artistRuntimeFixture);
    const pin = metadataTarget(f);
    await refuses(reviewMetadataAdd(hre, pin), 'found matched');
    await f.remove();
    await refuses(reviewMetadataAdd(hre, { ...pin, chainId: 420420417 }), 'unforked');
    await refuses(reviewMetadataAdd(hre, { ...pin, runtime: f.other }), 'found review');
    await refuses(reviewMetadataAdd(hre, { ...pin, artist: f.second.account.address }), 'found review');
    await refuses(reviewMetadataAdd(hre, { ...pin, deployer: f.admin.account.address }), 'Directory deployer');
    await refuses(reviewMetadataAdd(hre, { ...pin, deployment: { ...pin.deployment, directory: f.other } }), 'Factory directory');
    await refuses(reviewMetadataAdd(hre, { ...pin, deployment: { ...pin.deployment, nativeTokenDecimals: 18 } }), 'native precision');
  });

  it('refuses an external network, an unreviewed build and an administrator with code', async () => {
    const f = await loadFixture(missingMetadata);
    const pin = metadataTarget(f);
    const external = { ...hre, network: { ...hre.network, name: 'local' } };
    await refuses(reviewMetadataAdd(external, pin), 'unforked');
    const changed = Object.create(hre.artifacts);
    changed.readArtifact = async (name: string) => {
      const artifact = await hre.artifacts.readArtifact(name);
      return name === 'MusicMetadataPallet' ? { ...artifact, bytecode: '0x1234' } : artifact;
    };
    await refuses(reviewMetadataAdd({ ...hre, artifacts: changed }, pin), 'Unreviewed code or storage generation');
    await f.ownership.write.transferOwnership([f.admin.account.address]);
    await delegate(f);
    await hre.network.provider.request({ method: 'hardhat_setCode', params: [f.admin.account.address, '0x00'] });
    await hre.network.provider.request({ method: 'evm_mine' });
    await refuses(reviewMetadataAdd(hre, pin), 'Contract administration requires separate review');
  });

  it('requires explicit consent for this exact review, never a notice or another approval', async () => {
    const f = await loadFixture(missingMetadata);
    const pin = metadataTarget(f);
    const before = await f.client.getBlockNumber();
    const original = await reviewMetadataAdd(hre, pin);
    const account = f.artist.account.address;
    expect(await original.decide('reject', account, original.proposal)).to.deep.equal({ state: 'rejected' });
    await refuses(approve(f, original), 'already consumed');
    const simulation = (await f.scan()).rows[0].simulation;
    for (const forged of [simulation, original.proposal, { ...original.proposal, data: '0x', initializer: f.other, value: 1n }]) {
      const review = await reviewMetadataAdd(hre, pin);
      await refuses(review.decide('approve-metadata-add', account, forged as typeof review.proposal), 'Explicit approval');
      await refuses(approve(f, review), 'already consumed');
    }
    expect(await f.client.getBlockNumber()).to.equal(before);
  });

  it('blocks both parties during handover and confirms only the accepted administrator', async () => {
    const f = await loadFixture(missingMetadata);
    const pin = metadataTarget(f);
    const stale = await reviewMetadataAdd(hre, pin);
    await f.ownership.write.transferOwnership([f.admin.account.address]);
    await refuses(approve(f, stale), 'pending-admin');
    await refuses(reviewMetadataAdd(hre, pin), 'pending-admin');
    await delegate(f);
    const review = await reviewMetadataAdd(hre, pin);
    expect(review.proposal).to.include({ artist: getAddress(f.artist.account.address), admin: getAddress(f.admin.account.address) });
    await refuses(approve(f, review), 'current administrator');
    expect((await rehearseMetadataAdd(f, f.admin)).state).to.equal('finalized');
    await refuses(reviewMetadataAdd(hre, pin), 'found matched');
  });

  it('requires the same administrator at finalized and current state', async () => {
    const f = await loadFixture(missingMetadata);
    const original = await f.client.getBlock();
    await f.ownership.write.transferOwnership([f.admin.account.address]);
    await delegate(f);
    const lagged = withReader({
      ...f.client,
      getBlock: async (args: { blockTag?: 'finalized' }) => (args.blockTag === 'finalized' ? original : f.client.getBlock(args))
    } as PublicClient);
    await refuses(reviewMetadataAdd(lagged, metadataTarget(f)), 'Inconsistent installed');
  });

  it('consumes expired, stale, interrupted and already-executed reviews', async () => {
    const f = await loadFixture(missingMetadata);
    const pin = metadataTarget(f);
    let time = 10;
    const expired = await reviewMetadataAdd(hre, pin, () => time);
    time = expired.proposal.expiresAt;
    await refuses(approve(f, expired), 'expired');
    const stale = await reviewMetadataAdd(hre, pin);
    await hre.network.provider.request({ method: 'evm_mine' });
    await refuses(approve(f, stale), 'Review changed');
    let disconnected = false;
    const reader = withReader({
      ...f.client,
      call: async args => {
        if (disconnected) throw new Error('Disconnected during simulation');
        return f.client.call(args);
      }
    });
    const interrupted = await reviewMetadataAdd(reader, pin);
    disconnected = true;
    await refuses(approve(f, interrupted), 'Disconnected');
    disconnected = false;
    await refuses(approve(f, interrupted), 'already consumed');
    const changed = await reviewMetadataAdd(hre, pin);
    await f.add();
    await refuses(approve(f, changed), 'found matched');
  });

  it('detects changed implementation, orphaned routing, invalid bootstrap and corrupted payment precision', async () => {
    const f = await loadFixture(missingMetadata);
    const review = await reviewMetadataAdd(hre, metadataTarget(f));
    await hre.network.provider.request({ method: 'hardhat_setCode', params: [f.deployment.pallets.metadataPallet, '0x1234'] });
    await hre.network.provider.request({ method: 'evm_mine' });
    await refuses(approve(f, review), 'MusicMetadataPallet bytecode');
    const word = (value: bigint) => toHex(value, { size: 32 });
    const next = (name: string) => word(BigInt(keccak256(stringToHex(name))) + 1n);
    const map = (address: Hex, slot: Hex) => keccak256(concatHex([padHex(address, { size: 32 }), slot]));
    const orphan = map(f.deployment.pallets.metadataPallet, next('dotify.contract.storage'));
    const stage = map(f.artist.account.address, word(1n));
    for (const [address, slot, error] of [
      [f.runtime, orphan, 'found review'],
      [f.runtime, next('dotify.runtime.native-price.storage'), 'found review'],
      [f.deployment.factory, stage, 'Unresolved factory bootstrap']
    ] as const) {
      const clean = await loadFixture(missingMetadata);
      await hre.network.provider.request({ method: 'hardhat_setStorageAt', params: [address, slot, word(1n)] });
      await hre.network.provider.request({ method: 'evm_mine' });
      await refuses(reviewMetadataAdd(hre, metadataTarget(clean)), error);
    }
  });

  it('recovers a lost acknowledgement by reading the exact mined transaction only after finality', async () => {
    const f = await loadFixture(missingMetadata);
    const before = await f.client.getBlock();
    let lag = true;
    const reader = withReader({
      ...f.client,
      getBlock: async (args: { blockTag?: 'finalized' }) => (lag && args.blockTag === 'finalized' ? before : f.client.getBlock(args))
    } as PublicClient);
    const review = await reviewMetadataAdd(reader, metadataTarget(f));
    const pending = await approve(f, review);
    const hash = await f.add();
    // A plausible acknowledgement can refer to an unrelated transaction.
    // It may block this read, but cannot bind a future one to the wrong hash.
    await refuses(pending.readBack(before.hash), 'Transaction does not match');
    const reading = pending.readBack();
    await refuses(pending.readBack(), 'in progress');
    expect(await reading).to.deep.equal({ state: 'pending', transactionHash: hash });
    await refuses(pending.readBack(before.hash), 'Conflicting acknowledgement');
    await refuses(approve(f, review), 'already consumed');
    lag = false;
    expect(await pending.readBack()).to.include({ state: 'finalized', transactionHash: hash });
    expect(await pending.readBack(hash)).to.include({ state: 'finalized', transactionHash: hash });
    await refuses(pending.readBack(before.hash), 'Conflicting acknowledgement');
    expect(await f.client.getBlockNumber()).to.equal(before.number + 1n);
  });

  it('refuses a different transaction even if a later Add produces the expected routes', async () => {
    const f = await loadFixture(missingMetadata);
    const pending = await approve(f, await reviewMetadataAdd(hre, metadataTarget(f)));
    await f.ownership.write.transferOwnership([f.admin.account.address]);
    await f.ownership.write.cancelOwnershipTransfer();
    const hash = await f.add();
    await refuses(pending.readBack(hash), 'Transaction does not match');
    await refuses(pending.readBack(), 'Transaction does not match');
  });

  it('keeps receipt loss read-only and refuses substituted evidence, reorgs and post-install drift', async () => {
    const f = await loadFixture(missingMetadata);
    let fault = '';
    const reader = withReader({
      ...f.client,
      getBlock: async (args: { blockNumber?: bigint; includeTransactions?: boolean }) => {
        const block = await f.client.getBlock(args);
        if (fault === 'canonical' && args.blockNumber !== undefined) return { ...block, hash: zeroHash };
        if (fault === 'transaction' && args.includeTransactions) return { ...block, transactions: [{ ...(block.transactions[0] as object), value: 1n }] };
        return block;
      },
      getTransactionReceipt: async ({ hash }: { hash: Hex }) => {
        if (fault === 'disconnect') throw new Error('Receipt unavailable');
        const receipt = await f.client.getTransactionReceipt({ hash });
        if (fault === 'receipt') return { ...receipt, transactionHash: zeroHash };
        if (fault === 'status') return { ...receipt, status: 'reverted' };
        if (fault === 'event') return { ...receipt, logs: [{ ...receipt.logs[0], data: '0x' }] };
        return receipt;
      }
    } as PublicClient);
    const review = await reviewMetadataAdd(reader, metadataTarget(f));
    const pending = await approve(f, review);
    const hash = await f.add();
    const height = await f.client.getBlockNumber();
    for (const [kind, message] of [
      ['disconnect', 'Receipt unavailable'],
      ['receipt', 'Receipt does not prove'],
      ['status', 'Receipt does not prove'],
      ['event', 'Receipt does not prove'],
      ['transaction', 'Transaction does not match'],
      ['canonical', 'no longer canonical']
    ]) {
      fault = kind;
      await refuses(pending.readBack(kind === 'disconnect' ? undefined : hash), message);
    }
    fault = '';
    expect(await pending.readBack()).to.include({ state: 'finalized', transactionHash: hash });
    expect(await f.client.getBlockNumber()).to.equal(height);
    await f.remove();
    await refuses(pending.readBack(), 'found metadata-available');
    await refuses(approve(f, review), 'already consumed');
  });
});
