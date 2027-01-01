// Rehearse a private, local copy from original in-memory custody files.
// Only the publication fixture has a simulated peer. The backup has none.
import assert from 'node:assert/strict';
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, mkdir, realpath, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { artistHost, cap, makeDraft } from './recordingFixture.mjs';
import { archiveCompletedRecording } from '../../src/services/artistPublication/localBackup.ts';
import { configuration } from '../../src/services/artistPublication/ledger.ts';
import { assertPrepared, recordingIdentity } from '../../src/services/artistPublication/recording.ts';
import { checkBulletinTrackBackup } from '../../src/services/bulletinTrackBackup.ts';
import { checkpointHash } from '../../src/services/bulletinCheckpointFiles.ts';

const signal = new AbortController().signal;
async function setup(t) {
  const parent = await mkdtemp(join(await realpath(tmpdir()), 'dotify-local-backup-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, 'artist');
  await mkdir(root, { mode: 0o700 });
  const host = artistHost(root);
  await host.init();
  const writer = host.writer();
  const { who: artist, state } = host;
  const config = configuration(root, artist, cap);
  const journal = join(config.directory, 'recordings.json');
  const draftOf = async seed => {
    const { master, key, draft } = await makeDraft(root, artist, seed);
    key.fill(0);
    master.fill(0);
    return draft;
  };
  const draft = await draftOf(1);
  const input = { root, artist, bounds: cap, draft, destination: join(parent, 'recovery'), signal };
  const clock = () => state.clock;
  const review = async d => {
    const choice = { kind: 'publish', months: 6 };
    const { consent } = await writer.review(d, choice);
    assert.ok((await writer.review(d, choice, consent)).held);
  };
  const finish = async d => {
    for (let i = 0; i < 2 * cap.maxBlocks + 1; i++) {
      const result = await writer.next(d);
      if (result.status === 'covered') return;
      assert.equal(result.status, 'confirmed');
    }
    assert.fail('Unexpected simulated publication length');
  };
  return { input, config, journal, clock, state, review, finish, draftOf, parent };
}

test('reopened sources remain bound to the exact recording prepared inside custody', async t => {
  const {
    input: { draft },
    review,
    finish,
    journal
  } = await setup(t);
  assertPrepared(draft);
  const { chainId, runtimeAddress, contentHash, keyVersion } = draft.scope;
  assert.equal(draft.id, checkpointHash(JSON.stringify([chainId, runtimeAddress, contentHash, keyVersion, JSON.stringify(draft.sources())])));
  assert.throws(() => assertPrepared({ ...draft }));
  await review(draft);
  await finish(draft);
  const track = JSON.parse(await readFile(journal, 'utf8')).tracks[0];
  assert.deepEqual(track.sources, draft.sources());
  assert.equal(recordingIdentity(draft.scope, track.sources), draft.id);
});

const blocked = error => {
  assert.equal(error.message, 'Could not back up this recording');
  assert.equal(error.cause, undefined);
  return true;
};
const absent = async file => assert.rejects(stat(file), { code: 'ENOENT' });
const digest = async file => checkpointHash(await readFile(file));

test('save only the completed title, including shared artwork, after losing the simulated store', async t => {
  const { input, config, journal, clock, state, review, finish, draftOf, parent } = await setup(t);
  const { draft, destination, root } = input;
  const capture = (args = input) => archiveCompletedRecording(args, clock);
  await assert.rejects(capture(), blocked);
  await review(draft);
  await assert.rejects(capture(), blocked);
  await absent(destination);
  await finish(draft);
  const alternate = await draftOf(1);
  assert.equal(alternate.scope.contentHash, draft.scope.contentHash);
  assert.notEqual(alternate.id, draft.id);
  await assert.rejects(capture({ ...input, draft: alternate }), blocked);
  const sibling = await draftOf(2);
  assert.equal(draft.refs.cover, sibling.refs.cover);
  await review(sibling);
  await assert.rejects(capture(), blocked);
  await finish(sibling);
  const before = await readFile(journal);
  state.blocks.clear();
  state.receipts.clear();
  const signed = state.signed;
  const denied = {
    ...draft,
    block() {
      assert.fail('must never read the copy');
    }
  };
  for (const override of [
    { draft: denied },
    { artist: { ...input.artist, runtime: '0x' + 'aa'.repeat(20) } },
    { bounds: { ...cap, maxBlocks: cap.maxBlocks + 1 } },
    { signal: AbortSignal.abort(new Error('private reason')) },
    { destination: join(root, 'backup') },
    { destination: join(config.directory, 'backup') },
    { destination: destination + '/../recovery' }
  ])
    await assert.rejects(capture({ ...input, ...override }), blocked);
  await absent(destination);
  await absent(join(root, 'backup'));
  await absent(join(config.directory, 'backup'));
  const alias = join(parent, 'alias');
  await symlink(parent, alias);
  await assert.rejects(capture({ ...input, destination: join(alias, 'through-alias') }), blocked);
  await absent(join(parent, 'through-alias'));

  const result = await capture();
  assert.equal(state.signed, signed);
  assert.ok(before.equals(await readFile(journal)));
  assert.deepEqual(result.approved, { binding: config.binding, id: draft.id, content: draft.scope.contentHash, sources: draft.sources() });
  assert.equal(result.keyVersion, draft.scope.keyVersion);
  const descriptor = join(destination, 'recovery.json');
  const raw = await readFile(descriptor, 'utf8');
  assert.equal(checkpointHash(Buffer.from(raw)), result.descriptorSha256);
  const stored = JSON.parse(raw);
  assert.equal(stored.schema, 'dotify.bulletin.track-backup.v1');
  assert.deepEqual(stored.archives.map(a => a.kind).sort(), ['audio', 'cover', 'metadata']);
  assert.equal(stored.hash, draft.scope.contentHash);
  assert.equal(stored.runtimeAddress, input.artist.runtime);
  const planBytes = await readFile(stored.planFile);
  const plan = JSON.parse(planBytes);
  assert.equal(stored.planFile, join(destination, 'plan.json'));
  assert.equal(checkpointHash(planBytes), result.planSha256);
  assert.equal(stored.expectedPlanSha256, result.planSha256);
  assert.deepEqual(plan.sources, draft.sources());
  assert.equal(plan.identity.account, input.artist.account);
  assert.ok(!raw.includes(sibling.scope.contentHash) && !planBytes.includes(sibling.scope.contentHash));
  assert.ok(!raw.includes(result.approved.binding));
  for (const item of stored.archives) {
    assert.equal(item.directory, join(destination, item.kind));
    assert.equal(item.manifestSha256, result.manifests[item.kind]);
    assert.equal(await digest(join(item.directory, 'archive.json')), item.manifestSha256);
  }
  assert.deepEqual((await readdir(destination)).sort(), ['audio', 'cover', 'metadata', 'plan.json', 'recovery.json']);
  for (const p of ['', ...(await readdir(destination, { recursive: true }))]) {
    const item = await stat(join(destination, p));
    assert.equal(item.mode & 0o777, item.isDirectory() ? 0o700 : 0o600);
    if (item.isFile()) assert.equal(item.nlink, 1);
  }
  await assert.rejects(capture(), blocked);
  assert.equal(await digest(descriptor), result.descriptorSha256);
  // Only test custody is discarded. The independent graph remains readable
  // with no keys, signer, original files or simulated network.
  await rm(root, { recursive: true });
  assert.deepEqual(await checkBulletinTrackBackup(descriptor, signal), result.counts);
  assert.ok(result.counts.audioBlocks > 0 && result.counts.coverBlocks > 0 && result.counts.metadataBlocks > 0);
});

test('publish only while the original approval and the private copy still agree', async t => {
  const { input, config, journal, clock, state, review, finish, parent } = await setup(t);
  await review(input.draft);
  await finish(input.draft);
  const signed = state.signed;
  const before = await readFile(journal);
  const initial = await archiveCompletedRecording(input, clock);
  const original = join(input.destination, 'recovery.json');
  const redirect = await readFile(original);
  for (const [name, modify] of [
    ['cancel', (_dir, controller) => controller.abort('private')],
    ['competing completion', dir => writeFileSync(join(dir, 'recovery.json'), 'occupied', { mode: 0o600, flag: 'wx' })],
    ['replace descriptor', dir => writeFileSync(join(dir, 'recovery.pending'), redirect)],
    ['alter plan', dir => appendFileSync(join(dir, 'plan.json'), ' ')],
    ['alter manifest', dir => appendFileSync(join(dir, 'cover', 'archive.json'), ' ')],
    [
      'alter block',
      dir => {
        const path = join(dir, 'audio', 'objects');
        const file = join(path, readdirSync(path)[0]);
        const data = readFileSync(file);
        data[0] ^= 1;
        writeFileSync(file, data);
      }
    ],
    ['unexpected file', dir => writeFileSync(join(dir, 'other.json'), 'unrelated', { mode: 0o600 })]
  ]) {
    await t.test(name, async () => {
      const destination = join(parent, name);
      const controller = new AbortController();
      let reads = 0;
      let modified = false;
      await assert.rejects(
        archiveCompletedRecording({ ...input, destination, signal: controller.signal }, () => {
          if (++reads === 2) {
            modify(destination, controller);
            modified = true;
          }
          return clock();
        }),
        blocked
      );
      assert.equal(modified, true);
      if (name === 'competing completion') assert.equal(await readFile(join(destination, 'recovery.json'), 'utf8'), 'occupied');
      else await absent(join(destination, 'recovery.json'));
      await absent(join(config.directory, 'publisher.lock'));
      await assert.rejects(archiveCompletedRecording({ ...input, destination }, clock), blocked);
    });
  }
  await t.test('a changed receipt between locks invalidates the first snapshot', async () => {
    const destination = join(parent, 'changed');
    let reads = 0;
    try {
      await assert.rejects(
        archiveCompletedRecording({ ...input, destination }, () => {
          if (++reads === 1) {
            // Simulate the next journal snapshot by replacing the file after the first read.
            const entry = JSON.parse(before);
            entry.tracks[0].receipts = '12'.repeat(32);
            writeFileSync(journal, JSON.stringify(entry));
          }
          return clock();
        }),
        blocked
      );
      assert.equal(reads, 2);
      await absent(join(destination, 'recovery.json'));
      await absent(join(config.directory, 'publisher.lock'));
    } finally {
      await writeFile(journal, before);
    }
  });
  const clean = await archiveCompletedRecording({ ...input, destination: join(parent, 'fresh') }, clock);
  assert.deepEqual(clean.approved, initial.approved);
  assert.deepEqual(clean.counts, initial.counts);
  assert.equal(clean.planSha256, initial.planSha256);
  assert.ok(before.equals(await readFile(journal)));
  assert.equal(state.signed, signed);
  for (const owner of [input.destination, join(input.destination, 'metadata'), join(input.destination, 'audio', 'objects')]) {
    await t.test('reject nesting under ' + owner.slice(parent.length + 1), async () => {
      await assert.rejects(archiveCompletedRecording({ ...input, destination: join(owner, 'second') }, clock), blocked);
      await absent(join(owner, 'second'));
    });
  }
  assert.deepEqual(await checkBulletinTrackBackup(original, signal), initial.counts);
});
