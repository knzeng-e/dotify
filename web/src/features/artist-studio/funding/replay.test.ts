import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cycleTime, loadReplay, nextReplay, operations, reviewPlan, saveReplay, secondsPerBlock, type Replay } from './replay';
import sample from './sample.json';

const store = new Map<string, string>();
const getItem = (key: string) => store.get(key) ?? null;

beforeEach(() => {
  store.clear();
  vi.stubGlobal('window', { sessionStorage: { getItem, setItem: (key: string, value: string) => store.set(key, value) } });
});
afterEach(() => vi.unstubAllGlobals());

describe('artist storage example', () => {
  it('uses the accelerated cycle for each part and rounds only the displayed time', () => {
    expect(sample.retention * secondsPerBlock).toBe(6144);
    expect(cycleTime).toEqual({ hours: 1, minutes: 42 });
  });

  it.each([6, 12] as const)('counts the start, reserve and later renewals separately over %i months', months => {
    expect(operations).toBe(66);
    expect(operations + sample.reserveBlocks).toBe(sample.operations);
    expect(sample.retention).toBe(1024);
    const review = loadReplay()!;
    expect(review).toEqual({ stage: 'review', months: 6, interrupted: false });
    const choice = nextReplay(review, months);
    const plan = reviewPlan(choice);
    expect(plan).toMatchObject({
      start: '2026-08-31',
      review: months === 6 ? '2027-02-28' : '2027-08-31',
      stores: 33,
      prepayments: 33,
      storeBytes: 1_454_699,
      startingQuota: 266,
      forecast: {
        laterOperations: months === 6 ? 83_952 : 169_323,
        laterRenewBytes: months === 6 ? '3700754256' : '7464060569',
        operations: months === 6 ? 84_218 : 169_589
      }
    });
    expect(plan.forecast.operations).toBe(plan.startingQuota + plan.forecast.laterOperations);
    expect(BigInt(plan.forecast.renewBytes)).toBe(BigInt(plan.forecast.laterRenewBytes) + BigInt(plan.storeBytes + sample.reserveBytes));
    const complete = nextReplay(choice, 'approve');
    expect(complete.stage).toBe('complete');
    expect(reviewPlan(complete)).toEqual(plan);
    expect(nextReplay(complete, 'approve')).toBe(complete);
    expect(nextReplay(complete, 'restart')).toEqual(review);
  });

  it.each([6, 12] as const)('blocks approval until a separate top-up for this %i-month estimate', months => {
    const review = nextReplay(loadReplay()!, months);
    const short = nextReplay(nextReplay(review, 'interrupt'), 'short');
    expect(short).toEqual({ stage: 'short', interrupted: false, months });
    expect(reviewPlan(short).short).toBe(true);
    expect(saveReplay(short)).toBe(true);
    expect(loadReplay()).toEqual(short);
    for (const action of ['approve', 'show-receipt', 'check', 'restart'] as const) {
      expect(nextReplay(loadReplay()!, action)).toEqual(short);
    }
    const toppedUp = nextReplay(short, 'top-up');
    expect(toppedUp.stage).toBe('topped-up');
    expect(reviewPlan(toppedUp).short).toBe(false);
    expect(saveReplay(toppedUp)).toBe(true);
    expect(loadReplay()).toEqual(toppedUp);
    expect(nextReplay(toppedUp, 'top-up')).toBe(toppedUp);
    expect(nextReplay(toppedUp, 'approve').stage).toBe('complete');
    const revised = nextReplay(toppedUp, months === 6 ? 12 : 6);
    expect(revised.stage).toBe('short');
    expect(nextReplay(revised, 'approve')).toBe(revised);
    expect(nextReplay(revised, 'smooth').stage).toBe('review');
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
    for (const action of ['check', 'approve', 'restart', 'smooth', 'short', 'top-up', 6, 12] as const) {
      expect(nextReplay(loadReplay()!, action)).toEqual(checked);
    }
    const resume = nextReplay(checked, 'show-receipt');
    expect(resume.stage).toBe('resume');
    expect(sample.windows).toBe(14);
    expect(sample.debitBytes).toBe((sample.windows - 1) * sample.firstBytes);
    const plan = reviewPlan(resume);
    expect(plan).toMatchObject({
      start: '2026-09-01',
      review: months === 6 ? '2027-03-01' : '2027-09-01',
      stores: 32,
      prepayments: 32,
      storeBytes: 1_453_919,
      startingQuota: 264,
      forecast: {
        laterOperations: months === 6 ? 83_953 : 169_324,
        laterRenewBytes: months === 6 ? '3700755036' : '7464061349',
        operations: months === 6 ? 84_217 : 169_588
      }
    });
    expect(plan.forecast.operations).toBe(plan.startingQuota + plan.forecast.laterOperations);
    expect(BigInt(plan.forecast.renewBytes)).toBe(BigInt(plan.forecast.laterRenewBytes) + BigInt(plan.storeBytes + sample.reserveBytes));
    expect(saveReplay(resume)).toBe(true);
    expect(loadReplay()).toEqual(resume);
    for (const action of ['show-receipt', 'restart', 'short', 'top-up', 6, 12] as const) {
      expect(nextReplay(resume, action)).toBe(resume);
    }
    const result = nextReplay(loadReplay()!, 'approve');
    expect(result.stage).toBe('complete');
    expect(reviewPlan(result)).toEqual(plan);
    expect(store.size).toBe(1);
    expect([...store.values()].map(item => JSON.parse(item))).toEqual([{ interrupted: true, months, stage: 'resume' }]);
  });

  it('does not silently restart on corrupted or unreadable local state', () => {
    const write = (value: string) => store.set('dotify:studio:funding-rehearsal:v1', value);
    for (const value of ['invalid', 'null', '{}', '{"stage":"resume","months":12,"interrupted":false}', '{"stage":"review","months":1,"interrupted":true}']) {
      write(value);
      expect(loadReplay()).toBeNull();
    }
    for (const stage of ['short', 'topped-up']) {
      write(JSON.stringify({ stage, interrupted: true, months: 6 }));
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
