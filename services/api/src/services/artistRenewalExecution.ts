import assert from 'node:assert/strict';
import { CID } from 'multiformats/cid';
import type { PolkadotClient } from 'polkadot-api';
import { bulletinHex } from './bulletinReceipt.js';
import type { BulletinSigner } from './bulletinPapiTransport.js';
import type { Intent, Journal } from './artistRenewalPolicy.js';
import type { RenewalRead } from './artistConservation.js';

type Action = Pick<Intent, 'cid' | 'method'>;
type Port = {
  inspect(cid: string): Promise<RenewalRead>;
  nonce(): Promise<{ head: number; nonce: number }>;
  persist(state: Journal): Promise<void>;
  send(intent: Intent): Promise<number>;
};

// Persist before signing. Lost acknowledgement or process death leaves a
// blocking intent, never a new nonce on the next poll.
export async function executeRenewal(action: Action, state: Journal, payer: string, port: Port) {
  assert.equal(state.pending, null);
  const { cid, method } = action;
  const enabling = method === 'enable_auto_renew';
  const before = await port.inspect(cid);
  const b = before.blocks[0];
  assert.ok(before.renewalAccount === payer && before.blocks.length === 1 && b.cid === cid && b.state === 'retained');
  const auth = before.authorization;
  assert.ok(auth && auth.expiresAt > before.head + 100 && auth.remainingTransactions >= 1);
  if (enabling) {
    assert.ok(!Object.hasOwn(state.managed, cid) && b.renewal === 'eligible' && b.expiresAt! > before.head + 100);
    assert.ok(before.checks.operationsFit && before.checks.chainBytesFit && before.checks.accountBytesFit);
  } else {
    assert.ok(Object.hasOwn(state.managed, cid) && b.registration?.own && b.registration.recurring && !b.registration.paid);
  }
  const { head, nonce } = await port.nonce();
  assert.ok(head >= before.head && head <= before.head + 10 && Number.isSafeInteger(nonce) && nonce >= 0 && nonce <= 0xffffffff);
  state.pending = { cid, method, nonce, head };
  await port.persist(state);
  const height = await port.send(state.pending);
  assert.ok(Number.isSafeInteger(height) && height > head);
  const read = await port.inspect(cid),
    after = read.blocks[0];
  assert.ok(read.blockHash !== before.blockHash && read.head >= height && read.genesis === before.genesis && read.renewalAccount === payer);
  assert.ok(read.blocks.length === 1 && after.cid === cid && after.state === 'retained');
  if (enabling) {
    assert.ok(after.registration?.own && after.registration.recurring && after.registration.paid);
    state.managed[cid] = height;
  } else {
    assert.ok(after.registration === null && (after.renewal === 'eligible' || after.renewal === 'refused'));
    delete state.managed[cid];
  }
  state.pending = null;
  await port.persist(state);
}

export const renewalArgs = (cid: string) => ({ content_hash: bulletinHex(CID.parse(cid).multihash.digest) });

export function sendRenewal(client: PolkadotClient, signer: BulletinSigner, intent: Intent, signal: AbortSignal) {
  signal.throwIfAborted();
  const args = renewalArgs(intent.cid);
  const tx = client.getUnsafeApi().tx.DataRenewal[intent.method](args);
  const enable = intent.method === 'enable_auto_renew';
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(120000)]);
  return new Promise<number>((resolve, reject) => {
    let sub: { unsubscribe(): void } | undefined;
    let done = false;
    const finish = (height?: number) => {
      if (done) return;
      done = true;
      deadline.removeEventListener('abort', cancel);
      if (height === undefined) reject(new Error('Unconfirmed renewal. Reconcile intent before retry.'));
      else resolve(height);
      sub?.unsubscribe();
    };
    const cancel = () => finish();
    deadline.addEventListener('abort', cancel, { once: true });
    try {
      deadline.throwIfAborted();
      sub = tx.createSubmitAndWatch(signer.createTransaction, { nonce: intent.nonce }).subscribe({
        next(event) {
          if (event.type !== 'finalized') return;
          try {
            assert.ok(event.ok && Number.isSafeInteger(event.block.number));
            const receipts = event.events.filter(e => e.type === 'DataRenewal' && e.value.type === (enable ? 'RenewalEnabled' : 'AutoRenewalDisabled'));
            assert.equal(receipts.length, 1);
            const receipt = receipts[0].value.value as { who: string; content_hash: unknown; recurring?: boolean };
            assert.ok(receipt.who === signer.account && bulletinHex(receipt.content_hash) === args.content_hash && (!enable || receipt.recurring === true));
            finish(event.block.number);
          } catch {
            cancel();
          }
        },
        error: cancel,
        complete: cancel
      });
      if (done) sub.unsubscribe();
    } catch {
      cancel();
    }
  });
}
