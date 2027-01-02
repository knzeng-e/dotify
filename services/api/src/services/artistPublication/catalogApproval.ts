// Bind the approved description to the completed recording. The custody
// handle is used only to read public release.json from its original graph.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { CID } from 'multiformats/cid';
import { formatEther } from 'viem';
import { readPublicAsset } from '../bulletinPublicAssets.js';
import { registrationTerms } from './registrationTerms.js';
import { parseStreamingReference } from '../streamingReference.js';
import type { CatalogRelease } from '../catalog/types.js';
import { exclusive, type Configuration } from './ledger.js';
import { assertPrepared, type Prepared } from './recording.js';

export function committedRecording(config: Configuration, draft: Prepared, clock: () => number) {
  assertPrepared(draft);
  return exclusive(config, clock, async state => {
    const { scope } = draft;
    assert.ok(scope.chainId === config.who.chainId && scope.runtimeAddress === config.who.runtime && !state.open, 'Check the active recording session');
    const track = state.tracks.find(t => t.content === scope.contentHash);
    assert.ok(track && track.id === draft.id && isDeepStrictEqual(track.sources, draft.sources()), 'Check the completed recording');
    return track;
  });
}

export async function approvedRecording(config: Configuration, draft: Prepared, clock: () => number, signal: AbortSignal) {
  const receipt = await committedRecording(config, draft, clock);
  const { who } = config;
  const graph = (kind: string) => receipt.sources.find(s => s.kind === kind);
  const audio = graph('audio')!,
    cover = graph('cover'),
    metadata = graph('metadata')!;
  const hash = receipt.content;
  const refs = { ...draft.refs };
  const media = parseStreamingReference(refs.audio, value => CID.parse(value));
  const artwork = cover ? cover.root + '/cover/640.webp' : '';
  assert.ok(media && media.root === audio.root && media.keyVersion === draft.scope.keyVersion, 'Check the audio reference');
  assert.equal(refs.cover, cover ? 'ipfs://' + artwork : 'dotify:cover:' + hash, 'Check the cover reference');
  assert.equal(refs.metadata, 'ipfs://' + metadata.root + '/release.json', 'Check the release reference');
  const { bytes } = await readPublicAsset(
    async cid => {
      const expected = metadata.blocks.find(part => part.cid === cid);
      const block = draft.block(cid);
      assert.ok(expected && block.cid === cid && block.bytes.byteLength === expected.bytes, 'Check the release block');
      return block.bytes;
    },
    metadata.root,
    'release.json',
    signal
  );
  const { assets, track, settlement, royalties, level, amount, total } = registrationTerms(bytes, draft.scope);
  const { accessMode } = track;
  const legacy = !!cover && media.layout === 'unixfs-files-v1' && assets.audioCID === refs.audio && assets.coverCID === refs.cover;
  const studio = assets.audioCID === (media.layout === 'unixfs-files-v1' ? media.root : refs.audio) && assets.coverCID === artwork;
  assert.ok((legacy || studio) && !assets.previewCID && assets.encrypted && assets.keyVersion === media.keyVersion, 'Check the approved files');
  const expected: Omit<CatalogRelease, 'registeredAtBlock' | 'sourceBlock'> = {
    id: who.runtime + ':' + hash,
    hash,
    artistAddress: who.owner,
    runtimeAddress: who.runtime,
    active: true,
    encrypted: true,
    title: track.title,
    artist: track.artistName,
    description: track.description,
    artistContractRef: 'dotify:self-certified:' + hash,
    audioRef: refs.audio,
    imageRef: refs.cover,
    coverVariants: [refs.cover],
    metadataRef: refs.metadata,
    bulletinRef: '',
    priceWei: settlement.pricePlanck,
    priceDot: formatEther(amount),
    accessMode,
    personhoodLevel: level === 2 ? 'DIM2' : 'DIM1',
    royaltyBps: total,
    royaltySplits: royalties.map(({ recipient, bps }, i) => ({
      recipient: recipient.toLowerCase(),
      bps,
      label: i === 0 ? 'Primary recipient' : 'Split ' + (i + 1)
    }))
  };
  return { receipt, level, expected };
}

// W36 can advance sourceBlock when the artist edits the track. Compare
// its exact registration block separately from the indexer's last change.
export function listing(release: CatalogRelease) {
  const { sourceBlock, registeredAtBlock, ...details } = release;
  assert.ok(
    Number.isSafeInteger(sourceBlock) && Number.isSafeInteger(registeredAtBlock) && registeredAtBlock > 0 && sourceBlock >= registeredAtBlock,
    'Invalid registration height'
  );
  return {
    ...details,
    id: release.id.toLowerCase(),
    hash: release.hash.toLowerCase(),
    runtimeAddress: release.runtimeAddress.toLowerCase(),
    artistAddress: release.artistAddress.toLowerCase(),
    royaltySplits: release.royaltySplits.map(split => ({ ...split, recipient: split.recipient.toLowerCase() }))
  };
}
