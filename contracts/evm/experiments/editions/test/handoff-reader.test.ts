import { memoryFixture } from '../ledgerCustody';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import hre from 'hardhat';
import { decodeFunctionData, sha256, zeroAddress, zeroHash, type Hex } from 'viem';
import { localHandoff } from '../localHandoff';
import { delivery, sealFixture, startReview } from '../masterDelivery';
import { reference } from '../orderTerms';
import { artistFixture } from './artist.fixture';

type Registry = Parameters<typeof localHandoff>[1];
const sample = Buffer.alloc(1024);
const original = { bytes: sample.length, master: sha256(sample) };

async function setup(db: DatabaseSync) {
  const f = await artistFixture(db);
  const client = await hre.viem.getPublicClient();
  const publish = (await f.copies.getEvents.Published())[0].transactionHash;
  const reads: Hex[] = [];
  // The earlier publication layout has no originals map. Mirror the artist's purchase mask there too.
  const originals: ReadonlyMap<Hex, { digest: Hex; size: number }> =
    'originals' in f && f.originals instanceof Map
      ? f.originals
      : new Map([f.single, f.monthly, f.human].map(track => [track, { digest: original.master, size: original.bytes }]));
  const registry: Registry = {
    publication: async (edition, block) => {
      reads.push(block.blockHash);
      return edition === f.edition ? publish : null;
    },
    recording: async (track, block) => {
      reads.push(block.blockHash);
      const file = originals.get(track);
      const policy = { active: track !== f.outside, proof: track === f.monthly ? 1 : 0 };
      return file ? { ...policy, bytes: file.size, master: file.digest } : policy;
    },
    unchanged: () => true
  };
  await f.shop.fund(f.deposit('handoff'));
  async function purchase(name: string) {
    const signed = await f.approve(f.terms('purchase'), name);
    const copy = await f.issue((await f.shop.accept(signed)).issue);
    await f.shop.reconcile(signed.purchase.id);
    return copy;
  }
  const copy = await purchase('album');
  const source = await localHandoff(f.contract, registry);
  async function accept() {
    const head = await client.getBlock();
    return { from: f.listener, to: f.recipient, copy, after: head.number, at: head.hash };
  }
  const transfer = (value = 1n, to = f.recipient) => f.copies.write.safeTransferFrom([f.listener, to, copy, value, '0x'], { account: f.buyer.account });
  return { ...f, client, publish, registry, reads, source, copy, purchase, accept, transfer };
}

describe('Local handoff evidence', () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = memoryFixture();
  });
  afterEach(() => db.close());

  it('keeps the complete original running order after sales close, with the stricter proof and no personal evidence', async () => {
    const f = await setup(db);
    await f.shop.accept(await f.approve(f.terms('month'), 'separate subscription'));
    await f.copies.write.closeSales([f.edition]);
    const head = await f.client.getBlock();
    assert.deepEqual(await f.source.read(f.listener, f.copy), {
      contract: f.contract,
      artist: f.issuer,
      runtime: f.runtime,
      edition: f.edition,
      holder: f.listener,
      copy: f.copy,
      version: 0n,
      height: head.number,
      blockHash: head.hash,
      tracks: [
        { track: f.single, included: true, route: 0, proof: 0, active: true, ...original },
        { track: f.monthly, included: true, route: 1, proof: 1, active: true, ...original },
        { track: f.human, included: true, route: 2, proof: 2, active: true, ...original },
        { track: f.outside, included: false, route: 1, proof: 0, active: false }
      ]
    });
    assert.deepEqual(f.reads, Array(5).fill(head.hash));
    await assert.rejects(f.source.read(f.recipient, f.copy), /current holder/);
    await assert.rejects(f.source.read(f.listener, 0n));
    await assert.rejects(f.source.read(zeroAddress, f.copy));
  });

  it('opens the purchased original when the excluded subscription title has no file', async () => {
    const f = await setup(db);
    const read = delivery(db, f.contract, f.source.delivery, f.now);
    const vault = sealFixture(f.contract, f.single, sample);
    try {
      const { request, secret, message } = startReview(f.listener, f.copy, 0n, vault.manifest, f.now());
      const signature = await f.buyer.signMessage({ account: f.buyer.account, message });
      const result = await read({ request, signature, secret, offset: 0 }, vault);
      assert.deepEqual(result.body, sample);
      assert.equal(result.remaining, 3);
      await assert.rejects(f.source.delivery({ holder: f.listener, copy: f.copy, track: f.outside }), /Unavailable/);
    } finally {
      vault.destroy();
    }
  });

  it('shows only policy for an active exclusion even when the registry has a file for another edition', async () => {
    const f = await setup(db);
    const source = await localHandoff(f.contract, {
      ...f.registry,
      recording: async (track, block) => (track === f.outside ? { active: true, proof: 2, ...original } : f.registry.recording(track, block)),
      personalProof: async () => assert.fail('Excluded recordings must not request proof')
    });
    const state = await source.read(f.listener, f.copy);
    assert.deepEqual(state.tracks[3], { track: f.outside, included: false, route: 1, proof: 2, active: true });
    await assert.rejects(source.delivery({ holder: f.listener, copy: f.copy, track: f.outside }), /Unavailable/);
    const unknown = await localHandoff(f.contract, {
      ...f.registry,
      recording: async (track, block) => (track === f.outside ? { active: true, proof: 3 } : f.registry.recording(track, block))
    });
    await assert.rejects(unknown.read(f.listener, f.copy), /Unknown proof policy/);
  });

  it('refuses another publication even when only the position of an excluded track differs', async () => {
    const f = await setup(db);
    const tx = await f.client.getTransaction({ hash: f.publish });
    const { args } = decodeFunctionData({ abi: f.copies.abi, data: tx.input });
    assert.ok(args && Array.isArray(args[1]));
    const [manifest, tracks] = args;
    const other = await f.copies.write.publish([manifest, [tracks[3], ...tracks.slice(0, 3)]]);
    const closed = await f.copies.write.closeSales([f.edition]);
    for (const hash of [null, zeroHash, closed, other]) {
      const source = await localHandoff(f.contract, { ...f.registry, publication: async () => hash });
      await assert.rejects(source.read(f.listener, f.copy), hash === other ? /Different edition manifest/ : /Invalid reference|Missing publication/);
    }
  });

  it('refuses incomplete, inconsistent or disconnected recording reads and permits a fresh retry', async () => {
    const f = await setup(db);
    const invalid: Partial<Awaited<ReturnType<Registry['recording']>>>[] = [
      { master: undefined },
      { bytes: undefined },
      { master: zeroHash },
      { bytes: 0 },
      { proof: 3 }
    ];
    if ('originals' in f) invalid.push({ bytes: original.bytes + 1 }, { master: reference('substitution') }, { proof: undefined });
    for (const change of invalid) {
      const source = await localHandoff(f.contract, {
        ...f.registry,
        recording: async (track, block) => (track === f.single ? { ...original, active: true, proof: 0, ...change } : f.registry.recording(track, block))
      });
      const reason = /Invalid|Unknown proof|differs from publication/;
      await assert.rejects(source.read(f.listener, f.copy), reason);
      await assert.rejects(source.delivery({ holder: f.listener, copy: f.copy, track: f.single }), reason);
    }
    const stale = await localHandoff(f.contract, { ...f.registry, unchanged: () => false });
    await assert.rejects(stale.read(f.listener, f.copy), /registry changed/);
    const offline = await localHandoff(f.contract, {
      ...f.registry,
      recording: async () => {
        throw new Error('Offline');
      }
    });
    await assert.rejects(offline.read(f.listener, f.copy), /Offline/);
    assert.equal((await f.source.read(f.listener, f.copy)).version, 0n);
  });

  it('rejects stale reads when the current holder changes while a recording lookup is in flight', async () => {
    const f = await setup(db);
    const slow = await localHandoff(f.contract, {
      ...f.registry,
      recording: async (track, block) => {
        if (track === f.single) {
          await f.transfer();
          assert.equal((await f.source.read(f.recipient, f.copy)).version, 1n);
        }
        return f.registry.recording(track, block);
      }
    });
    await assert.rejects(slow.read(f.listener, f.copy), /New local head/);
    await assert.rejects(f.source.read(f.listener, f.copy), /current holder/);
  });

  it('binds a direct movement to both parties and the accepted block and rejects historical receipts on return', async () => {
    const f = await setup(db);
    const input = { ...(await f.accept()), tx: await f.transfer() };
    const receipt = await f.client.getTransactionReceipt({ hash: input.tx });
    await f.copies.write.closeSales([f.edition]);
    const { state, event } = await f.source.movement(input);
    assert.deepEqual(event, { tx: input.tx, logIndex: receipt.logs[0].logIndex, height: receipt.blockNumber, blockHash: receipt.blockHash });
    assert.ok(state.height > event.height && state.version === 1n && state.holder === f.recipient);
    for (const change of [
      { from: f.publisher },
      { to: f.publisher },
      { to: f.listener },
      { from: zeroAddress },
      { at: receipt.blockHash },
      { after: receipt.blockNumber, at: receipt.blockHash }
    ])
      await assert.rejects(f.source.movement({ ...input, ...change }));
    await f.handoff(f.copy, f.next, f.buyer);
    await assert.rejects(f.source.movement(input), /current holder/);
    const again = { ...(await f.accept()), tx: await f.transfer() };
    await assert.rejects(f.source.movement(input), /moved again/);
    await assert.rejects(f.source.movement({ ...again, tx: input.tx }), /after acceptance/);
    assert.equal((await f.source.movement(again)).state.version, 3n);
  });

  it('matches either index of the batch and refuses the wrong copy, zero quantity or duplicate index', async () => {
    const f = await setup(db);
    const second = await f.purchase('second');
    const third = await f.purchase('third');
    const accepted = await f.accept();
    const batch = (ids: bigint[], amounts: bigint[]) =>
      f.copies.write.safeBatchTransferFrom([f.listener, f.recipient, ids, amounts, '0x'], { account: f.buyer.account });
    const zero = await batch([second, third], [0n, 0n]);
    const tx = await batch([second, f.copy], [1n, 1n]);
    for (const copy of [second, f.copy]) {
      const { state } = await f.source.movement({ ...accepted, copy, tx });
      assert.equal(state.copy, copy);
      assert.equal(state.holder, f.recipient);
    }
    const duplicate = await batch([third, third], [0n, 1n]);
    for (const hash of [zero, tx, duplicate]) await assert.rejects(f.source.movement({ ...accepted, copy: third, tx: hash }), /matching transfer/);
  });

  it('distinguishes a zero batch entry from a later transfer and requires ownership at acceptance', async () => {
    const f = await setup(db);
    const prior = await f.accept();
    const second = await f.purchase('later copy');
    const current = await f.accept();
    const tx = await f.copies.write.safeBatchTransferFrom([f.listener, f.recipient, [second, f.copy], [1n, 0n], '0x'], { account: f.buyer.account });
    await f.transfer();
    await assert.rejects(f.source.movement({ ...prior, copy: second, tx }), /did not hold/);
    await assert.rejects(f.source.movement({ ...current, tx }), /matching transfer/);
    assert.equal((await f.source.movement({ ...current, copy: second, tx })).state.copy, second);
  });

  it('rejects acceptance on a replaced block at the same height', async () => {
    const f = await setup(db);
    const local = await hre.viem.getTestClient();
    const id = await local.snapshot();
    await local.mine({ blocks: 1 });
    const stale = await f.accept();
    await local.revert({ id });
    await f.copies.write.closeSales([f.edition]);
    const fresh = await f.accept();
    assert.equal(stale.after, fresh.after);
    assert.notEqual(stale.at, fresh.at);
    const tx = await f.transfer();
    await assert.rejects(f.source.movement({ ...stale, tx }), /Replaced acceptance/);
    assert.equal((await f.source.movement({ ...fresh, tx })).state.holder, f.recipient);
  });

  it('refuses zero, self, other-contract and approved-operator events even if the recipient now holds the copy', async () => {
    const f = await setup(db);
    const other = await artistFixture(db);
    const accepted = await f.accept();
    const zero = await f.transfer(0n);
    const self = await f.transfer(1n, f.listener);
    const foreign = await other.copies.write.safeTransferFrom([f.listener, f.recipient, f.copy, 0n, '0x'], { account: f.buyer.account });
    await f.copies.write.setApprovalForAll([f.publisher, true], { account: f.buyer.account });
    const operator = await f.copies.write.safeTransferFrom([f.listener, f.recipient, f.copy, 1n, '0x'], { account: f.publisher });
    assert.equal((await f.source.read(f.recipient, f.copy)).version, 1n);
    for (const tx of [zero, self, foreign, operator]) await assert.rejects(f.source.movement({ ...accepted, tx }), /matching transfer|Unexpected transaction/);
  });
});
