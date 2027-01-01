import assert from 'node:assert/strict';
import { CID } from 'multiformats/cid';
import type { ConservationPlan } from './bulletinConservation.js';
import type { checkBulletinRenewal } from './bulletinConservationRpc.js';
import { payerRenewalShortfall, renewalShortfall } from './bulletinRenewalCheck.js';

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

// Match every dependency before aggregating either an artist's view or
// the operator's catalog. The selected renewal payer can be another account.
export function recordingBlocks(plan: ConservationPlan, read: RenewalRead) {
  const byCid = new Map(read.blocks.map(b => [b.cid, b]));
  const sizes = new Map(plan.sources.flatMap(s => s.blocks.map(b => [b.cid, b.bytes] as const)));
  assert.equal(read.genesis, plan.identity.genesis);
  assert.equal(read.inventoryAccount, plan.identity.account);
  assert.ok(
    byCid.size === read.blocks.length && byCid.size === sizes.size && [...sizes].every(([cid, n]) => byCid.get(cid)?.bytes === n),
    'Inventory does not match the finalized read'
  );
  return byCid;
}

// Project only the selected complete recordings, from this observation.
// A missing title may have outstanding charges of its own. This is neither
// a portfolio statement nor a replacement for the artist's agreed dates.
function retainedTerms(read: RenewalRead, retained: RenewalRead['blocks'], start: number, opening: ConservationPlan['retainedReserve']) {
  const { head, retention, authorization } = read;
  assert.ok(Number.isSafeInteger(retention) && retention > 0);
  return ([6, 12] as const).map(months => {
    const end = termEnd(start, months);
    const throughBlock = head + Math.ceil((end - start) / 6000);
    assert.ok(Number.isSafeInteger(throughBlock) && throughBlock > head);
    let operations = 0;
    let bytes = 0n;
    for (const block of retained) {
      const expiry = block.expiresAt!;
      // The end is exclusive. Setup pays once. An existing unpaid
      // registration needs its first payment at the very next boundary.
      const paid = !block.registration || block.registration.paid ? 1 : 0;
      const cycles = Math.max(0, Math.ceil((throughBlock - expiry) / retention) - paid);
      operations += cycles;
      bytes += BigInt(cycles) * BigInt(block.bytes);
    }
    const required = { transactions: opening.transactions + operations, bytes: (BigInt(opening.bytes) + bytes).toString() };
    assert.ok(Number.isSafeInteger(required.transactions), 'Operation count exceeds the supported range');
    // Later cycles use the payer's continuing allowance, not an additional
    // slot in the network's simultaneous storage capacity.
    return {
      months,
      until: new Date(end).toISOString(),
      throughBlock,
      later: { operations, bytes: bytes.toString() },
      required,
      grantLastsThroughTerm: authorization ? authorization.expiresAt > throughBlock : read.grantAbsent ? false : null,
      payerShortfall: payerRenewalShortfall(head, authorization, required)
    };
  });
}

// The operator's union covers whole recordings only. An absent audio part
// excludes that recording's exclusive blocks, never another recording sharing
// its cover. An unknown renewal is not evidence that a block is unregistered.
function retainedBudget(tracks: ReturnType<typeof artistInventory>, read: RenewalRead, blocks: Map<string, RenewalRead['blocks'][number]>, start: number) {
  const included: string[] = [],
    excluded: string[] = [];
  const ids = new Set<string>();
  for (const [key, track] of tracks) {
    if ([...track.cids].some(id => blocks.get(id)!.state !== 'retained')) {
      excluded.push(key);
      continue;
    }
    included.push(key);
    for (const id of track.cids) ids.add(id);
  }
  const retained = [...ids].map(id => blocks.get(id)!);
  const measure = (items: typeof retained) => ({
    operations: items.length,
    bytes: items.reduce((sum, b) => sum + BigInt(b.bytes), 0n).toString()
  });
  const own = retained.filter(b => b.registration?.own && b.registration.recurring);
  const conflicts = retained.filter(b => b.registration && !(b.registration.own && b.registration.recurring)).length;
  const unknown = retained.filter(b => b.renewal === 'unknown').length;
  const eligible = measure(retained.filter(b => b.renewal === 'eligible'));
  const refused = measure(retained.filter(b => b.renewal === 'refused'));
  assert.equal(own.length + conflicts + unknown + eligible.operations + refused.operations, retained.length);
  const reserve = read.requiredRenewalReserve;
  // Size the first prepayment if every known refusal were resolved. Keep
  // the original global floor for the following window, even for one song.
  function project() {
    if (!retained.length || unknown || conflicts) return null;
    const required = {
      transactions: reserve.transactions + eligible.operations + refused.operations,
      bytes: (BigInt(reserve.bytes) + BigInt(eligible.bytes) + BigInt(refused.bytes)).toString()
    };
    assert.ok(Number.isSafeInteger(required.transactions), 'Operation count exceeds the supported range');
    const shortfall = renewalShortfall(read.head, read.authorization, BigInt(read.remainingChainRenewBytes), required);
    return { required, shortfall, terms: retainedTerms(read, retained, start, required) };
  }
  return {
    included,
    excluded,
    earliestExpiry: retained.length ? Math.min(...retained.map(b => b.expiresAt!)) : null,
    perWindow: measure(retained),
    ownRecurring: own.length,
    prepaid: own.filter(b => b.registration?.paid).length,
    conflicts,
    unknown,
    eligible,
    refused,
    ifAllEligible: project()
  };
}

export function artistForecast(plan: ConservationPlan, read: RenewalRead, start: number) {
  const tracks = artistInventory(plan);
  const byCid = recordingBlocks(plan, read);
  for (const b of read.blocks) {
    assert.equal(b.renewal === 'registered', !!b.registration);
    assert.equal(b.state === 'retained', b.renewal !== 'not-retained');
    if (b.state === 'retained')
      assert.ok(b.expiresAt !== null && Number.isSafeInteger(b.expiresAt) && b.expiresAt > read.head, 'No current expiry for a retained block');
  }
  assert.ok(read.requiredRenewalReserve.transactions >= Math.max(byCid.size, plan.retainedReserve.transactions), 'Incomplete transaction reserve');
  const requiredBytes = BigInt(read.requiredRenewalReserve.bytes);
  assert.ok(
    requiredBytes >= BigInt(plan.retainedReserve.bytes) && requiredBytes >= read.blocks.reduce((sum, block) => sum + BigInt(block.bytes), 0n),
    'Incomplete byte reserve'
  );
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
  const group = retainedBudget(tracks, read, byCid, start);
  const gap = group.ifAllEligible?.shortfall;
  // The aggregate may raise a capacity alert but can never clear the
  // full-inventory alert or turn an existing registration into permission.
  const covered =
    group.excluded.length === 0 && group.refused.operations === 0 && gap?.dotifyOperations === 0 && gap.payerRenewBytes === '0' && gap.chainRenewBytes === '0';
  return {
    severity: covered ? read.severity : 'critical',
    asOf: new Date(start).toISOString(),
    assumedBlockSeconds: 6,
    retentionBlocks: read.retention,
    releases,
    artists: [...artists].map(([runtime, ids]) => ({ runtime, ...forecast(ids) })),
    uniqueCatalog: forecast(new Set(byCid.keys())),
    minimumReserve: read.requiredRenewalReserve,
    retainedRecordings: group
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
    ...artistForecast(plan, read, start)
  };
}

// UTC elapsed days to the agreed review date, independent of chain expiry.
export function reviewWindow(until: number | null, now: number) {
  if (!until || until <= now) return null;
  const days = (until - now) / 86400000;
  return days <= 7 ? 7 : days <= 30 ? 30 : null;
}
