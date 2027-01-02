// The artist's quota and the catalog must cover the same Studio terms.
// Check the original bytes. Never rewrite a price, text or payout for storage.
import assert from 'node:assert/strict';
import { isAddress, parseEther, zeroAddress } from 'viem';
import { dotifyManifestSchema } from '../releaseManifest.js';
import type { StreamingScope } from '../streamingFormat.js';

type Scope = Pick<StreamingScope, 'runtimeAddress' | 'contentHash'>;
export function registrationTerms(bytes: Uint8Array, scope: Scope) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const data = JSON.parse(text);
  // Studio serializes once. Reject ambiguous duplicate JSON members.
  assert.ok(JSON.stringify(data) === text, 'Check the original Studio serialization');
  const { assets, track, settlement, royalties, evm } = dotifyManifestSchema.parse(data);
  assert.ok(!evm && track.contentHash.toLowerCase() === scope.contentHash && !/^0x0+$/.test(scope.contentHash), 'Check the original track');
  // MusicRegistry requires all three fields. Check bytes as well as the
  // editor bounds and reject lossy UTF-8 conversion before publication.
  for (const [value, limit] of [
    [track.title, 800],
    [track.artistName, 800],
    [track.description, 8000]
  ] as const) {
    // A leading BOM disappears in ABI text decoding. W36 cannot index NUL.
    assert.ok(
      value.length > 0 && value === value.trim() && !value.includes('\0') && Buffer.byteLength(value) <= limit && Buffer.from(value).toString('utf8') === value,
      'Check the track details'
    );
  }
  const { accessMode, requiredPersonhood, priceDot } = track;
  const level = requiredPersonhood === 'DIM2' ? 2 : requiredPersonhood === 'DIM1' ? 1 : 0;
  assert.ok(track.zone === 'Studio' && (accessMode === 'human-free' ? level !== 0 : requiredPersonhood === 'None'), 'Check the access requirement');
  // Match parseExactEvmAmount in Studio, including ".5" and "1.".
  // Reject excess precision before viem can round it to a different amount.
  const textPrice = (priceDot.trim() || '0').replace(/^0+(?=\d)/, '');
  assert.ok(/^(?:\d{1,39}(?:\.\d{0,18})?|\.\d{1,18})$/.test(textPrice), 'Invalid Studio price');
  const amount = parseEther(textPrice);
  // This ledger is restricted to Paseo Asset Hub. Prices use 18 decimal
  // EVM units and the current native token has 10 decimals.
  assert.ok(amount % 100_000_000n === 0n && (accessMode !== 'classic' || amount > 0n), 'Check the native price precision');
  assert.ok(
    amount < 2n ** 128n && amount.toString() === settlement.pricePlanck && (accessMode === 'classic' || accessMode === 'subscription' || amount === 0n),
    'Check the native amount'
  );
  const total = royalties.reduce((sum, r) => sum + r.bps, 0);
  assert.ok(
    royalties.length >= 1 &&
      royalties.length <= 16 &&
      total === settlement.royaltyBps &&
      royalties.every(r => isAddress(r.recipient) && ![zeroAddress, scope.runtimeAddress.toLowerCase()].includes(r.recipient.toLowerCase()) && r.bps > 0),
    'Check the payout recipients'
  );
  return { assets, track, settlement, royalties, level, amount, total };
}

// Old drafts can still be reopened to reconcile an outstanding receipt or
// withdraw. Retain only the outcome on the in-process preparation handle.
export function canRegister(bytes: Uint8Array, scope: Scope) {
  try {
    registrationTerms(bytes, scope);
    return true;
  } catch {
    return false;
  }
}
