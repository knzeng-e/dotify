// Private archive reads only. Both key portability and recording recovery
// use the physical layout from the pinned reference and one read budget.
import assert from 'node:assert/strict';
import * as dagPB from '@ipld/dag-pb';
import { readArchivedBulletinMaster } from './bulletinArchivedMaster.js';
import { readAuthenticatedCompactObject } from './bulletinCompactReader.js';
import { readBulletinMediaPath, BULLETIN_GRAPH_MAX } from './bulletinGraph.js';
import { COMPACT_BULLETIN_LAYOUT, bulletinStorageLayoutSchema, type BulletinStorageLayout } from './bulletinStorageLayout.js';
import { parseStreamingManifest, verifyStreamingManifest, type StreamingScope } from './streamingFormat.js';

type ArchivedAudio = {
  root: string;
  readBlock: (cid: string, signal: AbortSignal) => Promise<Uint8Array>;
};

/** Keep the readers inside the caller's verified archive callback. Only
 * ciphertext is returned. The caller must authenticate every object. */
export async function openArchivedAudio(archive: ArchivedAudio, layout: BulletinStorageLayout, scope: StreamingScope, key: Buffer, signal: AbortSignal) {
  signal.throwIfAborted();
  const compact = bulletinStorageLayoutSchema.parse(layout) === COMPACT_BULLETIN_LAYOUT;
  const { root } = archive;
  let calls = 0,
    bytes = 0;
  const readBlock = async (cid: string, owner: AbortSignal) => {
    assert.ok(++calls <= 32768, 'Published audio read-count bound exceeded');
    const block = await archive.readBlock(cid, owner);
    bytes += block.length;
    assert.ok(bytes <= 4 * BULLETIN_GRAPH_MAX, 'Published audio read-byte bound exceeded');
    return block;
  };
  const rootNode = dagPB.decode(await readBlock(root, signal));
  assert.deepEqual(
    rootNode.Links.map(link => link.Name).sort(),
    ['96', '160', '320', 'archive', 'manifest.json', ...(compact ? ['layout.json'] : [])].sort(),
    'Published audio physical layout differs from expected reference'
  );
  const manifestBytes = await readBulletinMediaPath(readBlock, root, 'manifest.json', 256 * 1024, signal);
  const manifest = parseStreamingManifest(manifestBytes);
  verifyStreamingManifest(manifest, key, scope);
  const master = () => readArchivedBulletinMaster({ root, encryptedLength: manifest.master.encryptedLength, readBlock, signal });
  async function* renditions() {
    for (const object of manifest.renditions.flatMap(r => [r.init, ...r.segments])) {
      signal.throwIfAborted();
      const encrypted = compact
        ? await readAuthenticatedCompactObject({
            readBlock,
            root,
            manifestBytes,
            key,
            scope,
            objectPath: object.path,
            maxBytes: object.encryptedLength,
            signal
          })
        : await readBulletinMediaPath(readBlock, root, object.path, object.encryptedLength, signal);
      yield { object, encrypted };
    }
  }
  return { manifest, manifestBytes, master, renditions };
}
