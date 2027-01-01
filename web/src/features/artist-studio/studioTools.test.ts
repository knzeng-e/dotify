import { it, expect } from 'vitest';
import { readTools } from './studioTools';
const account = '0x' + 'ab'.repeat(20);
const viewer = { account, runtime: '0x' + '12'.repeat(20), chainId: 31337 };
const now = Date.now();
const result = {
  artist: account,
  admin: account,
  chainId: 31337,
  runtime: viewer.runtime,
  metadata: 'installed',
  contributions: 'installed',
  block: 66,
  observedAt: now,
  expiresAt: now + 3600000,
  transferPending: false
};

it('separates authorship, administration, pending handover and installed features', () => {
  expect(readTools(result, viewer, now)).toMatchObject({ self: true, editing: true, transferPending: false });
  expect(readTools({ ...result, metadata: 'missing', admin: '0x' + '11'.repeat(20), transferPending: true }, viewer, now)).toMatchObject({
    self: false,
    editing: false,
    transferPending: true
  });
});
it('refuses another network, runtime, wallet, clock or unsupported reader', () => {
  for (const change of [
    { artist: viewer.runtime },
    { runtime: account },
    { admin: '0x' + '0'.repeat(40) },
    { chainId: 1 },
    { transferPending: 0 },
    { contributions: 'unknown' },
    { metadata: 'available' },
    { block: -2 },
    { expiresAt: now + 86400000 },
    { observedAt: now + 123000, expiresAt: now + 3723000 }
  ]) {
    expect(readTools({ ...result, ...change }, viewer, now)).toBeNull();
  }
  expect(readTools(result, viewer, result.expiresAt)).toBeNull();
});
