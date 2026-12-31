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
function read(changes: object = {}, status = 'approval') {
  const tracks = [{ runtime, hash, until, status, coverage: { ...coverage, ...changes } }];
  return trackReading({ observedAt: now, tracks }, runtime, hash, now);
}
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
