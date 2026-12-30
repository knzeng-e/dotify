import { it, expect, vi } from 'vitest';
import { requestArtistStorage } from './productStorage';
const signer = { address: '0x1234', productPublicKey: `0x${'22'.repeat(32)}` } as const;
const identity = async () => ({ evmAddress: signer.address, productPublicKey: signer.productPublicKey });
it('only treats an allocation as a prompt to recheck the grant', async () => {
  for (const [values, outcome] of [
    [['Allocated'], 'check-again'],
    [['Rejected'], 'declined'],
    [['NotAvailable'], 'unavailable'],
    [[], 'uncertain'],
    [['Allocated', 'Allocated'], 'uncertain']
  ] as const) {
    const request = vi.fn(async () => ({ ok: true, value: values }));
    expect(await requestArtistStorage(signer, new AbortController().signal, { identity, request })).toBe(outcome);
    expect(request).toHaveBeenCalledTimes(1);
  }
});
it('stays on the reviewed artist and stops after denial, timeout or disconnect', async () => {
  const signal = new AbortController();
  const request = vi.fn(async () => ({ ok: true, value: ['Allocated'] }));
  const other = async () => ({ evmAddress: signer.address, productPublicKey: '0x' + '33'.repeat(32) });
  expect(await requestArtistStorage(signer, signal.signal, { identity: other, request })).toBe('changed');
  expect(request).not.toHaveBeenCalled();
  let i = 0;
  expect(await requestArtistStorage(signer, signal.signal, { identity: () => (i++ ? other() : identity()), request })).toBe('changed');
  expect(
    await requestArtistStorage(signer, signal.signal, {
      identity,
      request: async () => {
        throw Error();
      }
    })
  ).toBe('uncertain');
  signal.abort();
  expect(await requestArtistStorage(signer, signal.signal, { identity, request })).toBe('changed');
  expect(request).toHaveBeenCalledTimes(1);
});
