import assert from 'node:assert/strict';
import { CID } from 'multiformats/cid';
import type { ConservationPlan } from './bulletinConservation.js';
import type { checkBulletinRenewal } from './bulletinConservationRpc.js';

export type RenewalRead = Awaited<ReturnType<typeof checkBulletinRenewal>>;
export type Term = 6 | 12;

// End-of-month dates clamp to the final UTC day, including leap years.
export function termEnd(start: number, months: Term) {
  const d = new Date(start);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months, 1);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.getTime();
}

export function artistInventory(plan: ConservationPlan) {
  const tracks = new Map<string, { artist: string; parts: Set<string>; cids: Set<string> }>();
  const digests = new Map<string, string>();
  for (const { id, kind, blocks } of plan.sources) {
    const match = /^(audio|cover|metadata):(0x[0-9a-f]{40}):(0x[0-9a-f]{64})$/.exec(id);
    assert.ok(match && match[1] === kind, 'Only registered music inventories are supported');
    const key = match[2] + ':' + match[3];
    const track = tracks.get(key) ?? { artist: match[2], parts: new Set<string>(), cids: new Set<string>() };
    assert.ok(!track.parts.has(kind));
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
  for (const track of tracks.values()) assert.equal(track.parts.size, 3, 'Incomplete track');
  return tracks;
}

// Scenario for a new publication. One initial store window plus the number
// of boundary crossings required for the term. The first is prepaid once.
// An extra cycle is a reserve for an older graph or timing drift, not a fee.
export function renewalCycles(start: number, months: Term, retention: number) {
  const windowMs = retention * 6000;
  assert.ok(Number.isSafeInteger(windowMs) && windowMs > 0);
  const until = termEnd(start, months);
  return { until, cycles: Math.max(1, Math.ceil((until - start) / windowMs) - 1) };
}

export function artistForecast(plan: ConservationPlan, read: RenewalRead, start: number) {
  const tracks = artistInventory(plan);
  const byCid = new Map(read.blocks.map(b => [b.cid, b]));
  const artists = new Map<string, Set<string>>();
  function forecast(ids: Set<string>) {
    const blocks = [...ids].map(id => {
      const block = byCid.get(id);
      assert.ok(block);
      return block;
    });
    const bytes = blocks.reduce((sum, b) => sum + b.bytes, 0);
    const volume = (cycles: number) => ({ operations: cycles * ids.size, bytes: (BigInt(cycles) * BigInt(bytes)).toString() });
    const absent = blocks.filter(b => b.state === 'missing' || b.state === 'expired');
    const recurring = blocks.filter(b => b.registration?.own && b.registration.recurring);
    const conflicts = blocks.filter(b => b.registration && !(b.registration.own && b.registration.recurring));
    const unknown = blocks.filter(b => b.state === 'invalid' || b.state === 'unknown' || b.renewal === 'unknown');
    const retained = blocks.filter(b => b.state === 'retained');
    const next = retained.map(b => b.expiresAt!);
    return {
      perWindow: volume(1),
      retained: retained.length,
      earliestExpiry: next.length ? Math.min(...next) : null,
      restore: { blocks: absent.length, bytes: absent.reduce((sum, b) => sum + b.bytes, 0) },
      unknown: unknown.length,
      conflicts: conflicts.length,
      ownRecurring: recurring.length,
      prepaid: recurring.filter(b => b.registration?.paid).length,
      eligible: blocks.filter(b => b.renewal === 'eligible').length,
      status: unknown.length
        ? 'investigate'
        : absent.length
          ? 'restore'
          : conflicts.length
            ? 'reconcile'
            : !read.checks.grantConfirmedActive
              ? 'authorization'
              : !read.checks.operationsFit || !read.checks.chainBytesFit || !read.checks.accountBytesFit
                ? 'capacity'
                : recurring.length === blocks.length
                  ? 'registered'
                  : blocks.some(b => b.renewal === 'refused')
                    ? 'refused'
                    : 'registration-needed',
      scenarios: ([6, 12] as const).map(months => {
        const { until, cycles } = renewalCycles(start, months, read.retention);
        return { months, until: new Date(until).toISOString(), cycles, renewals: volume(cycles), withReserve: volume(cycles + 1) };
      })
    };
  }
  const releases = [...tracks].map(([key, { artist, cids }]) => {
    const ids = artists.get(artist) ?? new Set<string>();
    for (const id of cids) ids.add(id);
    artists.set(artist, ids);
    return { key, ...forecast(cids) };
  });
  return {
    asOf: new Date(start).toISOString(),
    assumedBlockSeconds: 6,
    retentionBlocks: read.retention,
    releases,
    artists: [...artists].map(([runtime, ids]) => ({ runtime, ...forecast(ids) })),
    uniqueCatalog: forecast(new Set(byCid.keys())),
    minimumReserve: read.requiredRenewalReserve
  };
}

export function artistBudget(plan: ConservationPlan, read: RenewalRead, start: number) {
  return {
    schema: 'dotify.artist-budget.v1',
    writes: 0,
    head: read.head,
    blockHash: read.blockHash,
    genesis: read.genesis,
    payer: read.renewalAccount,
    grant: read.authorization,
    grantAbsent: read.grantAbsent,
    checks: read.checks,
    severity: read.severity,
    ...artistForecast(plan, read, start)
  };
}

// UTC elapsed days to the agreed review date, independent of chain expiry.
export function reviewWindow(until: number | null, now: number) {
  if (!until || until <= now) return null;
  const days = (until - now) / 86400000;
  return days <= 7 ? 7 : days <= 30 ? 30 : null;
}
