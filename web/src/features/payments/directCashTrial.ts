import type { HostLocalStorage, PaymentManager, PaymentRequest } from '@parity/product-sdk/host';

const schema = 'dotify.direct-cash-trial.v1';
const hex32 = /^0x[0-9a-f]{64}$/;
const decimal = /^[1-9]\d{0,38}$/;
const maximum = (1n << 128n) - 1n;

export type CashTrialPlan = PaymentRequest & {
  expectedCash: string;
  expiresAt: number;
};

type Reservation = { id: PaymentRequest['id']; amount: string };
type Storage = Pick<HostLocalStorage, 'readJSON' | 'writeJSON'>;
type Payment = Pick<PaymentManager, 'requestPayment' | 'subscribePaymentStatus'>;
export type CashTrialStatus = 'processing' | 'host-complete' | 'partial' | 'unresolved';
export type CashTrialObservation = { status: CashTrialStatus; reportedUnits?: string };

export async function readCashTrial(file: ArrayBuffer, digest: string, product: string): Promise<CashTrialPlan> {
  const sha = await crypto.subtle.digest('SHA-256', file);
  const actual = Array.from(new Uint8Array(sha), byte => byte.toString(16).padStart(2, '0')).join('');
  if (actual !== digest) throw new Error('Choose the exact trial file approved for this Product build.');
  const input = JSON.parse(new TextDecoder().decode(file));
  if (
    input?.schema !== schema ||
    input.product !== product ||
    input.asset !== 'CASH-Devnet' ||
    typeof input.id !== 'string' ||
    !hex32.test(input.id) ||
    input.id === '0x' + '0'.repeat(64) ||
    typeof input.destination !== 'string' ||
    !hex32.test(input.destination) ||
    input.destination === '0x' + '0'.repeat(64) ||
    typeof input.units !== 'string' ||
    !decimal.test(input.units) ||
    BigInt(input.units) > maximum ||
    typeof input.expectedCash !== 'string' ||
    !/^(?:0\.\d{1,6}|1(?:\.0{1,6})?)$/.test(input.expectedCash) ||
    Number(input.expectedCash) <= 0 ||
    !Number.isSafeInteger(input.expiresAt)
  ) {
    throw new Error('This file does not describe a supported CASH trial.');
  }
  return { id: input.id, amount: BigInt(input.units), destination: input.destination, expectedCash: input.expectedCash, expiresAt: input.expiresAt };
}

const activeRequests = new Set<string>();

export function cashTrialSession(storage: Storage, payment: Payment, digest: string) {
  const key = schema + ':' + digest;
  async function restore(): Promise<Reservation | null> {
    const saved = await storage.readJSON(key);
    if (saved === null) return null;
    if (
      typeof saved !== 'object' ||
      !('id' in saved) ||
      typeof saved.id !== 'string' ||
      !hex32.test(saved.id) ||
      !('amount' in saved) ||
      typeof saved.amount !== 'string' ||
      !decimal.test(saved.amount) ||
      BigInt(saved.amount) > maximum
    ) {
      throw new Error('This trial has a recovery record that needs review.');
    }
    return { id: saved.id as Reservation['id'], amount: saved.amount };
  }

  return {
    restore,
    async request({ id, amount, destination, expiresAt }: CashTrialPlan, signal: AbortSignal) {
      if (activeRequests.has(key)) throw new Error('This trial is already open for approval.');
      activeRequests.add(key);
      try {
        if (await restore()) throw new Error('This trial already has a reference. Check its status.');
        if (signal.aborted || Date.now() >= expiresAt) throw new Error('The review has closed or expired.');
        await storage.writeJSON(key, { id, amount: amount.toString() });
        const saved = await restore();
        if (saved?.id !== id || saved.amount !== amount.toString()) throw new Error('The reference could not be saved for recovery.');
        if (signal.aborted || Date.now() >= expiresAt) return;
        // Every instance uses the same fixed ID. The Host rejects duplicate requests for that ID.
        await payment.requestPayment({ id, amount, destination });
      } finally {
        activeRequests.delete(key);
      }
    },
    observe(saved: Reservation, onStatus: (value: CashTrialObservation) => void, signal: AbortSignal) {
      if (signal.aborted) return;
      let subscription: ReturnType<Payment['subscribePaymentStatus']> | undefined;
      let removeInterrupt: (() => void) | undefined;
      let finished = false;
      const timer = setTimeout(() => finish({ status: 'unresolved' }), 10000);
      function finish(result?: CashTrialObservation) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
        removeInterrupt?.();
        subscription?.unsubscribe();
        if (result) onStatus(result);
      }
      const stop = () => finish();
      signal.addEventListener('abort', stop, { once: true });
      try {
        subscription = payment.subscribePaymentStatus(saved.id, status => {
          if (finished) return;
          switch (status.tag) {
            case 'Processing':
              onStatus({ status: 'processing' });
              return;
            case 'Completed':
              finish({ status: 'host-complete' });
              return;
            case 'ClaimedPartially': {
              const amount = status.value.actualClaimed;
              if (typeof amount === 'bigint' && amount >= 0n && amount < BigInt(saved.amount)) {
                finish({ status: 'partial', reportedUnits: amount.toString() });
                return;
              }
              break;
            }
          }
          finish({ status: 'unresolved' });
        });
        if (finished) subscription.unsubscribe();
        else removeInterrupt = subscription.onInterrupt(() => finish({ status: 'unresolved' }));
      } catch {
        finish({ status: 'unresolved' });
      }
    }
  };
}

export async function openCashTrial(digest: string) {
  const { getHostLocalStorage, getPaymentManager, isInsideContainer } = await import('@parity/product-sdk/host');
  if (!(await isInsideContainer())) throw new Error('Open the trial in the Polkadot app.');
  const [storage, payment] = await Promise.all([getHostLocalStorage(), getPaymentManager()]);
  if (!storage || !payment) throw new Error('This Host could not open the trial.');
  return cashTrialSession(storage, payment, digest);
}
