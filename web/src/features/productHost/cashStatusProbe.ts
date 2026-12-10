import { toHex, type Hex } from 'viem';

type ProbeResult = 'unknown-reference' | 'denied' | 'unsupported' | 'unexpected-status' | 'inconclusive' | 'timeout' | 'cancelled';
type Observer = { next: () => void; error: (error: unknown) => void; complete: () => void };
type StatusReader = (id: Hex, observer: Observer) => { unsubscribe: () => void };
async function loadStatusReader(): Promise<StatusReader | null> {
  const { getTruApi } = await import('@parity/product-sdk/host');
  const client = await getTruApi();
  if (!client) return null;
  return (id, observer) => client.payment.statusSubscribe({ request: { id } }).subscribe(observer);
}

function tag(value: unknown): string | undefined {
  return typeof value === 'object' && value !== null && 'tag' in value && typeof value.tag === 'string' ? value.tag : undefined;
}
function member(object: unknown, key: string): unknown {
  return object && typeof object === 'object' ? Reflect.get(object, key) : undefined;
}
function classify(error: unknown): ProbeResult {
  const reason = member(error, 'reason');
  if (tag(reason) === 'Unsupported') return 'unsupported';
  if (tag(reason) === 'Denied') return 'denied';
  const version = member(reason, 'value');
  if (tag(reason) === 'Domain' && tag(version) === 'V1' && tag(member(version, 'value')) === 'PaymentNotFound') return 'unknown-reference';
  return 'inconclusive';
}

/** The Host sees only a fresh random lookup ID. No balance, destination or payment request is accessed. */
export function probeCashStatus(signal: AbortSignal, load = loadStatusReader, deadlineMs = 8000): Promise<ProbeResult> {
  if (signal.aborted) return Promise.resolve('cancelled');
  return new Promise(resolve => {
    let finished = false;
    let subscription: ReturnType<StatusReader> | undefined;
    function finish(result: ProbeResult) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      resolve(result);
      subscription?.unsubscribe();
    }
    const abort = () => finish('cancelled');
    const timer = setTimeout(() => finish('timeout'), deadlineMs);
    signal.addEventListener('abort', abort, { once: true });
    void load()
      .then(read => {
        if (finished) return;
        if (!read) return finish('unsupported');
        const id = toHex(crypto.getRandomValues(new Uint8Array(32)));
        subscription = read(id, { next: () => finish('unexpected-status'), complete: () => finish('inconclusive'), error: error => finish(classify(error)) });
        if (finished) subscription.unsubscribe();
      })
      .catch(() => finish('inconclusive'));
  });
}

export const cashProbeDescriptions: Record<ProbeResult, string> = {
  'unknown-reference': 'The Host recognized a status lookup for an unused reference. Payment amounts, delivery and split recovery still need verification.',
  denied: 'The Host declined this status check.',
  unsupported: 'Payment status lookup is unavailable in this Host.',
  'unexpected-status': 'The Host returned a status for an unused reference. This result needs investigation.',
  timeout: 'The Host did not reply in time.',
  inconclusive: 'The Host response could not establish payment status support.',
  cancelled: 'Check stopped.'
};
