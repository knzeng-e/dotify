import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fsPromises, { chmod, link, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { discardDraft, hasDraft, locateDraft, readDraft, saveDraft } from '../../src/services/artistPublication/draftFiles.ts';

const signal = new AbortController().signal;
const approve = async () => {};
const header = {
  binding: 'a'.repeat(64),
  recording: 'b'.repeat(64),
  scope: { chainId: 420420417, runtimeAddress: '0x' + '11'.repeat(20), contentHash: '0x' + '22'.repeat(32), keyVersion: 'dotify-content-key-v3' },
  layout: 'rendition-pack-v1',
  startedAt: 1_800_000_000_000,
  expiresAt: 1_800_000_600_000
};
// Opaque synthetic bytes. The custody caller separately verifies the recording.
function fixture() {
  const paths = ['manifest.json', 'archive/master.bin', ...[96, 160, 320].flatMap(rate => [rate + '/init.bin', rate + '/segment-000.bin'])];
  return {
    audio: paths.map((path, i) => ({ path, bytes: Buffer.alloc(32, i) })),
    cover: ['placeholder', 64, 160, 320, 640, 'original'].map((name, i) => ({
      path: 'cover/' + name + '.webp',
      mime: 'image/webp',
      bytes: Buffer.alloc(8, i)
    })),
    metadata: [{ path: 'release.json', bytes: Buffer.from('{}') }]
  };
}
async function setup(t) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'dotify-private-draft-')));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'recording-draft');
  return { directory, path, index: join(path, 'index.json'), first: join(path, '0') };
}

test('one immutable snapshot reloads in order and an old ticket cannot retire a different recording', async t => {
  const { directory, path } = await setup(t);
  const journal = join(directory, 'recordings.json');
  await writeFile(journal, 'existing receipts', { mode: 0o600 });
  assert.equal(await hasDraft(directory), false);
  const source = fixture();
  const info = structuredClone(header);
  const writing = saveDraft(directory, info, source, signal, approve);
  source.audio[0].bytes.fill(99);
  source.cover.reverse();
  info.scope.chainId++;
  const ticket = await writing;
  assert.match(ticket, /^[0-9a-f]{64}$/);
  assert.equal(await hasDraft(directory), true);
  assert.equal((await stat(path)).mode & 0o777, 0o700);
  const names = await readdir(path);
  assert.deepEqual(names.sort(), ['index.json', ...Array.from({ length: 15 }, (_, i) => String(i))].sort());
  for (const name of names) assert.equal((await stat(join(path, name))).mode & 0o777, 0o600);
  await assert.rejects(saveDraft(directory, header, fixture(), signal, approve), /already exists/);
  const reopened = await import('../../src/services/artistPublication/draftFiles.ts?reopened');
  assert.deepEqual(await reopened.readDraft(directory, ticket, signal), { header, files: fixture() });
  await discardDraft(directory, ticket, signal, approve);
  assert.equal(await hasDraft(directory), false);
  await assert.rejects(readDraft(directory, ticket, signal));
  const next = { ...header, layout: 'unixfs-files-v1', recording: 'c'.repeat(64) };
  const files = { ...fixture(), cover: [] };
  const replacement = await saveDraft(directory, next, files, signal, approve);
  await assert.rejects(discardDraft(directory, ticket, signal, approve), /ticket differs/);
  assert.deepEqual(await readDraft(directory, replacement, signal), { header: next, files });
  await discardDraft(directory, replacement, signal, approve);
  assert.deepEqual(await readdir(directory), ['recordings.json']);
  assert.equal(await readFile(journal, 'utf8'), 'existing receipts');
});

test('a lost receipt yields only a candidate from the bounded live index', async t => {
  const { directory, index } = await setup(t);
  assert.equal(await locateDraft(directory, signal), null);
  const ticket = await saveDraft(directory, header, fixture(), signal, approve);
  assert.equal(await locateDraft(directory, signal), ticket);
  await assert.rejects(locateDraft(directory, AbortSignal.abort()), { name: 'AbortError' });
  await writeFile(index, '{}');
  const candidate = await locateDraft(directory, signal);
  assert.equal(candidate, createHash('sha256').update('{}').digest('hex'));
  await assert.rejects(readDraft(directory, candidate, signal));
  await writeFile(index, Buffer.alloc(512 * 1024 + 1));
  await assert.rejects(locateDraft(directory, signal), /exceeds bound/);
  await unlink(index);
  await assert.rejects(locateDraft(directory, signal), { code: 'ENOENT' });
});

test('rejects invalid header, group sizes, duplicated or unsafe names and byte limits before staging', async t => {
  const { directory } = await setup(t);
  const files = fixture();
  for (const patch of [
    { binding: 'A'.repeat(64) },
    { recording: '0x' + header.recording },
    { expiresAt: header.startedAt },
    { layout: 'unknown' },
    { scope: { ...header.scope, keyVersion: 'dotify-content-key-v1' } },
    { unexpected: true }
  ])
    await assert.rejects(saveDraft(directory, { ...header, ...patch }, files, signal, approve));
  const large = Buffer.alloc(50 * 1024 * 1024 + 17);
  for (const patch of [
    { audio: files.audio.slice(1) },
    { audio: Array.from({ length: 774 }, (_, i) => ({ path: String(i), bytes: Buffer.of(1) })) },
    { cover: files.cover.slice(1) },
    { metadata: [] },
    { metadata: [files.audio[0]] },
    { metadata: [{ path: '../recordings.json', bytes: Buffer.of(1) }] },
    { metadata: [{ path: 'release.json', bytes: Buffer.alloc(0) }] },
    { metadata: [{ path: 'release.json', bytes: large }] },
    { audio: files.audio.map(f => ({ ...f, bytes: large.subarray(0, -1) })) }
  ])
    await assert.rejects(saveDraft(directory, header, { ...files, ...patch }, signal, approve));
  assert.deepEqual(await readdir(directory), []);
});

test('the ticket binds header, order and each checksum, and a new checksum cannot introduce another version', async t => {
  const { directory, index, first } = await setup(t);
  const ticket = await saveDraft(directory, header, fixture(), signal, approve);
  const raw = await readFile(index);
  for (const change of [m => (m.header.binding = 'f'.repeat(64)), m => m.files.audio.reverse(), m => (m.files.cover[0].sha256 = 'f'.repeat(64))]) {
    const data = JSON.parse(raw);
    change(data);
    await writeFile(index, JSON.stringify(data));
    await assert.rejects(readDraft(directory, ticket, signal), /ticket differs/);
  }
  for (const invalid of [
    JSON.stringify({ ...JSON.parse(raw), schema: 'dotify.recording-draft.v2' }),
    raw.toString().replace('{', '{"schema":"ambiguous",'),
    Buffer.alloc(512 * 1024 + 1)
  ]) {
    await writeFile(index, invalid);
    await assert.rejects(readDraft(directory, createHash('sha256').update(invalid).digest('hex'), signal));
  }
  await writeFile(index, raw);
  await writeFile(first, Buffer.alloc(32, 99));
  await assert.rejects(readDraft(directory, ticket, signal), /differs/);
  await assert.rejects(discardDraft(directory, ticket, signal, approve), /differs/);
  assert.equal(await hasDraft(directory), true);
});

test('aliases, unsafe permissions and unexpected files block recovery and targeted removal', async t => {
  const { directory, path, first } = await setup(t);
  const ticket = await saveDraft(directory, header, fixture(), signal, approve);
  const alias = join(directory, 'alias');
  await symlink(directory, alias);
  await assert.rejects(readDraft(alias, ticket, signal));
  await unlink(alias);
  await rename(path, alias);
  await symlink(alias, path);
  await assert.rejects(hasDraft(directory));
  await unlink(path);
  await rename(alias, path);
  await link(first, alias);
  await assert.rejects(readDraft(directory, ticket, signal));
  await unlink(alias);
  await chmod(first, 0o644);
  await assert.rejects(readDraft(directory, ticket, signal));
  await chmod(first, 0o600);
  await rename(first, alias);
  await symlink(alias, first);
  await assert.rejects(discardDraft(directory, ticket, signal, approve));
  await unlink(first);
  await rename(alias, first);
  await mkdir(join(path, 'unknown'), { mode: 0o700 });
  await assert.rejects(discardDraft(directory, ticket, signal, approve), /Unexpected/);
  assert.equal((await stat(join(path, 'unknown'))).isDirectory(), true);
});

test('disconnect before commit, read or cleanup never consumes a ticket or publishes a partial draft', async t => {
  const { directory } = await setup(t);
  const stopped = new AbortController();
  const writing = saveDraft(directory, header, fixture(), stopped.signal, approve);
  stopped.abort();
  await assert.rejects(writing, { name: 'AbortError' });
  assert.equal(await hasDraft(directory), false);
  const ticket = await saveDraft(directory, header, fixture(), signal, approve);
  for (const operation of [s => readDraft(directory, ticket, s), s => discardDraft(directory, ticket, s, approve)]) {
    const session = new AbortController();
    const pending = operation(session.signal);
    session.abort();
    await assert.rejects(pending, { name: 'AbortError' });
  }
  assert.deepEqual(await readDraft(directory, ticket, signal), { header, files: fixture() });
});

test('revocation at final confirmation frees a new stage and preserves an existing draft on discard', async t => {
  const { directory, path } = await setup(t);
  const denySave = async ticket => {
    assert.deepEqual(await readdir(directory), ['recording-draft.pending']);
    const raw = await readFile(join(path + '.pending', 'index.json'));
    assert.equal(ticket, createHash('sha256').update(raw).digest('hex'));
    throw new Error('Artist revoked');
  };
  await assert.rejects(saveDraft(directory, header, fixture(), signal, denySave), /Artist revoked/);
  assert.deepEqual(await readdir(directory), []);
  const fresh = new AbortController();
  let anchored;
  const ticket = await saveDraft(directory, header, fixture(), fresh.signal, async value => {
    anchored = value;
    fresh.abort();
  });
  assert.equal(anchored, ticket);
  const denyDiscard = async () => {
    assert.equal(await locateDraft(directory, signal), ticket);
    throw new Error('Artist revoked');
  };
  await assert.rejects(discardDraft(directory, ticket, signal, denyDiscard), /Artist revoked/);
  assert.deepEqual(await readDraft(directory, ticket, signal), { header, files: fixture() });
  const later = new AbortController();
  await discardDraft(directory, ticket, later.signal, async () => later.abort());
  assert.deepEqual(await readdir(directory), []);
});

test('disconnect and write failure after a partial file leave the slot available for another attempt', async t => {
  const { directory, path } = await setup(t);
  const open = fsPromises.open;
  const session = new AbortController();
  const mock = t.mock.method(fsPromises, 'open', async (...args) => {
    const handle = await open(...args);
    if (args[0] === join(path + '.pending', '1')) {
      const write = handle.writeFile.bind(handle);
      handle.writeFile = async (data, options) => {
        await handle.write(data.subarray(0, 1));
        if (options.signal !== session.signal) throw new Error('Write failed');
        session.abort();
        await write(data.subarray(1), options);
      };
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    const unexpected = async () => assert.fail('A partial write cannot ask for confirmation');
    await assert.rejects(saveDraft(directory, header, fixture(), session.signal, unexpected), { name: 'AbortError' });
    assert.deepEqual(await readdir(directory), []);
    await assert.rejects(saveDraft(directory, header, fixture(), signal, unexpected), /Write failed/);
    assert.deepEqual(await readdir(directory), []);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
  const ticket = await saveDraft(directory, header, fixture(), signal, approve);
  assert.equal(await locateDraft(directory, signal), ticket);
});

test('a failed confirmation cannot sweep unexpected staging content', async t => {
  for (const name of ['unrelated', '0']) {
    const { directory, path } = await setup(t);
    const other = join(path + '.pending', name);
    const decline = async () => {
      await writeFile(other, 'preserve', { mode: 0o600 });
      throw new Error('Declined');
    };
    await assert.rejects(saveDraft(directory, header, fixture(), signal, decline));
    assert.equal(await readFile(other, 'utf8'), 'preserve');
    await assert.rejects(hasDraft(directory), /Interrupted/);
  }
});

test('interrupted staging and retirement are never auto-promoted, replaced or cleaned', async t => {
  for (const suffix of ['.pending', '.retired']) {
    const { directory, path } = await setup(t);
    const ticket = await saveDraft(directory, header, fixture(), signal, approve);
    await rename(path, path + suffix);
    await assert.rejects(hasDraft(directory), /Interrupted/);
    await assert.rejects(locateDraft(directory, signal), /Interrupted/);
    await assert.rejects(readDraft(directory, ticket, signal), /Interrupted/);
    await assert.rejects(discardDraft(directory, ticket, signal, approve), /Interrupted/);
    await assert.rejects(saveDraft(directory, header, fixture(), signal, approve), /Interrupted/);
    assert.equal((await readdir(path + suffix)).length, 16);
  }
});

test('retirement cannot erase modified files while permission is being checked', async t => {
  const { directory } = await setup(t);
  const ticket = await saveDraft(directory, header, fixture(), signal, approve);
  const file = join(directory, 'recording-draft', '0');
  await assert.rejects(discardDraft(directory, ticket, signal, async () => writeFile(file, 'changed bytes')));
  assert.equal(await readFile(file, 'utf8'), 'changed bytes');
});
