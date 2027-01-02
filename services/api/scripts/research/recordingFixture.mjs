// Isolated hosts. The PAPI transaction creator constructs and signs a real
// V4 envelope with a disposable key. Nothing leaves the process.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { CID } from 'multiformats/cid';
import { of } from 'rxjs';
import { AccountId, compactNumber } from '@polkadot-api/substrate-bindings';
import { blake2b } from '@noble/hashes/blake2';
import { getPublicKey, secretFromSeed, sign } from '@scure/sr25519';
import { getTxCreator } from 'polkadot-api/tx-creator';
import { createResponsiveCover } from '../../src/services/coverVariants.ts';
import { encodeStreamingRelease } from '../../src/services/streamingEncoder.ts';
import { initializeStreamingNonceLedger, StreamingNonceLedger } from '../../src/services/streamingNonces.ts';
import { BULLETIN_MEDIA_GENESIS as genesis } from '../../src/services/bulletinHttpReader.ts';
import { buildBulletinMediaGraph } from '../../src/services/bulletinGraph.ts';
import { measurePublicAssetGraph } from '../../src/services/bulletinPublicAssets.ts';
import { bulletinBytes, bulletinHex, createBulletinCodecs } from '../../src/services/bulletinReceipt.ts';
import { deriveProductAccountH160 } from '../../src/services/signatures.ts';
import { protocol, txDigest } from '../../src/services/artistPublication/protocol.ts';
import { digestOf, prepareRecording } from '../../src/services/artistPublication/recording.ts';
import { artistWriter } from '../../src/services/artistPublication/writer.ts';
import { initializeRecordings } from '../../src/services/artistPublication/ledger.ts';
export const metadata = Uint8Array.from(
  readFileSync(new URL('../../../../research/bulletin-prototype/fixtures/bulletin-devnet-2005005-v16.scale', import.meta.url))
);
export const wire = protocol(metadata);
export const codecs = createBulletinCodecs(metadata);
export const cap = {
  maxBytes: 48 * 1024 * 1024,
  maxBlocks: 200,
  minimumLifetimeBlocks: 80,
  maxTracks: 4,
  serviceAccounts: [AccountId(42).dec(new Uint8Array(32).fill(91))]
};
export const start = Date.UTC(2026, 7, 31);
// Stress fixture only. Much shorter retention and a much larger, longer
// authorization than the public account used for the disposable Host trial.
export const grantLimit = Object.freeze({ expiresAt: 10_000_000, operations: 1_000_000, bytes: 40_000_000_000 });
export const at = n => (n === 0 ? genesis : '0x' + n.toString(16).padStart(64, '0'));
export const sum = list => list.reduce((n, x) => n + x.bytes, 0);
const signal = new AbortController().signal;
const binary = process.env.DOTIFY_TEST_FFMPEG;
assert.ok(binary, 'Pass the reviewed FFmpeg binary through DOTIFY_TEST_FFMPEG');
export function testNoise(seed, durationSeconds = 9) {
  const frames = 48000 * durationSeconds;
  const data = Buffer.alloc(44 + frames * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(data.length - 8, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(48000, 24);
  data.writeUInt32LE(96000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data.writeInt16LE((seed >>> 21) - 1024, 44 + i * 2);
  }
  return data;
}
// The return-from-capacity rehearsal starts before encoding. Reuse the
// unsigned source itself to count real FFmpeg calls through a restart.
export async function recordingInput(artist, seed = 1, durationSeconds = 9) {
  const master = testNoise(seed, durationSeconds);
  const scope = { chainId: artist.chainId, runtimeAddress: artist.runtime, contentHash: txDigest(master), keyVersion: 'dotify-content-key-v3' };
  const image = await sharp({ create: { width: 720, height: 720, channels: 3, background: { r: 11, g: 28, b: artist.runtime.endsWith('11') ? 35 : 61 } } })
    .png()
    .toBuffer();
  const cover = (await createResponsiveCover(image, 'png')).files;
  const details = {
    schema: 'dotify.track.v2',
    createdAt: '2026-08-31T00:00:00.000Z',
    track: {
      contentHash: scope.contentHash,
      title: 'Test noise ' + seed,
      artistName: 'Synthetic',
      description: 'Generated test audio',
      durationSeconds,
      accessMode: 'classic',
      priceDot: '1',
      requiredPersonhood: 'None',
      zone: 'Studio'
    },
    editorial: {
      releaseKind: 'single',
      projectTitle: '',
      version: '',
      releaseDate: '',
      genres: [],
      languages: [],
      credits: [],
      label: '',
      productionLocation: '',
      explicitContent: false,
      isrc: '',
      copyrightNotice: '',
      masterNotice: ''
    },
    royalties: [{ recipient: artist.owner ?? '0x' + '22'.repeat(20), bps: 10000 }],
    settlement: { target: 'evm', royaltyBps: 10000, pricePlanck: '1000000000000000000' }
  };
  return { master, scope, cover, details };
}
export async function makeDraft(dir, artist, seed = 1, durationSeconds = 9) {
  const key = randomBytes(32);
  const {
    master,
    scope,
    cover,
    details: { schema, createdAt, ...rest }
  } = await recordingInput(artist, seed, durationSeconds);
  const ledgerDir = join(dir, randomBytes(12).toString('hex'));
  await initializeStreamingNonceLedger(ledgerDir);
  const encoded = await encodeStreamingRelease({ master, key, scope, ledger: new StreamingNonceLedger(ledgerDir), ffmpegPath: binary, signal });
  const audio = encoded.files.map(f => ({ path: f.name, bytes: f.bytes }));
  const coverGraph = await measurePublicAssetGraph(cover, 'cover', scope, signal);
  const root = (await buildBulletinMediaGraph(audio, signal)).root;
  const release = {
    schema,
    createdAt,
    assets: {
      audioCID: 'dotify:enc:v3:key-v3:ipfs://' + root,
      coverCID: 'ipfs://' + coverGraph.root + '/cover/640.webp',
      encrypted: true,
      keyVersion: scope.keyVersion
    },
    ...rest
  };
  const files = { audio, cover, metadata: [{ path: 'release.json', bytes: Buffer.from(JSON.stringify(release)) }] };
  const draft = await prepareRecording(scope, files, key, signal);
  return { draft, files, scope, key, master, release, root };
}

function event(pallet, type, value) {
  return { phase: { type: 'ApplyExtrinsic', value: 0 }, event: { type: pallet, value: { type, value } }, topics: [] };
}
const info = { weight: { ref_time: 0n, proof_size: 0n }, class: { type: 'Normal' }, pays_fee: { type: 'No' } };
function emit(op, cid, who) {
  const content_hash = digestOf(cid);
  const targeted =
    op === 'store'
      ? event('TransactionStorage', 'Stored', { index: 0, content_hash, cid: Uint8Array.from(CID.parse(cid).bytes) })
      : event('DataRenewal', op === 'enable' ? 'RenewalEnabled' : 'AutoRenewalDisabled', { who, content_hash, recurring: true });
  return codecs.builder.buildStorage('System', 'Events').value.enc([targeted, event('System', 'ExtrinsicSuccess', { dispatch_info: info })]);
}
// A rehearsal can use the same disposable Product identity for wallet
// approvals before and after the writer session.
export function artistHost(dir, runtime = '11', secret = secretFromSeed(randomBytes(32))) {
  const pub = getPublicKey(secret);
  const signer = getTxCreator(pub, 'Sr25519', b => sign(secret, b));
  const owner = deriveProductAccountH160(pub);
  const account = AccountId(42).dec(pub);
  const who = { genesis, account, runtime: '0x' + runtime.repeat(20), chainId: 420420417, directoryAddress: '0x' + 'ef'.repeat(20), owner };
  const state = {
    clock: start,
    head: 2048,
    nonce: 66,
    registered: who,
    refuse: null,
    tip: 0n,
    disconnect: false,
    grant: {
      expiresAt: grantLimit.expiresAt,
      remainingTransactions: grantLimit.operations,
      remainingStoreBytes: String(grantLimit.bytes),
      remainingRenewBytes: String(grantLimit.bytes)
    },
    retention: 1024,
    chain: 1000000000n,
    blocks: new Map(),
    receipts: new Map(),
    signed: 0,
    actions: [],
    corrupt: false
  };
  // Keep the paid post-state of each enable separate from the moving tip.
  const prepayments = new Map();
  let last;
  const clock = () => state.clock;
  function consume(field, bytes) {
    const grant = state.grant;
    assert.ok(grant && grant.expiresAt > state.head && grant.remainingTransactions > 0 && BigInt(grant[field]) >= bytes);
    grant[field] = String(BigInt(grant[field]) - BigInt(bytes));
    grant.remainingTransactions--;
  }
  const port = {
    session: new AbortController().signal,
    registered: async () => state.registered,
    finalizedHead: async () => at(state.head),
    observeAt: async (plan, { at, height }) => {
      const saved = prepayments.get(at);
      assert.ok(saved && saved.head === height && plan.identity.account === account);
      assert.deepEqual(
        plan.sources.flatMap(s => s.blocks),
        [{ cid: saved.blocks[0].cid, bytes: saved.blocks[0].bytes }]
      );
      return structuredClone(saved);
    },
    observe: async plan => {
      const all = new Map(plan.sources.flatMap(s => s.blocks.map(b => [b.cid, b])));
      assert.equal(plan.identity.account, account);
      const blocks = [...all].map(([cid, part]) => {
        const current = state.blocks.get(cid);
        if (!current) return { ...part, state: 'missing', expiresAt: null, renewal: 'not-retained', registration: null, absenceConfirmed: true };
        const { registration, expiresAt, data } = current;
        return {
          cid,
          state: expiresAt <= state.head ? 'expired' : 'retained',
          expiresAt,
          bytes: data.length,
          registration,
          absenceConfirmed: !registration,
          renewal: expiresAt <= state.head ? 'not-retained' : registration ? 'registered' : 'eligible'
        };
      });
      return structuredClone({
        blocks,
        genesis,
        renewalAccount: account,
        head: state.head,
        blockHash: at(state.head),
        nonce: state.nonce,
        retention: state.retention,
        authorization: state.grant,
        grantAbsent: !state.grant,
        remainingChainRenewBytes: String(state.chain)
      });
    },
    wallet: async r => {
      if (state.refuse) return state.refuse;
      last = r;
      state.signed++;
      const payload = {
        version: 1,
        signer: account,
        callData: bulletinHex(r.call),
        context: { metadata, genesisHash: genesis },
        extensions: [{ id: 'CheckNonce', extra: bulletinHex(compactNumber.enc(r.nonce)), additionalSigned: '0x' }]
      };
      const opts = { tip: state.tip, mortality: { mortal: true, period: 64, at: { number: r.head, hash: r.blockHash } } };
      const hex = await signer(payload, opts, { hasher: bytes => of(blake2b(bytes, { dkLen: 32 })) }, false);
      return bulletinBytes(hex, 524544);
    },
    broadcast: async body => {
      const { cid, op } = last;
      const tx = wire.checkSigned(last, body);
      assert.ok(!state.receipts.has(tx) && last.nonce === state.nonce);
      const record = state.blocks.get(cid);
      if (op === 'store') {
        assert.equal(record, undefined);
        const data = codecs.decodeSigned(body).call.value.value.data;
        consume('remainingStoreBytes', data.length);
        state.blocks.set(cid, { data, expiresAt: state.head + 1 + state.retention, registration: null });
      } else if (op === 'enable') {
        assert.equal(record.registration, null);
        consume('remainingRenewBytes', record.data.length);
        state.chain -= BigInt(record.data.length);
        record.registration = { own: true, recurring: true, paid: true };
      } else {
        assert.ok(record.registration?.own && !record.registration.paid);
        record.registration = null;
      }
      state.head++;
      state.nonce++;
      state.actions.push({ cid, op });
      state.receipts.set(tx, { at: at(state.head), height: state.head, index: 0, events: emit(op, cid, account), encoded: body });
      if (op === 'enable') {
        const view = await port.observe({ identity: { account }, sources: [{ blocks: [{ cid, bytes: record.data.length }] }] });
        prepayments.set(view.blockHash, view);
      }
      if (state.disconnect) throw new Error('Lost acknowledgement');
    },
    finalized: async tx => state.receipts.get(tx) ?? null,
    read: async cid => (state.corrupt ? new Uint8Array(6) : state.blocks.get(cid).data)
  };
  function cycle() {
    // The pinned runtime sweeps the obsolete block at period + 1.
    const interval = state.retention + 1;
    state.head += interval;
    for (const entry of state.blocks.values())
      if (entry.registration) {
        if (entry.registration.paid) entry.registration.paid = false;
        else consume('remainingRenewBytes', entry.data.length);
        entry.expiresAt += interval;
      }
  }
  return {
    who,
    port,
    state,
    cycle,
    init: () => initializeRecordings(dir, who, cap),
    wire,
    writer: (adapter = port, protocol = wire) => artistWriter(dir, who, cap, protocol, adapter, clock)
  };
}
