import { memoryFixture, provisionLedger, reopenLedger } from '../ledgerCustody';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import hre from 'hardhat';
import { keccak256, toBytes, zeroHash, type Address, type Hex } from 'viem';
import { privateDelivery, type Extension } from '../privateDelivery';
const id = (s: string) => keccak256(toBytes(s));
const tracks = [
  { recording: id('song'), route: 0, included: true, proofTier: 0 },
  { recording: id('song2'), route: 4, included: true, proofTier: 0 },
  { recording: id('subscriber'), route: 1, included: true, proofTier: 0 },
  { recording: id('human'), route: 2, included: true, proofTier: 2 },
  { recording: id('outside'), route: 1, included: false, proofTier: 0 }
].map(track => ({ ...track, masterCommitment: track.included ? id('master ' + track.recording) : zeroHash }));
async function setup() {
  const [artist, buyer, next, authority, operator] = await hre.viem.getWalletClients();
  const addr = [artist, buyer, next, authority, operator].map(a => a.account.address);
  const client = await hre.viem.getPublicClient();
  const copies = await hre.viem.deployContract('ArtistCopies', [addr[0], addr[4], addr[3]]);
  const publish = [id('ordered-manifest'), tracks] as const;
  await copies.write.publish(publish);
  const event = (await copies.getEvents.Published())[0].args;
  assert.ok('edition' in event && typeof event.edition === 'string');
  const edition = event.edition as Hex;
  const issue = async (order: string, recipient = addr[1]) => {
    const hash = await copies.write.issueForTest([id(order), edition, recipient], { account: authority.account });
    const receipt = await client.waitForTransactionReceipt({ hash });
    const e = await copies.getEvents.Issued({ edition }, { fromBlock: receipt.blockNumber, toBlock: receipt.blockNumber });
    const args = e[0].args;
    assert.ok('copyId' in args && typeof args.copyId === 'bigint');
    return args.copyId;
  };
  return { addr, copies, issue, client, buyer, next, authority, operator, edition, publish };
}
describe('Isolated local edition · a copy has its own lifecycle', () => {
  it('one copy per order, one entitlement per included recording and no retroactive substitutions', async () => {
    const { copies, issue, addr, edition, publish } = await setup();
    assert.ok(await copies.read.supportsInterface(['0xd9b67a26']));
    const a = await issue('first'),
      b = await issue('second', addr[2]);
    assert.notEqual(a, b);
    assert.equal(await copies.read.balanceOf([addr[1], a]), 1n);
    assert.equal(await copies.read.editionOf([b]), edition);
    for (const t of tracks) assert.equal(await copies.read.covers([addr[1], a, t.recording]), t.included);
    await assert.rejects(issue('first', addr[2]));
    await assert.rejects(copies.write.issueForTest([id('fake'), edition, addr[2]]));
    await assert.rejects(copies.write.publish(publish));
    await copies.write.closeSales([edition]);
    await assert.rejects(issue('closed'));
    assert.ok(await copies.read.covers([addr[1], a, id('song')]));
  });
  it('denies missing or invented proof tiers, duplicates, empty offers and publication by another account', async () => {
    const { copies, buyer } = await setup();
    for (const group of [
      [],
      [tracks[0], tracks[0]],
      tracks.slice(4),
      [{ ...tracks[0], masterCommitment: zeroHash }],
      [{ ...tracks[0], masterCommitment: id('another master') }],
      [tracks[0], { ...tracks[4], masterCommitment: id('not sold') }],
      [{ ...tracks[3], proofTier: 3 }],
      [{ ...tracks[0], proofTier: 1 }],
      ...[2, 3].map(route => [{ ...tracks[0], route }])
    ])
      await assert.rejects(copies.write.publish([id('another'), group]));
    await assert.rejects(copies.write.publish([id('altered'), tracks], { account: buyer.account }));
  });
  it('lets copies circulate without exhausting an ownership counter, including operators and batches', async () => {
    const { copies, issue, addr, buyer, next, operator } = await setup();
    const a = await issue('a'),
      b = await issue('b');
    await assert.rejects(copies.write.safeTransferFrom([addr[1], addr[2], a, 1n, '0x'], { account: operator.account }));
    await copies.write.setApprovalForAll([addr[4], true], { account: buyer.account });
    await assert.rejects(copies.write.safeBatchTransferFrom([addr[1], addr[2], [a, a], [1n, 1n], '0x'], { account: operator.account }));
    await copies.write.safeTransferFrom([addr[1], addr[2], a, 0n, '0x'], { account: buyer.account });
    await copies.write.safeTransferFrom([addr[1], addr[1], a, 1n, '0x'], { account: buyer.account });
    assert.equal(await copies.read.ownershipVersion([a]), 0n);
    await copies.write.safeBatchTransferFrom([addr[1], addr[2], [a, b], [1n, 1n], '0x'], { account: operator.account });
    for (let i = 0; i < 5; i++) {
      await copies.write.safeTransferFrom([addr[2], addr[1], a, 1n, '0x'], { account: next.account });
      await copies.write.safeTransferFrom([addr[1], addr[2], a, 1n, '0x'], { account: buyer.account });
    }
    assert.equal(await copies.read.ownershipVersion([a]), 11n);
    assert.equal(await copies.read.ownershipVersion([b]), 1n);
    assert.ok(await copies.read.covers([addr[2], a, id('song')]));
  });
  it('credits only one matching extension for an exhausted track and never mints another copy', async () => {
    const [holder, recipient, other, contract] = (await hre.viem.getWalletClients()).map(w => w.account.address);
    const db = memoryFixture();
    try {
      const target = { holder, copy: 5n, track: id('first') };
      const quote: Extension = { ...target, network: 31337, contract, version: 0n, cycle: 1, recipient, units: 25n, asset: 'DEMO', kind: 'extend' };
      let time = 1;
      let settlement = { ...quote, id: id('receipt'), final: true };
      const deliver = privateDelivery(
        db,
        contract,
        async () => ({
          network: 31337,
          contract,
          version: 0n,
          minimum: 0,
          available: true,
          covered: true,
          bytes: 265000,
          height: 2n,
          blockHash: id('head'),
          settlement,
          quote
        }),
        () => time
      );
      const add = () => deliver.extend(target, id('receipt'));
      await assert.rejects(add(), /still available/);
      const exhaust = async (prefix: string) => {
        for (let i = 0; i < 4; i++) await deliver(target, id(prefix + i));
      };
      await exhaust('one');
      await assert.rejects(add(), /Finish existing/);
      time += 15 * 60 * 1000;
      for (const mismatch of [
        { final: false },
        { recipient: other },
        { holder: other },
        { version: 1n },
        { copy: 6n },
        { track: id('different') },
        { network: 2 },
        { cycle: 2 },
        { units: 24n },
        { id: id('other') }
      ]) {
        settlement = { ...quote, id: id('receipt'), final: true, ...mismatch };
        await assert.rejects(add());
      }
      settlement = { ...quote, id: id('receipt'), final: true };
      const results = await Promise.allSettled([add(), add()]);
      assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
      assert.equal((await deliver({ ...target, track: id('second') }, id('other track'))).remaining, 3);
      await exhaust('two');
      await assert.rejects(deliver(target, id('too many')), /limit/);
      time += 15 * 60 * 1000;
      quote.cycle = 2;
      settlement.cycle = 2;
      await assert.rejects(add(), /Previously/);
      settlement.id = id('second payment');
      assert.equal((await deliver.extend(target, settlement.id)).remaining, 4);
      assert.equal((await deliver(target, id('paid'))).remaining, 3);
    } finally {
      db.close();
    }
  });
  it('carries a private allowance across wallets and restarts, shares retries and never overspends a simultaneous final slot', async () => {
    const { copies, client, issue, addr, buyer, next, edition } = await setup();
    const copy = await issue('new');
    const dir = mkdtempSync(join(tmpdir(), 'dotify-test-'));
    const file = provisionLedger(join(dir, 'book'), join(dir, 'witness'));
    let db = reopenLedger(file);
    let other: DatabaseSync | undefined;
    let time = 100;
    let subject = addr[1],
      tier = 0,
      context = 'dotify';
    const prepare = (store: DatabaseSync) =>
      privateDelivery(
        store,
        copies.address,
        async ({ holder, copy, track }) => {
          const block = await client.getBlock();
          const version = await copies.read.ownershipVersion([copy], { blockNumber: block.number });
          const minimum = await copies.read.requiredTier([edition, track], { blockNumber: block.number });
          assert.ok(typeof version === 'bigint' && typeof minimum === 'number');
          return {
            contract: copies.address,
            network: await client.getChainId(),
            height: block.number,
            blockHash: block.hash,
            covered: (await copies.read.covers([holder, copy, track], { blockNumber: block.number })) === true,
            minimum,
            proof: minimum ? { subject, tier, blockHash: block.hash, context } : undefined,
            bytes: 266240,
            version,
            available: true
          };
        },
        () => time
      );
    try {
      let get = prepare(db);
      const mine = { holder: addr[1], copy, track: id('song') };
      const yours = { ...mine, holder: addr[2] };
      await assert.rejects(get(yours, id('denied')));
      const human = { ...mine, track: id('human') };
      await assert.rejects(get({ ...mine, track: id('outside') }, id('excluded')));
      assert.equal((await get({ ...mine, track: id('subscriber') }, id('no-month-needed'))).remaining, 3);
      for (tier of [0, 1, 3, 255]) await assert.rejects(get(human, id('private')), /Proof/);
      tier = 2;
      context = 'unrelated';
      await assert.rejects(get(human, id('private')), /Proof/);
      context = 'dotify';
      const approved = await get(human, id('private'));
      assert.equal(approved.remaining, 3);
      tier = 0;
      await assert.rejects(get(human, id('private'), approved.end), /Proof/);
      tier = 2;
      await assert.rejects(get(mine, id('d1'), 42), /zero/);
      const first = await get(mine, id('d1'));
      assert.equal(first.remaining, 3);
      assert.equal(first.offset, 0);
      assert.ok(!first.complete);
      await assert.rejects(get(mine, id('d1')), /range/);
      await assert.rejects(get(mine, id('d1'), first.end + 5), /range/);
      const last = await get(mine, id('d1'), first.end);
      assert.ok(last.resumed && last.complete);
      assert.equal(last.remaining, 3);
      await assert.rejects(get(mine, id('d1'), first.end), /range/);
      await assert.rejects(get(mine, id('d1')), /range/);
      const second = await get(mine, id('d2'));
      assert.equal(second.remaining, 2);
      time += 15 * 60 * 1000;
      await assert.rejects(get(mine, id('d2'), second.end));
      const third = await get(mine, id('d3'));
      assert.equal(third.remaining, 1);
      const give = () => copies.write.safeTransferFrom([addr[1], addr[2], copy, 1n, '0x'], { account: buyer.account });
      const takeBack = () => copies.write.safeTransferFrom([addr[2], addr[1], copy, 1n, '0x'], { account: next.account });
      await give();
      db.close();
      db = reopenLedger(file);
      get = prepare(db);
      await assert.rejects(get(mine, id('d3'), third.end));
      await assert.rejects(get(yours, id('d3'), third.end));
      const yourHuman = { ...yours, track: id('human') };
      await assert.rejects(get(yourHuman, id('not-inherited')), /Proof/);
      subject = addr[2];
      assert.equal((await get(yourHuman, id('new-proof'))).remaining, 2);
      await takeBack();
      await assert.rejects(get(mine, id('d3'), third.end), /no longer/);
      await give();
      other = reopenLedger(file);
      const attempts = await Promise.allSettled([get(yours, id('d4')), prepare(other)(yours, id('d5'))]);
      assert.equal(attempts.filter(x => x.status === 'fulfilled').length, 1);
      await assert.rejects(get(yours, id('d6')), /limit/);
      await takeBack();
      assert.ok(await copies.read.covers([addr[1], copy, id('song')]));
      await assert.rejects(get(mine, id('d7')), /limit/);
      await give();
      await assert.rejects(get(yours, id('d8')), /limit/);
      assert.equal((await get({ ...yours, track: id('song2') }, id('next-track'))).remaining, 3);
      assert.equal((await get({ ...yours, copy: await issue('different copy', addr[2]) }, id('a-new-copy'))).remaining, 3);
    } finally {
      other?.close();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
