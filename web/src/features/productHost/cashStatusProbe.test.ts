import { expect, it, vi } from 'vitest';
import { probeCashStatus } from './cashStatusProbe';

it('qualifies only the typed unknown-reference result and releases synchronous subscriptions', async () => {
  const unsubscribe = vi.fn();
  const ids = new Set<string>();
  for (const [reason, result] of [
    [{ tag: 'Domain', value: { tag: 'V1', value: { tag: 'PaymentNotFound' } } }, 'unknown-reference'],
    [{ tag: 'PaymentNotFound' }, 'inconclusive'],
    [{ tag: 'Domain', value: { tag: 'V2', value: { tag: 'PaymentNotFound' } } }, 'inconclusive'],
    [{ tag: 'Domain', value: { tag: 'V1', value: { tag: 'Denied' } } }, 'inconclusive'],
    [{ tag: 'Denied' }, 'denied'],
    [{ tag: 'Unsupported' }, 'unsupported'],
    [{ tag: 'HostFailure', value: { reason: 'sensitive device information' } }, 'inconclusive']
  ] as const) {
    await expect(
      probeCashStatus(new AbortController().signal, async () => (id, observer) => {
        expect(id).toMatch(/^0x[a-f0-9]{64}$/);
        ids.add(id);
        observer.error({ reason });
        return { unsubscribe };
      })
    ).resolves.toBe(result);
  }
  expect(unsubscribe).toHaveBeenCalledTimes(7);
  expect(ids.size).toBe(7);
});
it('releases an unresponsive subscription and skips work after closing', async () => {
  const unsubscribe = vi.fn();
  await expect(probeCashStatus(new AbortController().signal, async () => () => ({ unsubscribe }), 1)).resolves.toBe('timeout');
  expect(unsubscribe).toHaveBeenCalledOnce();
  const controller = new AbortController();
  const load = vi.fn();
  controller.abort();
  await expect(probeCashStatus(controller.signal, load)).resolves.toBe('cancelled');
  expect(load).not.toHaveBeenCalled();
});
