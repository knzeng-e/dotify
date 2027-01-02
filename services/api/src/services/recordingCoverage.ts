// A finalized position, a paid first cycle and a term in the artist's
// journal are different things. Count a shared digest once, until the
// last participating term, before returning any totals to Studio.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { artistInventory, reviewWindow, termEnd, type RenewalRead } from './artistConservation.js';
import type { Enrollment, EnrollmentPolicy } from './artistRenewalPolicy.js';
import type { ConservationPlan } from './bulletinConservation.js';
import { integer } from './bulletinMediaState.js';
import { isStudioCoverFallback, recordingSourceId } from './recordingSourceId.js';
import type { CatalogSnapshot } from './catalog/types.js';

const positive = integer.min(1);
const files = ['audio', 'cover', 'metadata'] as const;
const coverCounts = z
  .object({
    total: integer.max(8192),
    retained: integer,
    scheduled: integer,
    prepaid: integer
  })
  .strict()
  .refine(c => c.total >= c.retained && c.retained >= c.scheduled && c.scheduled >= c.prepaid);
const counts = coverCounts.refine(c => c.total > 0);
// A shared block has one state across all files. Check each disjoint set
// before adding them together, so a missing part cannot hide in a total.
function countsByState({ total, retained, scheduled, prepaid }: z.infer<typeof coverCounts>) {
  return [total - retained, retained - scheduled, scheduled - prepaid, prepaid];
}
const amount = z
  .object({ operations: integer, bytes: integer })
  .strict()
  .refine(a => a.operations <= a.bytes && (a.operations > 0 || !a.bytes));
const stamp = z.string().regex(/^[0-9a-f]{64}$/);
export const recordingCoverageSchema = z
  .object({
    files: z.object({ audio: counts, cover: coverCounts, metadata: counts }).strict(),
    all: counts,
    shared: integer,
    bytes: positive,
    expires: positive.nullable()
  })
  .strict()
  .refine(t => {
    const parts = Object.values(t.files).map(countsByState);
    return (
      t.shared <= t.all.total &&
      t.bytes >= t.all.total &&
      (t.expires !== null) === t.all.retained > 0 &&
      countsByState(t.all).every((n, i) => parts.every(p => p[i] <= n) && n <= parts.reduce((sum, p) => sum + p[i], 0))
    );
  });
export const coverageSchema = z
  .object({
    stamp,
    head: positive,
    grantEnd: positive.nullable(),
    tracks: z.record(z.string().regex(/^0x[0-9a-f]{64}$/), recordingCoverageSchema),
    // One estimate for all active terms. Never multiply a per-track estimate
    // by a number of titles, even for an album by a single artist.
    budget: z
      .object({
        titles: positive.max(64),
        distinct: positive.max(8192),
        until: positive,
        first: amount,
        later: amount,
        reserve: amount,
        reviewGrant: z.boolean()
      })
      .strict()
      .nullable()
  })
  .strict()
  .refine(c => {
    const tracks = Object.values(c.tracks);
    return (
      tracks.length > 0 &&
      tracks.length <= 64 &&
      tracks.every(t => !t.expires || t.expires > c.head) &&
      (!c.budget ||
        (c.budget.titles <= tracks.length &&
          c.budget.first.operations <= c.budget.distinct &&
          c.budget.reserve.operations >= c.budget.distinct &&
          !!c.grantEnd &&
          c.grantEnd > c.head))
    );
  });
export type Coverage = z.infer<typeof coverageSchema>;

// The recording hash alone survives a cover or metadata change. Reject
// old readings even before the next scan. Neither the digest nor the
// addresses or references it covers need to leave the private files.
export function catalogBinding(snapshot: CatalogSnapshot, runtime: string) {
  const entries = snapshot.artists.filter(a => a.runtimeAddress.toLowerCase() === runtime);
  assert.equal(entries.length, 1);
  const artist = entries[0].artistAddress.toLowerCase();
  const tracks = snapshot.releases.filter(r => r.runtimeAddress.toLowerCase() === runtime);
  assert.equal(tracks.length, entries[0].releaseCount);
  assert.equal(new Set(tracks.map(r => r.hash.toLowerCase())).size, tracks.length);
  assert.ok(tracks.every(r => r.artistAddress.toLowerCase() === artist));
  return createHash('sha256')
    .update(
      JSON.stringify([
        snapshot.chainId,
        snapshot.directoryAddress.toLowerCase(),
        runtime,
        artist,
        tracks
          .map(r => [r.hash.toLowerCase(), r.audioRef, r.imageRef, r.metadataRef, r.coverVariants, r.bulletinRef, r.encrypted, r.active, r.registeredAtBlock])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
      ])
    )
    .digest('hex');
}

export function recordingCoverage(policy: EnrollmentPolicy, terms: Enrollment, plan: ConservationPlan, read: RenewalRead, snapshot: CatalogSnapshot): Coverage {
  return projectRecordingCoverage(policy, terms, plan, read, snapshot).detail;
}

export function projectRecordingCoverage(policy: EnrollmentPolicy, terms: Enrollment, plan: ConservationPlan, read: RenewalRead, snapshot: CatalogSnapshot) {
  const [{ runtime, owner }] = policy.artists;
  assert.ok(policy.artists.length === 1 && snapshot.chainId === policy.chainId && snapshot.directoryAddress.toLowerCase() === policy.directoryAddress);
  assert.ok(snapshot.artists.some(a => a.runtimeAddress.toLowerCase() === runtime && a.artistAddress.toLowerCase() === owner));
  assert.ok(read.genesis === policy.genesis && read.renewalAccount === policy.payer && read.inventoryAccount === plan.identity.account);
  const inventory = artistInventory(plan);
  const now = terms.state.lastObserved;
  const byCid = new Map(read.blocks.map(b => [b.cid, b]));
  const references = new Map<string, number>();
  const horizons = new Map<string, number>();
  let titles = 0;
  for (const [key, track] of inventory) {
    assert.equal(track.artist, runtime);
    const end = terms.state.terms[key]?.until;
    if (!end || end <= now) continue;
    titles++;
    for (const cid of track.cids) {
      references.set(cid, (references.get(cid) ?? 0) + 1);
      horizons.set(cid, Math.max(horizons.get(cid) ?? 0, end));
    }
  }
  assert.deepEqual(horizons, terms.held);
  assert.equal(byCid.size, read.blocks.length);
  const declared = new Set<string>();
  for (const source of plan.sources)
    for (const b of source.blocks) {
      assert.equal(byCid.get(b.cid)?.bytes, b.bytes);
      declared.add(b.cid);
    }
  assert.equal(declared.size, byCid.size);
  type Block = RenewalRead['blocks'][number];
  const live = (b: Block) => b.state === 'retained' && !!b.expiresAt && b.expiresAt > read.head;
  const active = (b: Block) => !!(live(b) && b.renewal === 'registered' && b.registration?.own && b.registration.recurring);
  const count = (cids: Iterable<string>) => {
    const blocks = Array.from(cids, c => byCid.get(c)!);
    return {
      total: blocks.length,
      retained: blocks.filter(live).length,
      scheduled: blocks.filter(active).length,
      prepaid: blocks.filter(b => active(b) && b.registration?.paid).length
    };
  };
  const tracks: Coverage['tracks'] = {};
  for (const [key, t] of inventory) {
    const hash = key.split(':')[1];
    const release = snapshot.releases.find(r => r.runtimeAddress.toLowerCase() === runtime && r.hash.toLowerCase() === hash);
    assert.ok(release && isStudioCoverFallback(hash, release.imageRef, release.coverVariants) === !t.hasCover, 'Registered artwork differs from inventory');
    const rows = [...t.cids].map(c => byCid.get(c)!);
    const expires = rows.filter(live).map(b => b.expiresAt!);
    const parts = Object.fromEntries(
      files.map(kind => {
        if (kind === 'cover' && !t.hasCover) return [kind, count([])];
        const id = recordingSourceId(kind, runtime, hash, t.hasCover);
        const source = plan.sources.find(s => s.id === id)!;
        return [kind, count(source.blocks.map(b => b.cid))];
      })
    );
    tracks[hash] = recordingCoverageSchema.parse({
      files: parts,
      all: count(t.cids),
      bytes: rows.reduce((n, b) => n + b.bytes, 0),
      shared: rows.filter(b => (references.get(b.cid) ?? 0) > (terms.state.terms[key]?.until > now ? 1 : 0)).length,
      expires: expires.length ? Math.min(...expires) : null
    });
  }

  // The target date ends a plan, but only a confirmed stop ends a
  // recurring charge. An unresolved registration outside the active
  // horizons makes a whole-account estimate incomplete.
  const unpriced = read.blocks.some(b => {
    if (horizons.has(b.cid)) return false;
    if (b.state === 'missing' || b.state === 'expired') return b.absenceConfirmed !== true || b.registration !== null;
    if (!live(b) || b.renewal === 'unknown' || b.renewal === 'not-retained') return true;
    return b.registration ? b.registration.own && b.registration.recurring : b.renewal === 'registered';
  });
  function estimate(continueThrough?: number) {
    const grant = read.authorization;
    if (unpriced || !grant || grant.expiresAt <= read.head || !titles || terms.issues.length || terms.state.pending) return null;
    const window = positive.parse(read.retention);
    const first = { operations: 0, bytes: 0 },
      later = { operations: 0, bytes: 0 };
    const until = Math.max(continueThrough ?? 0, ...horizons.values());
    let reviewGrant = false;
    for (const [cid, term] of horizons) {
      // The current statement describes the commitments on file. For a
      // new decision, allow all registrations to run until the last date.
      // An earlier date does not automatically stop a recurring charge.
      const end = continueThrough === undefined ? term : until;
      const item = byCid.get(cid)!;
      if (!live(item) || (!active(item) && (item.registration || item.renewal !== 'eligible'))) return null;
      const expires = item.expiresAt!;
      const needsApproval = !item.registration;
      if (needsApproval) {
        first.operations++;
        first.bytes += item.bytes;
      }
      // Use the earlier retention boundary as a conservative forecast.
      // Six seconds is a planning assumption, never a promised expiry time.
      const lastBlock = read.head + Math.ceil((end - now) / 6000);
      const nextCharge = expires + (needsApproval || item.registration?.paid ? window : 0);
      const cycles = Math.max(0, Math.ceil((lastBlock - nextCharge) / window));
      later.operations += cycles;
      later.bytes += cycles * item.bytes;
      if (lastBlock >= grant.expiresAt) reviewGrant = true;
    }
    const reserve = { operations: policy.maxBlocks, bytes: policy.maxBytes };
    if (!Number.isSafeInteger(later.bytes) || !Number.isSafeInteger(later.operations)) return null;
    // This is the artist's whole term, not just the opening window. Compare
    // both account counters with the three rows shown in Studio. Neither
    // upload bytes nor chain-wide pressure describe this account's balance.
    const required = (unit: keyof typeof reserve) => BigInt(first[unit]) + BigInt(later[unit]) + BigInt(reserve[unit]);
    if (BigInt(grant.remainingTransactions) < required('operations') || BigInt(grant.remainingRenewBytes) < required('bytes')) reviewGrant = true;
    return { titles, distinct: horizons.size, until, first, later, reserve, reviewGrant };
  }
  const detail = coverageSchema.parse({
    stamp: catalogBinding(snapshot, runtime),
    head: read.head,
    grantEnd: read.authorization?.expiresAt ?? null,
    tracks,
    budget: estimate()
  });
  function extension(hash: string, previousUntil: number, months: 6 | 12) {
    const key = runtime + ':' + hash,
      track = inventory.get(key);
    if (!detail.budget || !track || terms.state.terms[key]?.until !== previousUntil || !reviewWindow(previousUntil, now)) return null;
    return estimate(termEnd(previousUntil, months));
  }
  const ends = [...inventory.keys()].flatMap(key => {
    const previousUntil = terms.state.terms[key]?.until;
    return reviewWindow(previousUntil, now) ? [{ hash: key.split(':')[1], previousUntil }] : [];
  });
  const ready = !unpriced && !terms.issues.length && !terms.state.pending && (!titles || !!detail.budget);
  return { detail, ready, ends, extension, estimateThrough: (until: number) => estimate(until) };
}
