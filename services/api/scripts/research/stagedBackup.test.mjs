// One private, synthetic recording. Only the fixture's writer signs or
// contacts its in-memory store. Backups receive the identity reader alone.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { artistHost, cap, recordingInput } from './recordingFixture.mjs';
import { discardDraft } from '../../src/services/artistPublication/draftFiles.ts';
import { recoverArchivedRecording } from '../../src/services/artistPublication/recordingArchive.ts';
import { artistPreparation } from '../../src/services/artistPublication/draftPreparation.ts';
import { configuration, exclusive } from '../../src/services/artistPublication/ledger.ts';
import { archiveStagedRecording } from '../../src/services/artistPublication/localBackup.ts';
import { checkpointHash } from '../../src/services/bulletinCheckpointFiles.ts';
import { checkBulletinTrackBackup } from '../../src/services/bulletinTrackBackup.ts';
import { initializeStreamingNonceLedger } from '../../src/services/streamingNonces.ts';
import { transcodeStreamingAudio } from '../../src/services/streamingTranscoder.ts';

const absent = file => assert.rejects(stat(file), { code: 'ENOENT' });
const denied = error => {
  assert.equal(error.message, 'Could not back up this recording');
  assert.equal(error.cause, undefined);
  assert.equal(JSON.stringify(error), '{}');
  return true;
};

test('only the registered artist can archive a completed preparation from the original files', { timeout: 120_000 }, async t => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'dotify-staged-backup-')));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'));
  const root = join(parent, 'publisher');
  const nonceDirectory = join(parent, 'nonces');
  await mkdir(root, { mode: 0o700 });
  await initializeStreamingNonceLedger(nonceDirectory);
  const host = artistHost(root);
  await host.init();
  const { who: artist, state } = host;
  const config = configuration(root, artist, cap);
  const { directory } = config;
  const journal = join(directory, 'recordings.json');
  const marker = join(directory, 'recording-draft.copying');
  const lock = join(directory, 'publisher.lock');
  const key = randomBytes(32);
  t.after(() => key.fill(0));
  const clock = () => state.clock;
  const transcode = t.mock.fn((master, signal) => transcodeStreamingAudio({ master, signal, ffmpegPath: process.env.DOTIFY_TEST_FFMPEG }));
  const recovery = { nonceDirectory, deriveKey: () => Buffer.from(key) };
  const preparation = artistPreparation(root, artist, cap, { ...host.port, ...recovery, transcode }, clock);
  const source = await recordingInput(artist, 7, 2);
  source.cover = [];
  const { ticket, expiresAt } = await preparation.stage(source);
  source.master.fill(0);
  const port = { registered: host.port.registered, session: host.port.session };
  const deriveKey = t.mock.fn(scope => {
    assert.deepEqual(scope, source.scope);
    return Buffer.from(key);
  });
  const custody = { nonceDirectory, deriveKey };
  const capture = (name, overrides = {}) =>
    archiveStagedRecording({ root, artist, bounds: cap, ticket, custody, port, destination: join(parent, name), ...overrides }, clock);

  await assert.rejects(capture('unapproved'), denied);
  await absent(marker);
  const offer = await preparation.select(ticket, 6);
  await offer.decide('hold');
  await assert.rejects(capture('open'), denied);
  await absent(join(parent, 'unapproved'));
  await absent(join(parent, 'open'));
  assert.equal(deriveKey.mock.callCount(), 0);
  const held = await host.writer().reopenPreparation(recovery);
  assert.ok(held.total > 0 && held.total <= 2 * cap.maxBlocks);
  for (let i = 0; i < held.total; i++) assert.equal((await held.next()).status, 'confirmed');
  assert.equal((await held.next()).status, 'covered');
  state.clock = expiresAt;
  state.blocks.clear();
  state.receipts.clear();
  const signed = state.signed;
  const actions = state.actions.length;
  const before = await readFile(journal);
  const generations = await readdir(nonceDirectory, { recursive: true });

  await t.test('reject a stale ticket, unsafe destinations and revoked access before opening a key', async () => {
    for (const patch of [
      { ticket: '0'.repeat(64) },
      { destination: join(root, 'copy') },
      { destination: join(nonceDirectory, 'copy') },
      { port: { ...port, session: AbortSignal.abort('private reason') } },
      { port: { ...port, registered: async () => ({ ...artist, runtime: '0x' + '99'.repeat(20) }) } }
    ])
      await assert.rejects(capture('early', patch), denied);
    assert.equal(deriveKey.mock.callCount(), 0);
    for (const file of [join(parent, 'early'), join(root, 'copy'), join(nonceDirectory, 'copy'), lock, marker]) await absent(file);
  });

  await t.test('a missing working file prevents key use even when the ticket and receipts match', async () => {
    const original = join(directory, 'recording-draft', '0');
    const withheld = join(parent, 'withheld');
    await rename(original, withheld);
    try {
      await assert.rejects(capture('missing'), denied);
      assert.equal(deriveKey.mock.callCount(), 0);
      for (const file of [join(parent, 'missing'), lock, marker]) await absent(file);
    } finally {
      await rename(withheld, original);
    }
  });

  await t.test('clear a wrong key and interrupt a stalled identity read even if the late answer matches', async () => {
    const wrong = Buffer.from(key);
    wrong[0] ^= 1;
    await assert.rejects(capture('wrong', { custody: { nonceDirectory, deriveKey: () => wrong } }), denied);
    assert.ok(wrong.every(byte => byte === 0));
    const session = new AbortController();
    const late = Promise.withResolvers();
    let reads = 0;
    const registered = async () => {
      if (++reads === 1) return artist;
      session.abort('lost session');
      return late.promise;
    };
    await assert.rejects(capture('late', { port: { registered, session: session.signal } }), denied);
    assert.equal(reads, 2);
    late.resolve(artist);
    for (const file of [join(parent, 'wrong'), join(parent, 'late'), lock, marker]) await absent(file);
  });

  await t.test('refuse a different artist after authentication and again before publishing the descriptor', async () => {
    for (const at of [2, 3]) {
      let reads = 0;
      const registered = async () => (++reads === at ? { ...artist, runtime: '0x' + '22'.repeat(20) } : artist);
      const name = 'changed-' + at;
      await assert.rejects(capture(name, { port: { ...port, registered } }), denied);
      assert.equal(reads, at);
      if (at === 2) await absent(join(parent, name));
      else assert.ok((await stat(join(parent, name, 'recovery.pending'))).isFile());
      await absent(join(parent, name, 'recovery.json'));
      await absent(marker);
      await absent(lock);
    }
  });

  for (const field of ['ticket', 'receipt']) {
    await t.test('a changed ' + field + ' between account locks stops commit', async () => {
      let reads = 0;
      const registered = async () => {
        if (++reads === 3) {
          const entry = JSON.parse(before);
          if (field === 'ticket') entry.preparation.ticket = 'aa'.repeat(32);
          else entry.tracks[0].receipts = 'bb'.repeat(32);
          await writeFile(journal, JSON.stringify(entry));
        }
        return artist;
      };
      try {
        await assert.rejects(capture(field, { port: { ...port, registered } }), denied);
        assert.equal(reads, 3);
        assert.ok((await stat(join(parent, field, 'recovery.pending'))).isFile());
        await absent(join(parent, field, 'recovery.json'));
        await absent(marker);
        await absent(lock);
      } finally {
        await writeFile(journal, before);
      }
    });
  }

  await t.test('a second copy and retirement are blocked without holding the account lock through verification', async () => {
    const name = 'verified';
    const destination = join(parent, name);
    const journalBefore = await stat(journal, { bigint: true });
    let reads = 0;
    const registered = async () => {
      if (++reads === 3) {
        await absent(lock);
        assert.equal((await stat(marker)).mode & 0o777, 0o700);
        assert.ok((await stat(join(destination, 'recovery.pending'))).isFile());
        await assert.rejects(capture('competing'), denied);
        await absent(join(parent, 'competing'));
        const confirm = t.mock.fn();
        await exclusive(config, clock, async () => {
          await assert.rejects(discardDraft(directory, ticket, port.session, confirm), /copy in progress/);
        });
        assert.equal(confirm.mock.callCount(), 0);
        assert.ok((await stat(marker)).isDirectory());
      }
      return artist;
    };
    const result = await capture(name, { port: { ...port, registered } });
    assert.equal(reads, 3);
    const {
      binding,
      tracks: [track]
    } = JSON.parse(before);
    assert.deepEqual(result.approved, { binding, content: track.content, id: track.id, sources: track.sources });
    assert.equal(result.keyVersion, source.scope.keyVersion);
    const descriptor = join(destination, 'recovery.json');
    assert.equal(checkpointHash(await readFile(descriptor)), result.descriptorSha256);
    assert.deepEqual(await checkBulletinTrackBackup(descriptor, port.session), result.counts);
    assert.equal(result.counts.coverBlocks, 0);
    assert.equal((await stat(journal, { bigint: true })).ctimeNs, journalBefore.ctimeNs);
    await absent(marker);
    await absent(lock);
  });

  await t.test('leave a replaced marker in place and refuse to sweep it on a later attempt', async () => {
    let reads = 0;
    const registered = async () => {
      if (++reads === 3) {
        await rename(marker, join(parent, 'moved'));
        await mkdir(marker, { mode: 0o700 });
      }
      return artist;
    };
    await assert.rejects(capture('interrupted', { port: { ...port, registered } }), denied);
    assert.equal(reads, 3);
    await absent(join(parent, 'interrupted', 'recovery.json'));
    const owner = await stat(marker);
    await assert.rejects(capture('retry'), denied);
    await assert.rejects(
      discardDraft(directory, ticket, port.session, async () => {}),
      /copy in progress/
    );
    assert.equal((await stat(marker)).ino, owner.ino);
    await absent(lock);
    await rmdir(marker);
  });

  assert.ok(before.equals(await readFile(journal)));
  assert.deepEqual(await readdir(nonceDirectory, { recursive: true }), generations);
  assert.equal(state.signed, signed);
  assert.equal(state.actions.length, actions);
  assert.equal(network.mock.callCount(), 0);
  assert.equal(transcode.mock.callCount(), 1);
  for (const { result } of deriveKey.mock.calls) assert.ok(result.every(byte => byte === 0));
  await t.test('refuse retirement if the verified archive is lost during final artist confirmation', async () => {
    const receipt = await capture('final');
    const descriptorFile = join(parent, 'final', 'recovery.json');
    const audio = join(parent, 'final', 'audio');
    const restore = descriptorSha256 =>
      recoverArchivedRecording({
        descriptorFile,
        descriptorSha256,
        artist,
        bounds: cap,
        approved: receipt.approved,
        keyVersion: receipt.keyVersion,
        releaseKey: key,
        signal: port.session
      });
    const copy = await restore(receipt.descriptorSha256);
    let checks = 0;
    const registered = async () => {
      if (++checks === 3) await rename(audio, audio + '.missing');
      return artist;
    };
    const delayed = artistPreparation(root, artist, cap, { ...host.port, ...recovery, transcode, registered }, clock);
    try {
      await assert.rejects(delayed.discard(ticket, copy), /preparation unavailable/);
      assert.equal(checks, 3);
      assert.equal((await preparation.pending()).ticket, ticket);
    } finally {
      if (checks >= 3) await rename(audio + '.missing', audio);
    }
    const pending = join(parent, 'final', 'recovery.pending');
    let reads = 0;
    const markPending = async () => {
      if (++reads === 3) await writeFile(pending, 'interrupted', { flag: 'wx', mode: 0o600 });
      return artist;
    };
    const interrupted = artistPreparation(root, artist, cap, { ...host.port, ...recovery, transcode, registered: markPending }, clock);
    try {
      await assert.rejects(interrupted.discard(ticket, copy), /preparation unavailable/);
      assert.equal(reads, 3);
      assert.equal((await preparation.pending()).ticket, ticket);
    } finally {
      await rm(pending, { force: true });
    }
    await assert.rejects(restore('0'.repeat(64)), /Could not verify/);
    const unpinned = await restore(undefined);
    await assert.rejects(preparation.discard(ticket, unpinned), /preparation unavailable/);

    const descriptor = await readFile(descriptorFile);
    const moved = JSON.parse(descriptor);
    moved.planFile = join(parent, 'same-plan.json');
    await writeFile(moved.planFile, await readFile(join(parent, 'final', 'plan.json')), { flag: 'wx', mode: 0o600 });
    await writeFile(descriptorFile, JSON.stringify(moved));
    // The alternate location passes an ordinary inventory. It was never
    // approved as a reason to delete the artist's only working copy.
    assert.deepEqual(await checkBulletinTrackBackup(descriptorFile, port.session), receipt.counts);
    await assert.rejects(preparation.discard(ticket, copy), /preparation unavailable/);
    await writeFile(descriptorFile, descriptor);
    assert.equal((await preparation.pending()).ticket, ticket);
    await preparation.discard(ticket, copy);
    assert.equal(await preparation.pending(), null);
    assert.equal(state.signed, signed);
    assert.equal(state.actions.length, actions);
    assert.equal(transcode.mock.callCount(), 1);
    assert.equal(network.mock.callCount(), 0);
  });
});
