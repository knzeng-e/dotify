import assert from 'node:assert/strict';
import { CID } from 'multiformats/cid';
import type { ConservationPlan } from './bulletinConservation.js';

// A coverless recording needs an explicit marker. Otherwise a lost cover
// inventory could look like a complete two-source recording at renewal.
export function recordingSourceId(kind: 'audio' | 'cover' | 'metadata', runtime: string, hash: string, hasCover: boolean): string {
  const prefix = kind === 'metadata' && !hasCover ? 'metadata-no-cover' : kind;
  return prefix + ':' + runtime.toLowerCase() + ':' + hash.toLowerCase();
}

export function isStudioCoverFallback(hash: string, imageRef: string, variants: string[]): boolean {
  // The catalog gateway repeats a nonempty imageRef as its sole variant.
  return /^0x[0-9a-f]{64}$/.test(hash) && imageRef === 'dotify:cover:' + hash && (variants.length === 0 || (variants.length === 1 && variants[0] === imageRef));
}

export function recordingInventory(plan: ConservationPlan) {
  const tracks = new Map<string, { artist: string; parts: Set<string>; cids: Set<string>; hasCover: boolean }>();
  const digests = new Map<string, string>();
  for (const { id, kind, blocks } of plan.sources) {
    const match = /^([a-z-]+):(0x[0-9a-f]{40}):(0x[0-9a-f]{64})$/.exec(id);
    assert.ok(match && (kind === 'audio' || kind === 'cover' || kind === 'metadata'), 'Only registered music inventories are supported');
    const fallback = kind === 'metadata' && id === recordingSourceId(kind, match[2], match[3], false);
    assert.ok(fallback || match[1] === kind, 'Source differs from file kind');
    const key = match[2] + ':' + match[3];
    const track = tracks.get(key) ?? { artist: match[2], parts: new Set<string>(), cids: new Set<string>(), hasCover: true };
    assert.ok(!track.parts.has(kind), 'Duplicate recording source');
    if (fallback) track.hasCover = false;
    track.parts.add(kind);
    for (const { cid } of blocks) {
      // DataRenewal uses the digest as its key, independently of codec.
      const hash = Buffer.from(CID.parse(cid).multihash.digest).toString('hex');
      assert.ok(!digests.has(hash) || digests.get(hash) === cid, 'Ambiguous digest');
      digests.set(hash, cid);
      track.cids.add(cid);
    }
    tracks.set(key, track);
  }
  for (const { parts, hasCover } of tracks.values())
    assert.ok(parts.has('audio') && parts.has('metadata') && parts.has('cover') === hasCover, 'Incomplete or conflicting recording sources');
  return tracks;
}
