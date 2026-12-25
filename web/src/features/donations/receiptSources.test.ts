import { expect, it } from 'vitest';
import { receiptRuntimes } from './receiptSources';

it('restricts background receipt reads to connected artist and beneficiary sources', () => {
  const account = '0x00000000000000000000000000000000000000ab';
  const runtime = '0x0000000000000000000000000000000000000001';
  const own = '0x0000000000000000000000000000000000000002';
  const split = '0x0000000000000000000000000000000000000003';
  const other = '0x0000000000000000000000000000000000000004';
  const tracks = [own, own, split, other, 'invalid'].map((id, index) => ({
    id: id + ':track' + index,
    source: 'artist' as const,
    royaltySplits: [{ recipient: (id === split ? account : other) as `0x${string}`, bps: 10000, label: 'Artist' }]
  }));
  const releases = new Set([tracks[0].id, tracks[1].id, tracks[4].id]);
  expect(receiptRuntimes(tracks, runtime, account.toUpperCase(), releases, true)).toEqual([runtime, own, split]);
  expect(receiptRuntimes(tracks, runtime, account, releases, false)).toEqual([runtime, own, split, other]);
  expect(receiptRuntimes(tracks, runtime, undefined, releases, false)).toEqual([]);
  expect(receiptRuntimes(tracks, null, account, new Set(), true)).toEqual([split]);
});
