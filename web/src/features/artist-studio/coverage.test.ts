import { it, expect } from 'vitest';
import { trackReading } from './trackReading';

const runtime = '0x' + '01'.repeat(20),
  hash = '0x' + 'ab'.repeat(32),
  now = Date.UTC(2026, 11, 30),
  until = Date.UTC(2027, 5, 30);
const single = { total: 1, retained: 1, scheduled: 1, prepaid: 1 };
const files = { audio: { total: 9, retained: 9, scheduled: 7, prepaid: 0 }, cover: single, metadata: single };
const all = { total: 11, retained: 11, scheduled: 9, prepaid: 2 };
const budget = {
  titles: 2,
  distinct: 19,
  until,
  first: { operations: 2, bytes: 128000 },
  later: { operations: 123, bytes: 9355000 },
  reserve: { operations: 25, bytes: 2800000 },
  reviewGrant: true
};
const coverage = { head: 22000, expires: 40000, grantEnd: 91000, shared: 1, bytes: 970000, files, all, budget };
const generated = { total: 0, retained: 0, scheduled: 0, prepaid: 0 };
const withoutCover = { files: { ...files, cover: generated }, all: { total: 10, retained: 10, scheduled: 8, prepaid: 1 } };
function read(changes: object = {}, status = 'approval') {
  const tracks = [{ runtime, hash, until, status, coverage: { ...coverage, ...changes } }];
  return trackReading({ observedAt: now, tracks }, runtime, hash, now);
}
it('keeps the measured recording and budget when Studio generated the cover', () => {
  expect(read(withoutCover)?.coverage).toEqual({ ...coverage, ...withoutCover });
  expect(read({ ...withoutCover, all })).toBeNull();
  expect(read(withoutCover, 'scheduled')).toBeNull();
});
it('only accepts the exact four zero counts for an absent cover', () => {
  for (const cover of [
    null,
    undefined,
    {},
    { total: 0, retained: 0, scheduled: 0 },
    { ...generated, retained: 1 },
    { ...generated, scheduled: 1 },
    { ...generated, prepaid: 1 },
    { ...generated, extra: 0 }
  ]) {
    expect(read({ ...withoutCover, files: { ...files, cover } })).toBeNull();
  }
});
it('can confirm a two-file schedule only when the absent file is the cover', () => {
  const all = { total: 2, retained: 2, scheduled: 2, prepaid: 2 };
  const reading = (absent: string) => read({ files: { audio: single, cover: single, metadata: single, [absent]: generated }, all }, 'scheduled');
  expect(reading('cover')?.coverage?.all).toEqual(all);
  expect(reading('audio')).toBeNull();
  expect(reading('metadata')).toBeNull();
});
it('allows shared blocks without hiding missing, unscheduled or unpaid parts', () => {
  const count = (total: number, retained: number, scheduled: number, prepaid: number) => ({ total, retained, scheduled, prepaid });
  const two = count(2, 2, 2, 0),
    one = count(1, 1, 1, 0);
  const reading = (audio: typeof two, metadata: typeof two, all: typeof two, status = 'scheduled') =>
    read({ files: { audio, metadata, cover: generated }, all, shared: 0, budget: null }, status);
  expect(reading(two, count(1, 0, 0, 0), two)).toBeNull();
  expect(reading(count(2, 2, 1, 0), one, two)).toBeNull();
  expect(reading(two, single, count(2, 2, 2, 1))).toBeNull();
  expect(reading(two, one, count(3, 2, 2, 0), 'recover')).toBeNull();
  expect(reading(two, one, count(3, 3, 2, 0), 'approval')).toBeNull();
  const distinct = count(4, 4, 4, 1);
  expect(reading(count(3, 3, 3, 1), count(2, 2, 2, 1), distinct)?.coverage?.all).toEqual(distinct);
});
it('keeps a missing uploaded cover on the recovery path', () => {
  const missing = { ...generated, total: 1 };
  const incomplete = { files: { ...files, cover: missing }, all: { ...withoutCover.all, total: 11 }, budget: null };
  expect(read(incomplete, 'recover')?.coverage).toEqual({ ...coverage, ...incomplete });
  expect(read(incomplete, 'scheduled')).toBeNull();
});
it('accepts a measured artist-wide forecast and keeps a broken recording visible with no estimate', () => {
  expect(read()?.coverage).toEqual(coverage);
  expect(read({ budget: null }, 'review')?.coverage?.budget).toBeNull();
  const audio = { ...files.audio, retained: 8 };
  expect(read({ files: { ...files, audio }, all: { ...all, retained: 10 }, budget: null }, 'recover')?.coverage?.all.retained).toBe(10);
});
it('refuses impossible budgets, part counts, early dates and contradictory scheduled claims', () => {
  for (const candidate of [
    { expires: coverage.head },
    { expires: null },
    { all: { ...all, prepaid: 10 } },
    { files: {} },
    { bytes: 1 },
    { shared: 12 },
    { all: { ...all, total: 12 } },
    { budget: { ...budget, titles: 65 } },
    { budget: { ...budget, distinct: 10 } },
    { budget: { ...budget, until: until - 1 } },
    { budget: { ...budget, first: { operations: 1, bytes: 0 } } },
    { budget: { ...budget, reserve: { operations: 12, bytes: 12000 } } },
    { budget: { ...budget, later: { operations: 123, bytes: Number.MAX_SAFE_INTEGER + 1 } } },
    { grantEnd: 0 },
    { grantEnd: null }
  ])
    expect(read(candidate)).toBeNull();
  expect(read({}, 'scheduled')).toBeNull();
});
