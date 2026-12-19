export type CoinPaymentProbeResult =
  | 'unknown-purse'
  | 'denied'
  | 'unsupported'
  | 'capability-unavailable'
  | 'unexpected-purse'
  | 'inconclusive'
  | 'timeout'
  | 'busy'
  | 'cancelled';

type QueryResult = { match: (ok: (value: unknown) => void, error: (error: unknown) => void) => PromiseLike<unknown> };
type PurseReader = { queryPurse: (request: { purse: number }, options: { signal: AbortSignal }) => QueryResult };

async function loadPurseReader(): Promise<PurseReader | null> {
  const { getTruApi } = await import('@parity/product-sdk/host');
  const client = await getTruApi();
  return client?.coinPayment ?? null;
}

function member(object: unknown, key: string): unknown {
  return object && typeof object === 'object' ? Reflect.get(object, key) : undefined;
}

function classify(error: unknown): CoinPaymentProbeResult {
  switch (member(error, 'tag')) {
    case 'Unsupported':
      return 'unsupported';
    case 'Denied':
      return 'denied';
    case 'Domain': {
      const domain = member(error, 'value');
      if (member(domain, 'tag') !== 'V1') return 'inconclusive';
      switch (member(domain, 'value')) {
        case 'PurseNotFound':
          return 'unknown-purse';
        case 'Denied':
          return 'denied';
        case 'UserAgentCapabilityUnavailable':
          return 'capability-unavailable';
      }
    }
  }
  return 'inconclusive';
}

/** Probe one random high-numbered u32 purse identifier. Discard any successful
 * response without inspecting its metadata/balance. No purse is created, and
 * only a typed missing-purse response qualifies this particular read. */
export function createCoinPaymentProbe(load = loadPurseReader, deadlineMs = 8000) {
  let busy = false;
  return (signal: AbortSignal): Promise<CoinPaymentProbeResult> => {
    if (signal.aborted) return Promise.resolve('cancelled');
    if (busy) return Promise.resolve('busy');
    busy = true;
    return new Promise(resolve => {
      let finished = false;
      const request = new AbortController();
      function finish(result: CoinPaymentProbeResult) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        resolve(result);
      }
      function abort() {
        finish('cancelled');
        request.abort();
      }
      const timer = setTimeout(() => {
        finish('timeout');
        request.abort();
      }, deadlineMs);
      signal.addEventListener('abort', abort, { once: true });
      void Promise.resolve()
        .then(async () => {
          if (finished) return;
          const reader = await load();
          if (finished) return;
          if (!reader || typeof reader.queryPurse !== 'function') return finish('unsupported');
          const purse = 0x80000000 + (crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff);
          await reader.queryPurse({ purse }, { signal: request.signal }).match(
            () => finish('unexpected-purse'),
            error => finish(classify(error))
          );
        })
        .catch(() => finish('inconclusive'))
        .finally(() => {
          // Keep the slot until the SDK actually settles, even if a Host
          // ignores cancellation. Reopening About cannot pile up reads.
          busy = false;
        });
    });
  };
}

export const probeCoinPayment = createCoinPaymentProbe();

export const coinPaymentProbeDescriptions: Record<CoinPaymentProbeResult, string> = {
  'unknown-purse': 'The Host recognized a merchant purse lookup. Cheques, settlement references and refunds still need verification.',
  denied: 'The Host declined this merchant compatibility check.',
  unsupported: 'Merchant purse lookup is unavailable in this Host.',
  'capability-unavailable': 'The Host recognizes the merchant interface, but its payment capability is unavailable.',
  'unexpected-purse': 'The Host returned a purse for the test identifier. Its details were discarded. This result needs investigation.',
  inconclusive: 'The Host response could not establish merchant purse lookup support.',
  timeout: 'The Host did not reply in time.',
  busy: 'The previous merchant lookup has not settled yet.',
  cancelled: 'Check stopped.'
};
