import type { HostLocalStorage, PaymentManager, PaymentRequest } from '@parity/product-sdk/host';
import { cashRequestFailureTag, cashStatusFailureTag } from '../productHost/cashHostResponse';

const schema = 'dotify.direct-cash-trial.v1';
const hex32 = /^0x[0-9a-f]{64}$/;
const decimal = /^[1-9]\d{0,38}$/;
const maximum = (1n << 128n) - 1n;

export type CashTrialPlan = PaymentRequest & {
  expectedCash: string;
  expiresAt: number;
};

const requestOutcomes = ['accepted', 'rejected', 'denied', 'unsupported', 'balance-low', 'invalid-amount', 'already-exists', 'unconfirmed'] as const;
export type CashTrialRequestOutcome = (typeof requestOutcomes)[number];
type Reservation = { id: PaymentRequest['id']; amount: string; requestOutcome?: CashTrialRequestOutcome };
type Storage = Pick<HostLocalStorage, 'readJSON' | 'writeJSON'>;
type Payment = Pick<PaymentManager, 'requestPayment' | 'subscribePaymentStatus'>;
export type CashTrialStatus =
  | 'processing'
  | 'host-complete'
  | 'partial'
  | 'host-failed'
  | 'unknown-reference'
  | 'denied'
  | 'unsupported'
  | 'timeout'
  | 'unresolved';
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

function savedRequestOutcome(value: unknown): CashTrialRequestOutcome | undefined {
  return requestOutcomes.find(outcome => outcome === value);
}

function requestFailure(error: unknown): CashTrialRequestOutcome {
  switch (cashRequestFailureTag(error)) {
    case 'Rejected':
      return 'rejected';
    case 'Denied':
      return 'denied';
    case 'Unsupported':
      return 'unsupported';
    case 'InsufficientBalance':
      return 'balance-low';
    case 'InvalidAmount':
      return 'invalid-amount';
    case 'AlreadyExists':
      return 'already-exists';
    default:
      return 'unconfirmed';
  }
}

function lookupFailure(error: unknown): CashTrialStatus {
  switch (cashStatusFailureTag(error)) {
    case 'PaymentNotFound':
      return 'unknown-reference';
    case 'Denied':
      return 'denied';
    case 'Unsupported':
      return 'unsupported';
    default:
      return 'unresolved';
  }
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
    const requestOutcome = 'requestOutcome' in saved ? savedRequestOutcome(saved.requestOutcome) : undefined;
    return { id: saved.id as Reservation['id'], amount: saved.amount, ...(requestOutcome && { requestOutcome }) };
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
        let outcome: CashTrialRequestOutcome = 'accepted';
        try {
          await payment.requestPayment({ id, amount, destination });
        } catch (error) {
          outcome = requestFailure(error);
        }
        // A failure to update the diagnostic leaves the original reservation intact.
        await storage.writeJSON(key, { ...saved, requestOutcome: outcome }).catch(() => undefined);
        return outcome;
      } finally {
        activeRequests.delete(key);
      }
    },
    observe(saved: Reservation, onStatus: (value: CashTrialObservation) => void, signal: AbortSignal) {
      if (signal.aborted) return;
      let subscription: ReturnType<Payment['subscribePaymentStatus']> | undefined;
      let removeInterrupt: (() => void) | undefined;
      let finished = false;
      const timer = setTimeout(() => finish({ status: 'timeout' }), 10000);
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
          switch (status?.tag) {
            case 'Processing':
              onStatus({ status: 'processing' });
              return;
            case 'Completed':
              finish({ status: 'host-complete' });
              return;
            case 'Failed':
              finish({ status: 'host-failed' });
              return;
            case 'ClaimedPartially': {
              const amount = status.value?.actualClaimed;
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
        else {
          const detach = subscription.onInterrupt(reason => finish({ status: lookupFailure(reason) }));
          if (finished) detach();
          else removeInterrupt = detach;
        }
      } catch (error) {
        finish({ status: lookupFailure(error) });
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
