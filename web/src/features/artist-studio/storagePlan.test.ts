import { it, expect } from 'vitest';
import { readStoragePlan, storageReminders } from './storagePlan';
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
it('surfaces urgent owner-only alerts, suppresses stale and duplicate evidence', () => {
  const row = { hash, runtime, status: 'scheduled', until: now + 5 * 86400000, reviewWindow: 7 };
  const urgent = { ...row, hash: '0x' + '03'.repeat(32), status: 'recover' };
  const reminders = (tracks: unknown[], observedAt = now) => storageReminders({ tracks, observedAt }, now);
  expect(reminders([row, urgent])[0].status).toBe('recover');
  expect(reminders([row, row])).toEqual([]);
  expect(reminders([row], now - 600000)).toEqual([]);
  expect(reminders([{ ...row, reviewWindow: null }])).toEqual([]);
});
