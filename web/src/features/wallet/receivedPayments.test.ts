import { afterEach, describe, expect, it, vi } from 'vitest';
import { zeroAddress, zeroHash } from 'viem';
import { marker, readMarkers, receiptScope, receivedPayments, mergeReceiptInbox, recentReceipts, saveMarkers } from './receivedPayments';
import type { ContributionReceipt } from '../donations/contributions';
import type { CatalogTrack, RoyaltyPayment } from '../../shared/types';

const account = '0x' + 'ab'.repeat(20);
const runtime = '0x' + '22'.repeat(20);
const hash = '0x' + '33'.repeat(32);
const other = '0x' + '44'.repeat(20);
const track = { id: runtime + ':' + hash, title: 'Nocturne' } as CatalogTrack;
const payment = {
  runtimeAddress: runtime,
  transactionHash: hash,
  trackHash: hash,
  trackTitle: track.title,
  listener: other,
  recipient: account,
  amountWei: 36n,
  paidAtMs: 300,
  settlement: 'paid',
  logIndex: 2
} as RoyaltyPayment;
const gift = {
  runtime,
  id: hash,
  host: zeroAddress,
  room: zeroHash,
  campaign: zeroHash,
  contentHash: zeroHash,
  amount: 100n,
  sender: other,
  timestamp: 200,
  transactionHash: hash,
  shares: [
    { recipient: account, amount: 36n, paid: true, claimed: false, role: 0 },
    { recipient: other, amount: 64n, paid: true, claimed: false, role: 1 }
  ]
} as ContributionReceipt;

describe('the wallet’s received payments', () => {
  it('counts each receipt once and uses only settled shares of the connected account', () => {
    const tip = {
      ...gift,
      id: zeroHash,
      contentHash: hash as `0x${string}`,
      timestamp: 100,
      shares: [
        { ...gift.shares[0], role: 2 },
        { ...gift.shares[0], amount: 1n, paid: false, claimed: true },
        { ...gift.shares[0], amount: 60n, paid: false }
      ]
    };
    const rows = receivedPayments(account.toUpperCase(), [payment, payment, { ...payment, amountWei: 5n, logIndex: 3 }], [gift, gift, tip], [track]);
    expect(rows.map(row => [row.kind, row.title, row.amount])).toEqual([
      ['listening', track.title, 41n],
      ['gift', null, 36n],
      ['tip', track.title, 37n]
    ]);
  });
  it('keeps a previously confirmed share when a public scan has no corresponding claim event', () => {
    const claim = { ...gift, shares: [{ ...gift.shares[0], paid: false, claimed: true }] };
    const rows = receivedPayments(account, [], [claim], [track]);
    expect(mergeReceiptInbox(rows, [])).toBe(rows);
    expect(mergeReceiptInbox(rows, rows)).toBe(rows);
    expect(mergeReceiptInbox(rows, [{ ...rows[0], amount: 1n }])).toBe(rows);
    const update = mergeReceiptInbox(rows, [{ ...rows[0], amount: 46n }, ...receivedPayments(account, [payment], [], [track])]);
    expect(update.map(row => row.amount)).toEqual([36n, 46n]);
  });
  it('retains every unread item, the ten most recent reads and the currently open receipt', () => {
    const paymentWithProof = { ...payment, proofKind: 'substrate-extrinsic' as const };
    const [row] = receivedPayments(account, [paymentWithProof], [], []);
    expect(row.proofKind).toBe('substrate-extrinsic');
    const rows = Array.from({ length: 15 }, (_, i) => ({ ...row, id: String(i) }));
    const unread = new Set(['0', '11', '13']);
    expect(recentReceipts(rows, unread, null)).toEqual([...rows.slice(0, 12), rows[13]]);
    unread.delete('13');
    expect(recentReceipts(rows, unread, '13')).toContain(rows[13]);
    expect(recentReceipts(rows, unread, null)).not.toContain(rows[13]);
    expect(recentReceipts(rows, new Set(), null)).toEqual(rows.slice(0, 10));
    expect(rows).toHaveLength(15);
  });
  it('omits legacy, pending, zero, self-sent and unrelated shares, and sees a later settlement', () => {
    const pending = { ...gift, shares: [{ ...gift.shares[0], paid: false }] };
    expect(
      receivedPayments(
        account,
        [
          { ...payment, settlement: 'claimable' },
          { ...payment, settlement: 'legacy' },
          { ...payment, listener: payment.recipient },
          { ...payment, recipient: zeroAddress },
          { ...payment, amountWei: 0n }
        ],
        [pending, { ...gift, sender: payment.recipient }, { ...gift, shares: [gift.shares[1]] }],
        [track]
      )
    ).toEqual([]);
    expect(
      receivedPayments(account, [{ ...payment, settlement: 'claimed' }], [{ ...gift, shares: [{ ...pending.shares[0], claimed: true }] }], [])
    ).toHaveLength(2);
    expect(receivedPayments(zeroAddress, [{ ...payment, recipient: zeroAddress }], [], [])).toEqual([]);
  });
});

describe('receipt markers', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('keeps no plain receipt information, isolates networks and accounts and merges reads from two tabs', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k), setItem: (k: string, v: string) => store.set(k, v) });
    const scope = receiptScope(42, account);
    expect(scope).toBe(receiptScope(42, account.toUpperCase()));
    const rows = receivedPayments(account, [payment], [gift], []);
    const [one, two] = rows.map(row => marker(scope, row.id));
    saveMarkers(scope, new Set([one]));
    expect(readMarkers(scope).has(two)).toBe(false);
    saveMarkers(scope, new Set([two]));
    expect(readMarkers(scope)).toEqual(new Set([one, two]));
    expect(readMarkers(receiptScope(43, account)).size).toBe(0);
    expect(readMarkers(receiptScope(42, other)).size).toBe(0);
    for (const value of [account, other, hash, runtime, track.title]) expect(JSON.stringify([...store])).not.toContain(value);
  });
  it('ignores damaged entries and supports a session without storage', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => '{oops',
      setItem: () => {
        throw Error('blocked');
      }
    });
    const scope = receiptScope(42, account);
    const read = marker(scope, 'gift');
    expect(saveMarkers(scope, new Set([read]))).toEqual(new Set([read]));
    expect(readMarkers(scope).size).toBe(0);
  });
});
