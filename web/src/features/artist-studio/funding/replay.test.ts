import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadReplay, nextReplay, operations, reviewDates, saveReplay, type Replay } from './replay';
import sample from './sample.json';

const store = new Map<string, string>();
const getItem = (key: string) => store.get(key) ?? null;

beforeEach(() => {
  store.clear();
  vi.stubGlobal('window', { sessionStorage: { getItem, setItem: (key: string, value: string) => store.set(key, value) } });
});
afterEach(() => vi.unstubAllGlobals());

describe('artist storage example', () => {
  it('counts storage and prepayment once and leaves the reserve untouched', () => {
    expect(operations).toBe(66);
    expect(operations + sample.reserveBlocks).toBe(sample.operations);
    const review = loadReplay()!;
    expect(review).toEqual({ stage: 'review', months: 6, interrupted: false });
    expect(reviewDates(review)).toEqual({ start: '2026-08-31', review: '2027-02-28' });
    const year = nextReplay(review, 12);
    expect(reviewDates(year).review).toBe('2027-08-31');
    const complete = nextReplay(year, 'approve');
    expect(complete.stage).toBe('complete');
    expect(reviewDates(complete)).toEqual(reviewDates(year));
    expect(nextReplay(complete, 'approve')).toBe(complete);
    expect(nextReplay(complete, 'restart')).toEqual(review);
  });

  it.each([6, 12] as const)('keeps an unresolved reply across reloads, then requires a new %i-month review', months => {
    const review = { ...loadReplay()!, months };
    const pending = nextReplay(nextReplay(review, 'interrupt'), 'approve');
    expect(pending.stage).toBe('missing');
    expect(nextReplay(pending, 'show-receipt')).toBe(pending);
    expect(saveReplay(pending)).toBe(true);
    expect(loadReplay()).toEqual(pending);
    const checked = nextReplay(loadReplay()!, 'check');
    expect(checked.stage).toBe('checked');
    expect(saveReplay(checked)).toBe(true);
    for (const action of ['check', 'approve', 'restart', 'smooth', 6, 12] as const) {
      expect(nextReplay(loadReplay()!, action)).toEqual(checked);
    }
    const resume = nextReplay(checked, 'show-receipt');
    expect(resume.stage).toBe('resume');
    expect(reviewDates(resume)).toEqual({ start: '2026-09-01', review: months === 6 ? '2027-03-01' : '2027-09-01' });
    expect(saveReplay(resume)).toBe(true);
    expect(loadReplay()).toEqual(resume);
    expect(nextReplay(resume, 'show-receipt')).toBe(resume);
    expect(nextReplay(resume, 'restart')).toBe(resume);
    const result = nextReplay(loadReplay()!, 'approve');
    expect(result.stage).toBe('complete');
    expect(reviewDates(result)).toEqual(reviewDates(resume));
    expect(store.size).toBe(1);
    expect([...store.values()].map(item => JSON.parse(item))).toEqual([{ interrupted: true, months, stage: 'resume' }]);
  });

  it('does not silently restart on corrupted or unreadable local state', () => {
    const write = (value: string) => store.set('dotify:studio:funding-rehearsal:v1', value);
    for (const value of ['invalid', 'null', '{}', '{"stage":"resume","months":12,"interrupted":false}', '{"stage":"review","months":1,"interrupted":true}']) {
      write(value);
      expect(loadReplay()).toBeNull();
    }
    const state: Replay = { stage: 'checked', months: 6, interrupted: true };
    expect(saveReplay(state)).toBe(true);
    const denied = () => {
      throw new Error('Storage unavailable');
    };
    vi.stubGlobal('window', { sessionStorage: { getItem: denied, setItem: denied } });
    expect(loadReplay()).toBeNull();
    expect(saveReplay(nextReplay(state, 'show-receipt'))).toBe(false);
    expect([...store.values()]).toEqual([JSON.stringify(state)]);
  });
});
