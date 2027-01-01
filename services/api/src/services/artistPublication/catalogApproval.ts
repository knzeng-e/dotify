// Bind the approved description to the completed recording. The custody
// handle is used only to read public release.json from its original graph.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { CID } from 'multiformats/cid';
import { formatEther, parseEther, isAddress, zeroAddress } from 'viem';
import { readPublicAsset } from '../bulletinPublicAssets.js';
import { dotifyManifestSchema } from '../releaseManifest.js';
import { parseStreamingReference } from '../streamingReference.js';
import type { CatalogRelease } from '../catalog/types.js';
import { exclusive, type Configuration } from './ledger.js';
import type { Prepared } from './recording.js';

export function committedRecording(config: Configuration, draft: Prepared, clock: () => number) {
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
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const data = JSON.parse(text);
  // Studio serializes once. Reject ambiguous duplicate JSON members.
  assert.equal(JSON.stringify(data), text, 'Check the original Studio serialization');
  const { assets, track, settlement, royalties, evm } = dotifyManifestSchema.parse(data);
  const legacy = !!cover && media.layout === 'unixfs-files-v1' && assets.audioCID === refs.audio && assets.coverCID === refs.cover;
  const studio = assets.audioCID === (media.layout === 'unixfs-files-v1' ? media.root : refs.audio) && assets.coverCID === artwork;
  assert.ok(
    (legacy || studio) && !evm && !assets.previewCID && assets.encrypted && assets.keyVersion === media.keyVersion && track.contentHash === hash,
    'Check the approved files'
  );
  const { accessMode, requiredPersonhood, priceDot } = track;
  const level = requiredPersonhood === 'DIM2' ? 2 : requiredPersonhood === 'DIM1' ? 1 : 0;
  assert.ok(track.zone === 'Studio' && (accessMode === 'human-free' ? level !== 0 : requiredPersonhood === 'None'), 'Check the access requirement');
  // Match parseExactEvmAmount in Studio, including ".5" and "1.".
  // Reject excess precision before viem can round it to a different amount.
  const textPrice = (priceDot.trim() || '0').replace(/^0+(?=\d)/, '');
  assert.ok(/^(?:\d{1,39}(?:\.\d{0,18})?|\.\d{1,18})$/.test(textPrice), 'Invalid Studio price');
  const amount = parseEther(textPrice);
  // This ledger is restricted to Paseo Asset Hub. Prices use 18 decimal
  // EVM units and the current native token has 10 decimals.
  assert.ok(amount % 100_000_000n === 0n && (accessMode !== 'classic' || amount > 0n), 'Check the native price precision');
  assert.ok(
    amount < 2n ** 128n && amount.toString() === settlement.pricePlanck && (accessMode === 'classic' || accessMode === 'subscription' || amount === 0n),
    'Check the native amount'
  );
  const total = royalties.reduce((sum, r) => sum + r.bps, 0);
  assert.ok(
    royalties.length >= 1 &&
      royalties.length <= 16 &&
      total === settlement.royaltyBps &&
      royalties.every(r => isAddress(r.recipient) && ![zeroAddress, who.runtime].includes(r.recipient.toLowerCase()) && r.bps > 0),
    'Check the payout recipients'
  );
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
