import { expect, it } from 'vitest';
import { publicationIsVisible, catalogVisibilityFeedback, nextVisibilityDelay } from './usePublicationConfirmation';
import { publicationTiming } from './PublicationClock';
const hash = `0x${'11'.repeat(32)}` as const;
const runtime = '0x0000000000000000000000000000000000000001';
const account = '0x00000000000000000000000000000000000000aa';
const approved = { runtime, hash, account } as const;
const item = { id: `${runtime}:${hash}`, hash, active: true, source: 'artist', artistAddress: account } as const;
it('requires the approved account, runtime and hash and excludes inactive releases', () => {
  expect(publicationIsVisible([item], approved)).toBe(true);
  expect(publicationIsVisible([{ ...item, id: `0x0000000000000000000000000000000000000002:${hash}` }], approved)).toBe(false);
  expect(publicationIsVisible([{ ...item, hash: '0x01' }], approved)).toBe(false);
  expect(publicationIsVisible([{ ...item, id: `${runtime}:0x02` }], approved)).toBe(false);
  expect(publicationIsVisible([{ ...item, artistAddress: runtime }], approved)).toBe(false);
  expect(publicationIsVisible([{ ...item, artistAddress: undefined }], approved)).toBe(false);
  expect(publicationIsVisible([{ ...item, active: false }], approved)).toBe(false);
  expect(publicationIsVisible([{ ...item, source: 'seed' }], approved)).toBe(false);
});

it('keeps confirmed approval distinct from catalogue visibility without losing its proof', () => {
  const check = () => {};
  const base = {
    operationKind: 'publication' as const,
    operationId: 'publication:test',
    tone: 'pending' as const,
    title: 'Waiting',
    message: '',
    txHash: hash
  };
  const delayed = catalogVisibilityFeedback(base, true, { approvedAt: 0, next: 75_000 }, check);
  expect(delayed).toMatchObject({
    tone: 'pending',
    title: 'Publication approved',
    publicationCheck: { approvedAt: 0, next: 75_000 },
    publicationVisibility: 'delayed',
    txHash: hash,
    recoveryAction: { run: check, disabled: false }
  });
  expect(delayed.steps?.slice(0, 3).every(step => step.status === 'complete')).toBe(true);
  expect(delayed.steps?.[3].status).not.toBe('complete');
  expect(catalogVisibilityFeedback(base, false, { approvedAt: 0, next: 'reading' }, check).recoveryAction?.disabled).toBe(true);
});

it('spreads automatic checks across a slow catalog update without polling indefinitely', () => {
  const delays = Array.from({ length: 27 }, (_, i) => nextVisibilityDelay(i + 1)!);
  expect(delays.slice(0, 11)).toEqual(Array(11).fill(5000));
  expect(delays[11]).toBe(15_000);
  expect(delays.reduce((total, delay) => total + delay, 0)).toBe(595_000);
  expect(nextVisibilityDelay(28)).toBeNull();
});

it('reports elapsed time and the next read, including sleep and clock changes', () => {
  const scheduled = { approvedAt: 1_000, next: 76_000 };
  expect(publicationTiming(scheduled, 62_100)).toEqual({ elapsed: '1:01', label: 'Next check in 14s' });
  expect(publicationTiming(scheduled, 99_000)).toEqual({ elapsed: '1:38', label: 'Checking the catalog…' });
  expect(publicationTiming({ ...scheduled, next: 'paused' }, 0)).toEqual({ elapsed: '0:00', label: 'Automatic checks paused' });
});
