// Rehearse a private, local copy from original in-memory custody files.
// Only the publication fixture has a simulated peer. The backup has none.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, mkdir, realpath, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { artistHost, cap, makeDraft } from './recordingFixture.mjs';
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
  assert.throws(() => assertPrepared({ ...draft }));
  await review(draft);
  await finish(draft);
  const track = JSON.parse(await readFile(journal, 'utf8')).tracks[0];
  assert.deepEqual(track.sources, draft.sources());
  assert.equal(recordingIdentity(draft.scope, track.sources), draft.id);
});
