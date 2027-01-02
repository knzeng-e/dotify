import { it, expect } from 'vitest';
import { estimateDeadline, readStoragePlan, releaseDeadline, storageReminders } from './storagePlan';
const now = Date.UTC(2026, 7, 31),
  runtime = '0x' + '01'.repeat(20),
  hash = '0x' + '02'.repeat(32);
const draft = { runtime, status: 'fits', months: 6, bytes: 1024, operations: 7, renewals: 12 };
const options = [
  { months: 6, until: Date.UTC(2027, 1, 28), cycles: 12, reviewBlock: 1000, observedBlock: 100 },
  { months: 12, until: Date.UTC(2027, 7, 31), cycles: 26, reviewBlock: 1000, observedBlock: 100 }
];
const choices = { runtime, extensions: [], plans: [], options };
const result = { drafts: [draft], observedAt: now, choices: [choices] };
it('checks dates, account scope, grant freshness and all displayed terms before a reservation', () => {
  const read = (update: object) => readStoragePlan({ ...result, ...update }, runtime, hash, false, now);
  expect(read({})?.options).toHaveLength(2);
  const forecast = (bytes: number) => read({ choices: [{ ...choices, options: [{ ...options[0], forecast: { operations: 39, bytes } }, options[1]] }] });
  expect(forecast(13 * 1024)?.options[0].forecast?.operations).toBe(39);
  expect(forecast(12 * 1024)).toBeNull();
  for (const invalid of [
    { choices: [choices, choices] },
    { choices: [{ ...choices, options: [options[0], { ...options[1], until: now + 1 }] }] },
    { observedAt: now - 600000 },
    { drafts: [{ ...draft, status: 'review' }] },
    { choices: [{ ...choices, runtime: hash }] }
  ])
    expect(read(invalid)).toBeNull();
});
it('suppresses a cancelled observation even with stale choices and permits an outstanding hold to be released during a shortfall', () => {
  const track = { hash, runtime, status: 'scheduled', until: now + 86400000, reviewWindow: 7 };
  const old = {
    ...choices,
    extensions: [{ hash, options: options.map(o => ({ ...o, until: o.months === 6 ? Date.UTC(2027, 2, 1) : Date.UTC(2027, 8, 1) })) }]
  };
  const data = { ...result, tracks: [track], choices: [old] };
  expect(readStoragePlan(data, runtime, hash, true, now)?.options).toHaveLength(2);
  const released = { ...data, drafts: [{ ...draft, status: 'released' }] };
  expect(readStoragePlan(released, runtime, hash, true, now)).toBeNull();
  expect(readStoragePlan(released, runtime, hash, false, now)).toBeNull();
  const hold = { hash, months: 6, until: options[0].until, accepted: false, holdUntil: now + 30000 };
  const shortage = { ...data, drafts: [{ ...draft, status: 'shortfall' }], choices: [{ ...choices, plans: [hold], options: [] }] };
  expect(readStoragePlan(shortage, runtime, hash, false, now)?.held).toEqual(hold);
});
it('cannot release a different draft and never presents an expired hold', () => {
  const plan = { hash, months: 6, accepted: false, until: options[0].until, holdUntil: now + 30000 };
  const data = { ...result, choices: [{ ...choices, plans: [plan] }] };
  expect(readStoragePlan(data, runtime, hash, false, now)?.held?.hash).toBe(hash);
  expect(readStoragePlan(data, runtime, '0x' + '03'.repeat(32), false, now)?.options).toHaveLength(0);
  expect(readStoragePlan(data, runtime, hash, false, now + 30000)).toBeNull();
});
it('allows only the displayed pending hold to be released while the grant is unavailable', () => {
  const other = '0x' + '03'.repeat(32);
  const hold = { hash, months: 12, accepted: false, until: options[1].until, holdUntil: now + 30001 };
  const read = (plans: unknown[], status = 'allowance', published = false) =>
    readStoragePlan(
      {
        ...result,
        drafts: [{ ...draft, status }],
        tracks: published ? [{ hash, runtime, status: 'scheduled', until: now + 86400000, reviewWindow: 7 }] : [],
        choices: [{ ...choices, plans, options: [] }]
      },
      runtime,
      hash,
      published,
      now
    );
  for (const status of ['allowance', 'review']) {
    const plan = read([hold], status)!;
    expect(plan.options).toEqual([]);
    expect(releaseDeadline(plan, hash, 12)).toBe(hold.holdUntil);
    expect(releaseDeadline(plan, other, 12)).toBeNull();
    expect(releaseDeadline(plan, hash, 6)).toBeNull();
    expect(read([], status)).toBeNull();
  }
  expect(read([hold, { ...hold, hash: other }])).toBeNull();
  expect(read([hold, { ...hold, holdUntil: now + 60000 }])).toBeNull();
  expect(read([hold], 'review', true)).toBeNull();
  for (const holdUntil of [null, undefined, String(hold.holdUntil), now + 0.5, now]) expect(read([{ ...hold, holdUntil }])).toBeNull();
  expect(releaseDeadline(read([{ ...hold, accepted: true, holdUntil: null }])!, hash, 12)).toBeNull();
  expect(releaseDeadline(readStoragePlan(result, runtime, hash, false, now)!, hash, 12)).toBeNull();
});
it('surfaces urgent owner-only alerts, suppresses stale and duplicate evidence', () => {
  const row = { hash, runtime, status: 'scheduled', until: now + 5 * 86400000, reviewWindow: 7 };
  const urgent = { ...row, hash: '0x' + '03'.repeat(32), status: 'recover' };
  const reminders = (tracks: unknown[], observedAt = now) => storageReminders({ tracks, observedAt }, now);
  expect(reminders([row, urgent])[0].status).toBe('recover');
  expect(reminders([row, row])).toEqual([]);
  expect(reminders([row], now - 600000)).toEqual([]);
  expect(reminders([{ ...row, reviewWindow: null }])).toEqual([]);
});

const until = now + 60 * 86400000;
const file = { total: 1, retained: 1, scheduled: 1, prepaid: 1 };
const budget = {
  titles: 2,
  distinct: 5,
  until,
  first: { operations: 0, bytes: 0 },
  later: { operations: 10, bytes: 100 },
  reserve: { operations: 5, bytes: 50 },
  reviewGrant: true
};
const coverage = {
  head: 100,
  grantEnd: 600000,
  expires: 2000,
  bytes: 30,
  shared: 1,
  files: { audio: file, cover: file, metadata: file },
  all: { total: 3, retained: 3, scheduled: 3, prepaid: 3 },
  budget
};
const scheduled = { runtime, hash, status: 'scheduled', until, reviewWindow: null, coverage };
const sibling = { ...scheduled, hash: '0x' + '03'.repeat(32) };
const remindersAt = (tracks: unknown[], at = now) => storageReminders({ tracks, observedAt: now }, at);

it('warns once per artist about the common grant before any title enters its review window', () => {
  const pair = [scheduled, sibling];
  const warnings = remindersAt(pair);
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toMatchObject({ runtime, status: 'grant', expiresAt: now + 600000 });
  const other = '0x' + 'ab'.repeat(20);
  expect(remindersAt([...pair, ...pair.map(row => ({ ...row, runtime: other }))]).map(row => row.runtime)).toEqual([runtime, other]);
  expect(remindersAt(pair, now + 600000)).toEqual([]);
  expect(remindersAt(pair, now - 1)).toEqual([]);
  expect(remindersAt([scheduled, scheduled])).toEqual([]);
  for (const candidate of [
    undefined,
    { ...coverage, budget: null },
    { ...coverage, budget: { ...budget, reviewGrant: false } },
    { ...coverage, budget: { ...budget, reviewGrant: 'true' } },
    { ...coverage, grantEnd: coverage.head }
  ])
    expect(remindersAt([{ ...scheduled, coverage: candidate }])).toEqual([]);
  expect(remindersAt([{ ...scheduled, coverage: undefined, reviewGrant: true }])).toEqual([]);
});

it('keeps recovery first, then a single allowance warning, then genuine title dates', () => {
  const recovery = { runtime, hash: '0x' + '04'.repeat(32), status: 'recover', until: null };
  const dates = [scheduled, sibling].map((row, i) => ({ ...row, until: now + (i + 1) * 86400000, reviewWindow: 7 }));
  expect(remindersAt([...dates, recovery]).map(row => row.status)).toEqual(['recover', 'grant', 'scheduled', 'scheduled']);
  expect(remindersAt([scheduled, { ...sibling, until: 'invalid' }, recovery]).map(row => row.status)).toEqual(['recover']);
});

it('retires the account estimate at the first local title date while preserving other valid reminders', () => {
  const review = { ...scheduled, reviewWindow: 30, until: now + 20 * 86400000 };
  const soon = { ...sibling, reviewWindow: 7, until: now + 5000 };
  const other = { ...sibling, runtime: '0x' + 'ab'.repeat(20), until: now + 1, coverage: undefined };
  const rows = [other, review, soon];
  expect(remindersAt(rows).map(row => [row.status, row.expiresAt])).toEqual([
    ['grant', soon.until],
    ['scheduled', soon.until],
    ['scheduled', now + 600000]
  ]);
  expect(remindersAt(rows, soon.until).map(row => row.status)).toEqual(['scheduled']);
});

it('keeps only a coherent allowance review pair, with no assurance from legacy evidence', () => {
  const read = (list: unknown[]) => readStoragePlan({ ...result, choices: [{ ...choices, options: list }] }, runtime, hash, false, now);
  const pair = options.map(o => ({ ...o, reviewBlock: 4000000, reviewGrant: o.months === 12 }));
  expect(read(options)?.options[0].reviewGrant).toBeUndefined();
  expect(read(pair)?.options.map(o => o.reviewGrant)).toEqual([false, true]);
  for (const value of [0, null, 'false', undefined, {}]) expect(read([pair[0], { ...pair[1], reviewGrant: value }])).toBeNull();
  expect(read([pair[0], options[1]])).toBeNull();
  expect(
    read([
      { ...pair[0], reviewGrant: true },
      { ...pair[1], reviewGrant: false }
    ])
  ).toBeNull();
  expect(read(pair.map(o => ({ ...o, reviewGrant: false })))).toBeNull();
  expect(read([pair[0], { ...pair[1], observedBlock: 300 }])).toBeNull();
  expect(read([pair[0], { ...pair[1], reviewBlock: 3999999 }])).toBeNull();
  const approvals = [{ ...pair[0], reviewGrant: true }, pair[1]];
  expect(read(approvals)?.options.map(o => o.reviewGrant)).toEqual([true, true]);
});

it('expires allowance estimates at the first new review date on this artist account', () => {
  const local = (until: number | null) => ({ runtime, until });
  const deadline = (...tracks: unknown[]) => estimateDeadline({ tracks }, runtime, now);
  expect(deadline()).toBe(now + 600000);
  expect(deadline(local(now + 86400000), local(null), local(now - 1), local(now))).toBe(now + 600000);
  expect(deadline(local(now + 10000), local(now + 1000), { runtime: '0x' + 'ab'.repeat(20), until: now + 1 })).toBe(now + 1000);
  expect(deadline(local(NaN))).toBe(now);
  expect(deadline({ runtime })).toBe(now);
  expect(estimateDeadline({}, runtime, now)).toBe(now);
});
