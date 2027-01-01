// Two independent recording writers, real encrypted graphs and a bounded
// in-process Asset Hub / W36 read model. No configured endpoint or wallet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPublicClient, custom, decodeFunctionData, encodeFunctionResult, formatEther, parseEther, toHex } from 'viem';
import { artistDirectoryLookupAbi } from '../../src/generated/artistDirectoryLookup.ts';
import { musicRegistryAbi } from '../../src/generated/musicRegistry.ts';
import { runtimeArtistAbi } from '../../src/generated/runtimeArtist.ts';
import { musicRoyaltiesAbi } from '../../../../web/src/generated/contracts/musicRoyalties.ts';
import { artistHost, at, cap, makeDraft, start } from './recordingFixture.mjs';
import { configuration, exclusive } from '../../src/services/artistPublication/ledger.ts';
import { prepareRecording, fingerprint, recordingIdentity } from '../../src/services/artistPublication/recording.ts';
import { committedRecording } from '../../src/services/artistPublication/catalogApproval.ts';
import { confirmRecordingCatalog } from '../../src/services/artistPublication/catalog.ts';
import { catalogSnapshotSchema } from '../../src/services/catalog/types.ts';
import { progressFor } from '../../src/services/catalog/progress.ts';

const choice = { kind: 'publish', months: 6 };
const signal = () => new AbortController().signal;
const stamp = ms => new Date(ms).toISOString();
const peer = '0x' + '99'.repeat(20);
const block = n => ({ number: BigInt(n), hash: at(n), timestamp: BigInt(start / 1000 - (210 - n) * 6) });

async function recording(dir, runtime, human = false, mode = human ? 'human-free' : 'classic', price = human ? '0' : '1', withEarlier = false) {
  const host = artistHost(dir, runtime);
  const { who, port, state } = host;
  await host.init();
  const { scope, files, key, release } = await makeDraft(dir, who);
  // Keep the accepted form spelling and compare both ordered payouts.
  Object.assign(release.track, {
    description: 'For the neighborhood',
    zone: 'Studio',
    requiredPersonhood: human ? 'DIM2' : 'None',
    accessMode: mode,
    priceDot: price
  });
  release.royalties = [
    { recipient: who.owner, bps: 6000 },
    { recipient: peer, bps: 4000 }
  ];
  release.settlement = { target: 'evm', pricePlanck: parseEther(price.trim()).toString(), royaltyBps: 10000 };
  files.metadata[0].bytes = Buffer.from(JSON.stringify(release));
  const draft = await prepareRecording(scope, files, key, signal());
  let earlier;
  if (withEarlier) {
    const old = structuredClone(release);
    old.track.priceDot = '0.00000000001';
    old.settlement.pricePlanck = parseEther(old.track.priceDot).toString();
    const metadata = [{ path: 'release.json', bytes: Buffer.from(JSON.stringify(old)) }];
    earlier = await prepareRecording(scope, { ...files, metadata }, key, signal());
  }
  key.fill(0);
  const hash = scope.contentHash;
  const artist = { artistAddress: who.owner, runtimeAddress: who.runtime, name: 'Synthetic', releaseCount: 1, activeReleaseCount: 1, latestReleaseBlock: 195 };
  const track = {
    artist: who.owner,
    title: release.track.title,
    artistName: release.track.artistName,
    description: release.track.description,
    audioRef: draft.refs.audio,
    imageRef: draft.refs.cover,
    metadataRef: draft.refs.metadata,
    artistContractRef: 'dotify:self-certified:' + hash,
    royaltyBps: 10000,
    accessMode: ['human-free', 'classic', 'free', 'subscription'].indexOf(mode),
    requiredPersonhood: human ? 2 : 0,
    pricePlanck: BigInt(release.settlement.pricePlanck),
    registeredAtBlock: 195n,
    active: true
  };
  const entry = {
    id: who.runtime + ':' + hash,
    runtimeAddress: who.runtime,
    artistAddress: who.owner,
    hash,
    artist: track.artistName,
    title: track.title,
    description: track.description,
    imageRef: track.imageRef,
    coverVariants: [track.imageRef],
    audioRef: track.audioRef,
    metadataRef: track.metadataRef,
    artistContractRef: track.artistContractRef,
    bulletinRef: '',
    priceDot: formatEther(track.pricePlanck),
    priceWei: track.pricePlanck.toString(),
    accessMode: release.track.accessMode,
    personhoodLevel: human ? 'DIM2' : 'DIM1',
    royaltyBps: 10000,
    royaltySplits: release.royalties.map((r, i) => ({ ...r, label: i ? 'Split 2' : 'Primary recipient' })),
    active: true,
    encrypted: true,
    registeredAtBlock: 195,
    sourceBlock: 195
  };
  const file = join(configuration(dir, who, cap).directory, 'recordings.json');
  const bytes = () => readFile(file, 'utf8');
  const w = host.writer();
  async function hold(action = choice) {
    const preview = await w.review(draft, action);
    assert.deepEqual(preview.reasons, []);
    assert.equal((await w.review(draft, action, preview.consent)).held, true);
  }
  async function finish() {
    for (let i = 0; i < 200; i++) {
      if ((await w.next(draft)).status === 'covered') return;
    }
    assert.fail('Fixture did not finish');
  }
  return { who, port, state, draft, earlier, track, artist, entry, hold, finish, bytes, hash, dir, cycle: host.cycle };
}

function context(a, others = []) {
  const { who, entry, track, hash } = a;
  const reads = [];
  const base = {
    schemaVersion: 1,
    chainId: who.chainId,
    directoryAddress: who.directoryAddress,
    lastIndexedBlock: 202,
    lastIndexedBlockHash: at(202),
    chainHeadBlock: 204,
    indexedAt: stamp(start - 30000),
    reconciledAt: stamp(start - 60000),
    artists: [a, ...others].map(item => structuredClone(item.artist)),
    releases: [a, ...others].map(item => structuredClone(item.entry))
  };
  const view = { base, time: start, latest: block(210), finalized: block(207), catalogReads: 0 };
  const client = {
    ccipRead: false,
    getChainId: async () => who.chainId,
    getBlock: async ({ blockTag, blockNumber }) => (blockTag ? view[blockTag] : block(blockNumber === undefined ? 210 : Number(blockNumber))),
    readContract: async q => {
      const { functionName, address, blockHash, requireCanonical, args } = q;
      assert.equal(requireCanonical, true);
      assert.ok([at(207), at(210)].includes(blockHash));
      reads.push([blockHash, functionName]);
      if (functionName === 'runtimeOf') {
        assert.equal(address, who.directoryAddress);
        assert.deepEqual(args, [who.owner]);
        return who.runtime;
      }
      assert.equal(address, who.runtime);
      if (functionName === 'runtimeArtist') return who.owner;
      assert.equal(args[0], hash);
      if (functionName === 'musicRegIsRegistered') return true;
      if (functionName === 'musicRegGetTrack') return structuredClone(track);
      if (functionName === 'musicRoySplitCount') return 2n;
      if (functionName === 'musicRoySplitAt') {
        const r = entry.royaltySplits[Number(args[1])];
        return [r.recipient, r.bps];
      }
      assert.fail('Unexpected contract read');
    }
  };
  const ports = {
    session: a.port.session,
    registered: a.port.registered,
    client,
    confirmations: 2,
    clock: () => view.time,
    catalog: async () => {
      view.catalogReads++;
      const snapshot = catalogSnapshotSchema.parse(base);
      const progress = progressFor(snapshot, {
        ...snapshot,
        indexedAt: stamp(start - 12000),
        lastIndexedBlock: 208,
        lastIndexedBlockHash: at(208),
        chainHeadBlock: 210
      });
      return { content: structuredClone(base), progress, serverNow: start };
    }
  };
  const check = (input = a.draft) => confirmRecordingCatalog(a.dir, who, cap, input, ports);
  function alter(fn) {
    const read = client.readContract;
    client.readContract = async q => fn(q, await read(q));
  }
  return { ports, reads, base, view, check, alter };
}

test('storage, registration and active catalog listing are separate observations for each artist', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-recording-catalog-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const [a, b] = await Promise.all([recording(dir, '11'), recording(dir, '22', true)]);
  assert.equal(a.hash, b.hash);
  assert.notEqual(a.entry.audioRef, b.entry.audioRef);
  await Promise.all([a.hold(), b.hold()]);
  const pending = context(a);
  assert.equal((await pending.check()).status, 'unconfirmed');
  assert.equal(pending.reads.length, 0);
  await Promise.all([a.finish(), b.finish()]);
  const counters = async () => Promise.all([a, b].map(async x => [x.state.signed, x.state.actions.length, await x.bytes()]));
  const before = await counters();
  const both = () => context(a, [b]);
  await t.test('both owners can confirm the same master under different policies', async () => {
    const first = both(),
      second = context(b, [a]);
    const results = await Promise.all([first.check(), second.check()]);
    for (const result of results) assert.deepEqual(result, { status: 'listed', checkedAt: start });
    for (const { reads } of [first, second])
      for (const pin of [207, 210]) {
        const names = reads
          .filter(([id]) => id === at(pin))
          .map(([, name]) => name)
          .sort();
        assert.deepEqual(names, [
          'musicRegGetTrack',
          'musicRegIsRegistered',
          'musicRoySplitAt',
          'musicRoySplitAt',
          'musicRoySplitCount',
          'runtimeArtist',
          'runtimeOf'
        ]);
      }
  });
  await t.test('the installed viem client pins every generated ABI read on the wire', async () => {
    const c = both();
    const abi = [...musicRegistryAbi, ...artistDirectoryLookupAbi, ...runtimeArtistAbi, ...musicRoyaltiesAbi];
    const backend = c.ports.client;
    const methods = [];
    c.ports.client = createPublicClient({
      ccipRead: false,
      cacheTime: 0,
      transport: custom(
        {
          request: async ({ method, params }) => {
            methods.push(method);
            if (method === 'eth_chainId') return toHex(a.who.chainId);
            if (method === 'eth_getBlockByNumber') {
              const [tag] = params;
              const h = tag === 'finalized' || tag === 'latest' ? c.view[tag] : block(Number(tag));
              return { ...h, number: toHex(h.number), timestamp: toHex(h.timestamp), transactions: [] };
            }
            assert.equal(method, 'eth_call');
            const [{ data, to }, pin] = params;
            assert.equal(pin.requireCanonical, true);
            const { functionName, args } = decodeFunctionData({ abi, data });
            const result = await backend.readContract({
              address: to.toLowerCase(),
              functionName,
              args: args?.map(x => (typeof x === 'string' ? x.toLowerCase() : x)),
              ...pin
            });
            return encodeFunctionResult({ abi, functionName, result });
          }
        },
        { retryCount: 0 }
      )
    });
    const result = await c.check();
    assert.equal(methods.filter(m => m === 'eth_call').length, 14);
    assert.deepEqual(result, { status: 'listed', checkedAt: start });
  });
  await t.test('a confirmed registration waits for the correct catalog entry', async () => {
    const c = both();
    c.base.releases.shift();
    Object.assign(c.base.artists[0], { releaseCount: 0, activeReleaseCount: 0, latestReleaseBlock: 0 });
    assert.deepEqual(await c.check(), { status: 'waiting-for-catalog', checkedAt: start });
    c.alter(({ functionName }, value) => (functionName === 'musicRegIsRegistered' ? false : value));
    assert.equal((await c.check()).status, 'unconfirmed');
  });
  await t.test('the other artist, a stale draft and a replacement metadata block cannot supply proof', async () => {
    const c = both();
    assert.equal((await c.check(b.draft)).status, 'unconfirmed');
    assert.equal((await c.check({ ...a.draft, id: 'a'.repeat(64) })).status, 'unconfirmed');
    assert.equal((await c.check({ ...a.draft, block: () => ({ bytes: Buffer.from('{}') }) })).status, 'unconfirmed');
    assert.equal(c.reads.length, 0);
  });
  await t.test('missing, old, partial and cross-generation snapshots grant no confirmation', async () => {
    for (const mutate of [
      c => {
        c.base.excludedReleases = [{ id: 'omitted', reason: 'invalid' }];
      },
      c => {
        c.base.artists[0].releaseCount++;
      },
      c => {
        c.base.releases.push(c.base.releases[0]);
      },
      c => {
        c.base.directoryAddress = peer;
      },
      c => {
        c.base.releases[0].metadataRef = b.entry.metadataRef;
      },
      c => {
        c.base.releases[0].imageRef = b.entry.imageRef;
      },
      c => {
        c.base.releases[0].coverVariants = [b.entry.imageRef];
      },
      c => {
        c.base.releases[0].royaltySplits.reverse();
      },
      c => {
        c.base.releases[0].royaltySplits[0].recipient = b.who.owner;
      },
      c => {
        c.base.releases[0].registeredAtBlock--;
      },
      c => {
        c.base.releases[0].accessMode = 'free';
      },
      c => {
        c.base.releases[0].priceDot = '1000';
      },
      c => {
        c.base.releases[0].active = false;
        c.base.artists[0].activeReleaseCount = 0;
      },
      c => {
        c.base.lastIndexedBlockHash = at(5);
      },
      c => {
        c.base.reconciledAt = stamp(start - 307000);
        c.ports.pollMs = 1000;
      },
      c => {
        c.ports.pollMs = 60001;
      },
      c => {
        c.ports.confirmations = 1;
      },
      c => {
        c.ports.client.getChainId = async () => 1;
      },
      c => {
        c.view.latest = block(201);
      },
      c => {
        c.view.finalized.timestamp = BigInt(start / 1000 - 301);
      },
      c => {
        c.view.latest.timestamp = BigInt(start / 1000 + 1);
      },
      c => {
        c.view.latest.hash = c.view.finalized.hash;
      },
      c => {
        c.ports.catalog = async () => {
          throw Error('private database error');
        };
      },
      c => {
        const read = c.ports.catalog;
        c.ports.catalog = async () => {
          const row = await read();
          row.progress.revision = '0'.repeat(64);
          return row;
        };
      },
      c => {
        const read = c.ports.catalog;
        c.ports.catalog = async () => {
          const row = await read();
          row.content.releases[0].unrecognized = true;
          return row;
        };
      },
      c => {
        const read = c.ports.catalog;
        c.ports.catalog = async () => {
          const row = await read();
          row.progress.checkpoint.lastIndexedBlockHash = at(99);
          return row;
        };
      },
      c => {
        const read = c.ports.catalog;
        c.ports.catalog = async () => {
          const row = await read();
          row.progress.checkpoint.catchingUp = true;
          return row;
        };
      },
      c => {
        const read = c.ports.catalog;
        c.ports.catalog = async () => {
          const row = await read();
          row.serverNow = start + 300000;
          return row;
        };
      },
      c => {
        const read = c.ports.catalog;
        c.ports.catalog = async () => {
          c.view.time += 15001;
          return read();
        };
      }
    ]) {
      const c = both();
      mutate(c);
      assert.deepEqual(await c.check(), { status: 'unconfirmed' }, String(mutate));
    }
  });
  await t.test('reject inconsistent canonical reads and distinguish a settled change from an unknown', async () => {
    for (const [name, modify] of [
      ['runtimeOf', () => b.who.runtime],
      ['runtimeArtist', () => b.who.owner],
      ['musicRegIsRegistered', () => false],
      ['musicRegGetTrack', r => ({ ...r, artist: b.who.owner })],
      ['musicRegGetTrack', r => ({ ...r, registeredAtBlock: 300n })],
      ['musicRegGetTrack', r => ({ ...r, requiredPersonhood: 1 })],
      ['musicRegGetTrack', r => ({ ...r, active: false })],
      ['musicRegGetTrack', r => ({ ...r, metadataRef: b.entry.metadataRef })],
      ['musicRegGetTrack', r => ({ ...r, audioRef: b.entry.audioRef })],
      ['musicRegGetTrack', r => ({ ...r, imageRef: b.entry.imageRef })],
      ['musicRegGetTrack', r => ({ ...r, pricePlanck: 0n })],
      ['musicRoySplitCount', () => 17n],
      ['musicRoySplitAt', ([, bps]) => [b.who.owner, bps]]
    ]) {
      for (const pin of [207, 210]) {
        const c = both();
        c.alter((q, value) => (q.functionName === name && q.blockHash === at(pin) ? modify(value) : value));
        assert.deepEqual(await c.check(), { status: 'unconfirmed' }, name + ' ' + pin);
      }
    }
    for (const patch of [
      { requiredPersonhood: 1 },
      { audioRef: 'dotify:enc:v3:key-v2:ipfs://other' },
      { metadataRef: 'ipfs://changed/release.json' },
      { imageRef: 'ipfs://cover' },
      { active: false },
      { pricePlanck: 2n * 10n ** 18n },
      { title: 'Another title' }
    ]) {
      const c = both();
      c.alter(({ functionName }, value) => (functionName === 'musicRegGetTrack' ? { ...value, ...patch } : value));
      assert.deepEqual(await c.check(), { status: 'review', checkedAt: start });
    }
    const c = context(b, [a]);
    c.alter(({ functionName }, value) => (functionName === 'musicRegGetTrack' ? { ...value, requiredPersonhood: 1 } : value));
    assert.deepEqual(await c.check(), { status: 'review', checkedAt: start });
  });
  await t.test('require a trusted client with offchain lookup disabled before private reads', async () => {
    for (const option of [undefined, {}, true]) {
      const c = both();
      c.ports.client.ccipRead = option;
      assert.deepEqual(await c.check(), { status: 'unconfirmed' });
      assert.equal(c.reads.length + c.view.catalogReads, 0);
    }
  });
  await t.test('abort at finality, reject a stale session and release a stalled check', async () => {
    const c = both(),
      controller = new AbortController();
    c.ports.session = controller.signal;
    const heads = [];
    c.ports.client.getBlock = async ({ blockTag }) => {
      heads.push(blockTag);
      controller.abort();
      return block(207);
    };
    assert.deepEqual(await c.check(), { status: 'unconfirmed' });
    assert.deepEqual(heads, ['finalized']);
    const changed = both();
    let count = 0;
    changed.ports.registered = async () => (++count === 1 ? a.who : b.who);
    assert.deepEqual(await changed.check(), { status: 'unconfirmed' });
    const stalled = both(),
      owner = new AbortController();
    stalled.ports.session = owner.signal;
    stalled.ports.catalog = async () => {
      queueMicrotask(() => owner.abort());
      return new Promise(() => {});
    };
    assert.deepEqual(await stalled.check(), { status: 'unconfirmed' });
    assert.equal(stalled.reads.length, 0);
    assert.equal((await both().check()).status, 'listed');
  });
  await t.test('a database read receives only the deployment and waits outside the account lock', async () => {
    const c = both(),
      read = c.ports.catalog;
    c.ports.catalog = async (signal, scope) => {
      signal.throwIfAborted();
      assert.deepEqual(scope, { chainId: a.who.chainId, directoryAddress: a.who.directoryAddress });
      assert.equal((await context(a).check()).status, 'listed');
      return read();
    };
    assert.deepEqual(await c.check(), { status: 'listed', checkedAt: start });
  });
  await t.test('a signer, multicall, invalid time or a late session switch cannot confirm', async () => {
    for (const option of [{ account: { address: peer } }, { batch: { multicall: true } }]) {
      const c = both();
      Object.assign(c.ports.client, option);
      assert.deepEqual(await c.check(), { status: 'unconfirmed' });
      assert.equal(c.reads.length + c.view.catalogReads, 0);
    }
    const reversed = both();
    let n = 0;
    reversed.ports.clock = () => start + (++n === 2 ? 10 : 1);
    assert.deepEqual(await reversed.check(), { status: 'unconfirmed' });
    const interrupted = both(),
      owner = new AbortController();
    interrupted.ports.session = owner.signal;
    let lookups = 0;
    interrupted.ports.registered = async () => {
      if (++lookups === 2) owner.abort();
      return a.who;
    };
    assert.deepEqual(await interrupted.check(), { status: 'unconfirmed' });
    assert.equal(lookups, 2);
  });
  assert.deepEqual(await counters(), before);
});

for (const [runtime, access, price, expected] of [
  ['77', 'classic', '.5', 'listed'],
  ['88', 'classic', ' 1. ', 'listed'],
  ['aa', 'classic', '0.5000000000000000000', 'unconfirmed'],
  ['33', 'classic', '0', 'unconfirmed'],
  ['44', 'classic', '0.00000000001', 'unconfirmed'],
  ['56', 'subscription', '0.5', 'listed'],
  ['55', 'subscription', '0', 'listed'],
  ['66', 'free', '0', 'listed']
])
  test('catalog confirmation for ' + access + ' at ' + price, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'dotify-recording-price-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const a = await recording(dir, runtime, false, access, price);
    if (expected === 'unconfirmed') {
      const before = await a.bytes();
      await assert.rejects(a.hold(), /registration terms/);
      assert.equal(a.state.signed, 0);
      assert.equal(a.state.receipts.size, 0);
      assert.equal(await a.bytes(), before);
    } else {
      await a.hold();
      await a.finish();
    }
    const c = context(a);
    assert.equal((await c.check()).status, expected);
    if (expected === 'unconfirmed') assert.equal(c.reads.length + c.view.catalogReads, 0);
  });

test('a concurrent stop invalidates an otherwise matching catalog reply', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-recording-stop-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const a = await recording(dir, 'bb');
  await a.hold();
  await a.finish();
  a.cycle();
  const c = context(a);
  const read = c.ports.catalog;
  let held = false;
  c.ports.catalog = async () => {
    const snapshot = await read();
    await a.hold({ kind: 'stop' });
    held = true;
    return snapshot;
  };
  assert.deepEqual(await c.check(), { status: 'unconfirmed' });
  assert.equal(held, true);
});

test('rejects unusable Studio terms before the first reservation, grant observation or signature', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-recording-terms-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const host = artistHost(dir, 'ab');
  await host.init();
  const { scope, files, key, release, master } = await makeDraft(dir, host.who);
  t.after(() => {
    key.fill(0);
    master.fill(0);
  });
  const original = structuredClone(release);
  const observe = t.mock.fn(host.port.observe);
  const w = host.writer({ ...host.port, observe });
  const file = join(configuration(dir, host.who, cap).directory, 'recordings.json');
  const before = await readFile(file);
  const invalid = [
    m => (m.track.description = '  '),
    m => (m.track.artistName = '  '),
    m => (m.track.title = '  '),
    m => (m.track.title = 'Lost\ud800'),
    m => (m.track.title = 'First\u0000second'),
    m => (m.track.title = '\ufeffTitle'),
    m => (m.track.artistName = ' Artist '),
    m => (m.track.description = 'Note\n'),
    m => (m.track.zone = 'Unknown'),
    m => (m.track.requiredPersonhood = 'DIM1'),
    m => {
      m.track.accessMode = 'human-free';
      m.track.priceDot = '0';
      m.settlement.pricePlanck = '0';
    },
    m => (m.track.accessMode = 'free'),
    m => (m.track.priceDot = '1.1'),
    m => (m.settlement.pricePlanck = '0' + m.settlement.pricePlanck),
    m => {
      m.track.priceDot = '4' + '0'.repeat(20);
      m.settlement.pricePlanck = parseEther(m.track.priceDot).toString();
    },
    m => (m.royalties = []),
    m => (m.royalties[0].recipient = host.who.runtime),
    m => (m.royalties[0].recipient = '0x' + '00'.repeat(20)),
    m => (m.settlement.royaltyBps = 9000),
    m => {
      m.royalties[0].bps = 0;
      m.settlement.royaltyBps = 0;
    },
    m => {
      m.royalties = Array.from({ length: 17 }, () => ({ recipient: peer, bps: 1 }));
      m.settlement.royaltyBps = 17;
    }
  ];
  for (const change of invalid) {
    const bad = structuredClone(original);
    change(bad);
    const metadata = [{ path: 'release.json', bytes: Buffer.from(JSON.stringify(bad)) }];
    const draft = await prepareRecording(scope, { ...files, metadata }, key, signal());
    await assert.rejects(w.review(draft, choice), /registration terms/);
    await assert.rejects(w.review({ ...draft, canRegister: true }, choice), /prepared recording/);
    await assert.rejects(w.review(draft, { kind: 'other', months: 6 }), /recording action/);
    await assert.rejects(w.review(draft, { ...choice, months: 12 }, '00'.repeat(32)), /registration terms/);
  }
  assert.equal(observe.mock.callCount(), 0);
  assert.equal(host.state.signed, 0);
  assert.equal(host.state.receipts.size, 0);
  assert.deepEqual(await readFile(file), before);
});

test('an earlier draft with invalid terms can reconcile an existing store and withdraw without another upload', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-recording-earlier-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const host = artistHost(dir, 'bc');
  await host.init();
  const { scope, files, key, master, draft, release } = await makeDraft(dir, host.who);
  t.after(() => {
    key.fill(0);
    master.fill(0);
  });
  const w = host.writer();
  const preview = await w.review(draft, choice);
  await w.review(draft, choice, preview.consent);
  host.state.disconnect = true;
  assert.equal((await w.next(draft)).status, 'reconcile');
  host.state.disconnect = false;

  // Model an older journal that accepted a mismatch in the still-unsent
  // metadata. Keep the actual first audio store and its receipt unchanged.
  release.track.priceDot = '2';
  const earlier = await prepareRecording(scope, { ...files, metadata: [{ path: 'release.json', bytes: Buffer.from(JSON.stringify(release)) }] }, key, signal());
  assert.equal(earlier.refs.audio, draft.refs.audio);
  assert.notEqual(earlier.refs.metadata, draft.refs.metadata);
  assert.equal(host.state.actions.length, 1);
  assert.equal(host.state.actions[0].op, 'store');
  assert.ok(
    earlier
      .sources()
      .find(s => s.kind === 'audio')
      .blocks.some(b => b.cid === host.state.actions[0].cid)
  );
  await exclusive(
    configuration(dir, host.who, cap),
    () => host.state.clock,
    async (state, persist) => {
      assert.ok(state.open.pending);
      state.open.id = earlier.id;
      await persist();
    }
  );

  const resumed = host.writer();
  assert.equal((await resumed.resume(earlier)).reconciling, true);
  assert.equal((await resumed.next(earlier)).completed, 1);
  await assert.rejects(resumed.next(earlier), /registration terms/);
  await assert.rejects(resumed.resume(earlier), /registration terms/);
  const cancel = await resumed.withdraw(earlier);
  await resumed.withdraw(earlier, cancel.consent);
  assert.equal((await resumed.next(earlier)).status, 'withdrawn');
  assert.equal(host.state.signed, 1);
  assert.equal(host.state.actions.length, 1);
});

test('a completed legacy reservation cannot confirm altered terms or a copied preparation', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-recording-legacy-terms-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const a = await recording(dir, 'de', false, 'classic', '1', true);
  const config = configuration(dir, a.who, cap);
  const clock = () => a.state.clock;
  await a.hold();
  await a.finish();
  const c = context(a);
  assert.deepEqual(await c.check({ ...a.draft }), { status: 'unconfirmed' });
  assert.equal(c.reads.length, 0);

  // Simulate the receipt an older writer could commit for the same audio
  // with an unrepresentable price. Verify the journal really matches it.
  await exclusive(config, clock, async (state, persist) => {
    Object.assign(state.tracks[0], { id: a.earlier.id, sources: a.earlier.sources() });
    await persist();
  });
  const receipt = await committedRecording(config, a.earlier, clock);
  const scope = a.earlier.scope;
  const previous = fingerprint([scope.chainId, scope.runtimeAddress, scope.contentHash, scope.keyVersion, JSON.stringify(a.earlier.sources())]);
  assert.equal(receipt.id, previous);
  assert.equal(recordingIdentity(scope, receipt.sources), previous);
  assert.equal(receipt.id, a.earlier.id);
  const before = await a.bytes();
  assert.deepEqual(await c.check(a.earlier), { status: 'unconfirmed' });
  assert.equal(c.reads.length, 0);
  assert.equal(c.view.catalogReads, 0);
  assert.equal(await a.bytes(), before);
});
