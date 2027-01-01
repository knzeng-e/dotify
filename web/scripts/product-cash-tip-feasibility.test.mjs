import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { VersionedHostCoinPaymentDepositItem, VersionedHostCoinPaymentRefundItem } from '@parity/truapi';
import {
  decideCashWorkTip,
  inspectPaymentDeclarations,
  inspectPinnedPayments,
  interpretCashObservation,
  reportCashTipFeasibility
} from './product-cash-tip-feasibility.mjs';

const amount = 1250n; // Synthetic integer units; no asserted CASH display conversion.
const vector = JSON.parse(readFileSync(new URL('../../contracts/evm/experiments/editions/test/shared-status.json', import.meta.url), 'utf8'));
const reference = vector.item.value.value.reference;
const paymentId = '0x' + 'ab'.repeat(32);
const payee = '0x' + 'cd'.repeat(32);
const terms = {
  id: paymentId,
  payer: 'synthetic-payer',
  destination: payee,
  amount: amount.toString(),
  network: 'synthetic-network',
  asset: 'synthetic-asset',
  units: 'synthetic-unit',
  runtime: 'synthetic-runtime',
  work: 'synthetic-work'
};

// A server with a durable caller-id map models the inspected newer contract, not
// an installed device. The legacy counterexample intentionally lacks that map.
function simulatedHost() {
  const requests = new Map();
  let sent = 0;
  return {
    get sent() {
      return sent;
    },
    request(input, { loseAck = false } = {}) {
      if (requests.has(input.id)) throw new Error('AlreadyExists');
      requests.set(input.id, { ...input, status: { tag: 'Processing' } });
      sent++;
      if (loseAck) throw new Error('Channel closed after acceptance');
    },
    finish(id, status) {
      requests.get(id).status = status;
    },
    lookup(id) {
      return requests.get(id)?.status ?? { tag: 'PaymentNotFound' };
    }
  };
}
function reserve(storage, intent) {
  const saved = storage.get(intent.id);
  if (saved && saved !== JSON.stringify(intent)) throw new Error('Intent binding changed');
  storage.set(intent.id, JSON.stringify(intent));
}
function restore(storage, id, expected) {
  const saved = JSON.parse(storage.get(id));
  assert.deepEqual(saved, expected, 'Payer/payee/work/asset/network binding mismatch');
  return saved;
}

test('pinned latest SDK has caller-id recovery declarations while actual Host and settlement gates remain', async () => {
  const actual = await inspectPinnedPayments();
  assert.equal(actual.host, '0.34.0');
  assert.equal(actual.protocol, '0.31.0');
  assert.equal(actual.callerChosenId, true);
  assert.equal(actual.sdkCallerIdRequired, true);
  assert.deepEqual(actual.requestParameterTypes, ['PaymentRequest']);
  assert.deepEqual(actual.statusTags, ['ClaimedPartially', 'Completed', 'Failed', 'Processing']);
  assert.deepEqual(actual.statusLookupFields, ['id']);
  assert.ok(actual.requestErrorTags.includes('AlreadyExists'));
  const decision = decideCashWorkTip(actual);
  assert.equal(decision.decision, 'no-go');
  assert.equal(decision.blockers.length, 3);
});

test('newer declaration shape removes only the caller-id blocker, never the other gates', () => {
  const surface = inspectPaymentDeclarations(
    'interface PaymentRequest { id: HexString; amount: bigint; destination: HexString; } interface PaymentManager { requestPayment(request: PaymentRequest): Promise<void>; }',
    `
    interface HostPaymentRequest { from?: number; amount: bigint; destination: HexString; id: HexString; }
    type HostPaymentError = { tag: "AlreadyExists" } | { tag: "Rejected" };
    type HostPaymentStatusSubscribeItem = { tag: "Completed" } | { tag: "ClaimedPartially"; value: { actualClaimed: bigint } };
    interface HostPaymentStatusSubscribeRequest { id: HexString; }
  `
  );
  const decision = decideCashWorkTip(surface);
  assert.equal(surface.callerChosenId, true);
  assert.equal(decision.blockers.length, 3);
  assert.equal(decision.decision, 'no-go');
});

test('legacy lost acknowledgement leaves no recoverable Host id despite a saved local intent', () => {
  const storage = new Map();
  reserve(storage, terms);
  const legacyHost = new Map([['unreturned-host-id', { tag: 'Completed' }]]);
  const recovered = restore(storage, terms.id, terms);
  assert.equal(legacyHost.get(recovered.id), undefined);
  assert.equal(interpretCashObservation('payment', { tag: 'PaymentNotFound' }, amount).allowNewPayment, false);
});

test('caller id reserved before approval survives lost ack and tab restart without resending', () => {
  const storage = new Map();
  const host = simulatedHost();
  reserve(storage, terms);
  assert.throws(() => host.request(terms, { loseAck: true }), /Channel closed/);
  host.finish(paymentId, { tag: 'Completed' });
  const reloaded = restore(new Map(storage), paymentId, terms);
  const observation = interpretCashObservation('payment', host.lookup(reloaded.id), amount);
  assert.equal(host.sent, 1);
  assert.deepEqual(observation, { state: 'host-reported-complete', allowNewPayment: false, grantsAccess: false, verifiesWorkTip: false });
});

test('AlreadyExists is reconciled under the original id, never a fresh payment', () => {
  const host = simulatedHost();
  host.request(terms);
  assert.throws(() => host.request(terms), /AlreadyExists/);
  assert.equal(interpretCashObservation('payment', host.lookup(paymentId), amount).state, 'pending');
  assert.equal(host.sent, 1);
});

test('storage failure occurs before the simulated Host sees a request', () => {
  const host = simulatedHost();
  assert.throws(() => {
    reserve(
      {
        get: () => undefined,
        set: () => {
          throw new Error('Storage unavailable');
        }
      },
      terms
    );
    host.request(terms);
  });
  assert.equal(host.sent, 0);
});

test('recovery rejects changed payer, recipient, amount, asset units, network, runtime or work', () => {
  const storage = new Map();
  reserve(storage, terms);
  for (const key of ['payer', 'destination', 'amount', 'asset', 'units', 'network', 'runtime', 'work']) {
    assert.throws(() => restore(storage, paymentId, { ...terms, [key]: 'changed' }), /binding mismatch/);
    assert.throws(() => reserve(storage, { ...terms, [key]: 'changed' }), /binding changed/);
  }
});

test('partial payment, missing status, failure and malformed partial amounts never allow repayment', () => {
  for (const event of [
    { tag: 'ClaimedPartially', value: { actualClaimed: 1000n } },
    { tag: 'PaymentNotFound' },
    { tag: 'Failed', value: { reason: 'unknown failure stage' } },
    { tag: 'ClaimedPartially', value: { actualClaimed: amount + 1n } }
  ]) {
    const observation = interpretCashObservation('payment', event, amount);
    assert.equal(observation.allowNewPayment, false);
    assert.equal(observation.grantsAccess, false);
    assert.equal(observation.verifiesWorkTip, false);
  }
  assert.equal(interpretCashObservation('payment', { tag: 'ClaimedPartially', value: { actualClaimed: 1000n } }, amount).state, 'partial');
});

test('CoinPayment clearing references preserve partial outcomes without becoming work-tip proof', () => {
  const partial = { tag: 'Failed', value: { error: 'BadCoins', cleared: 500, reference } };
  assert.equal(interpretCashObservation('coinPayment', partial, amount).state, 'partial');
  const done = interpretCashObservation('coinPayment', { tag: 'Done', value: { cleared: 1250, reference } }, amount);
  assert.equal(done.state, 'clearing-reported-complete');
  assert.equal(done.verifiesWorkTip, false);
  assert.equal(done.grantsAccess, false);
  assert.deepEqual(partial.value.reference, reference);
  assert.equal(
    interpretCashObservation('coinPayment', { tag: 'Done', value: { cleared: Number.MAX_SAFE_INTEGER + 1, reference } }, amount).state,
    'invalid-observation'
  );
});

test('one local V1 status is byte-identical across deposit and refund streams and has no merchant authority', async () => {
  assert.equal((await inspectPinnedPayments()).protocol, vector.version);
  for (const codec of [VersionedHostCoinPaymentDepositItem, VersionedHostCoinPaymentRefundItem]) {
    // Only decode the fixed synthetic fixture after comparing all encoded bytes.
    const bytes = codec.enc(vector.item);
    assert.equal('0x' + Buffer.from(bytes).toString('hex'), vector.bytes);
    const decoded = codec.dec(bytes);
    assert.deepEqual(decoded, vector.item);
    assert.deepEqual(interpretCashObservation('coinPaymentItem', decoded, amount), {
      state: 'clearing-reported-complete',
      allowNewPayment: false,
      grantsAccess: false,
      verifiesWorkTip: false
    });
  }
});

test('both generated V1 codecs preserve incomplete states and the unsigned 32-bit upper bound', () => {
  const observations = [
    ['Clearing', { cleared: 7, clearing: 8 }, 'pending'],
    ['Failed', { error: 'Denied', cleared: 0, reference: { ...reference, leaves: [] } }, 'unresolved'],
    ['Failed', { error: 'SnipedCoins', cleared: 9, reference }, 'partial'],
    ['Done', { cleared: 0xffffffff, reference }, 'clearing-reported-complete']
  ];
  for (const codec of [VersionedHostCoinPaymentDepositItem, VersionedHostCoinPaymentRefundItem]) {
    for (const [tag, value, state] of observations) {
      const item = { tag: 'V1', value: { tag, value } };
      const checked = interpretCashObservation('coinPaymentItem', codec.dec(codec.enc(item)), 0xffffffffn);
      assert.deepEqual(checked, { state, allowNewPayment: false, grantsAccess: false, verifiesWorkTip: false });
    }
  }
});

test('decoded coin statuses reject unknown versions, malformed or repeated references, imprecise amounts and invented roles', () => {
  const item = (tag, value) => ({ tag: 'V1', value: { tag, value } });
  const done = (cleared, ref = reference) => item('Done', { cleared, reference: ref });
  const [coin, tx] = reference.leaves[0];
  for (const invalid of [
    null,
    { ...vector.item, tag: 'V2' },
    { ...vector.item, purpose: 'deposit' },
    vector.item.value,
    item('Complete', { cleared: 1250, reference }),
    item('Clearing', { cleared: 250 }),
    item('Clearing', { cleared: 42, clearing: 0x100000000 }),
    item('Failed', { cleared: 250, reference }),
    item('Failed', { cleared: 250, reference, error: 'Ok' }),
    item('Done', { cleared: 1250, reference, recipient: payee }),
    ...[1250n, 1251, 0, -1, 1.5, '1250', NaN, 0x100000000].map(n => done(n)),
    ...[
      null,
      {},
      { ...reference, root: 'x' },
      { ...reference, leaves: [] },
      {
        ...reference,
        leaves: [
          [coin, tx],
          [coin, payee]
        ]
      },
      { ...reference, leaves: [[coin]] },
      { ...reference, leaves: [[coin, tx, tx]] },
      { ...reference, leaves: [[coin, '0x00']] }
    ].map(ref => done(1250, ref))
  ]) {
    assert.deepEqual(interpretCashObservation('coinPaymentItem', invalid, amount), {
      state: 'invalid-observation',
      allowNewPayment: false,
      grantsAccess: false,
      verifiesWorkTip: false
    });
  }
  assert.equal(interpretCashObservation('coinPaymentItem', done(0x100000000), 0x100000000n).state, 'invalid-observation');
  assert.throws(() => interpretCashObservation('coinPaymentItem', vector.item, 1250));
});

test('offline report enables no rail and calls no Host, network, signer or payment', async () => {
  const report = await reportCashTipFeasibility();
  assert.equal(report.decision, 'no-go');
  for (const field of ['hostMethodsCalled', 'networkCalls', 'paymentsSubmitted']) assert.equal(report[field], 0);
  assert.equal(report.cashEnabled, false);
  assert.equal(report.nativePasChanged, false);
});

test('a newer wire declaration cannot hide an older SDK method', () => {
  const protocol = 'interface HostPaymentRequest { id: HexString; } type HostPaymentError = { tag: "AlreadyExists" };';
  const legacy = inspectPaymentDeclarations(
    'interface PaymentManager { requestPayment(amount: bigint, destination: HexString): Promise<{ id: string }>; }',
    protocol
  );
  assert.equal(legacy.protocolCallerChosenId, true);
  assert.equal(legacy.sdkCallerChosenId, false);
  assert.equal(legacy.callerChosenId, false);
  const optional = inspectPaymentDeclarations(
    'interface PaymentRequest { id?: HexString; } interface PaymentManager { requestPayment(request: PaymentRequest): Promise<void>; }',
    protocol
  );
  assert.equal(optional.callerChosenId, true);
  assert.equal(optional.sdkCallerIdRequired, false);
  assert.equal(optional.sdkCallerIdForm, 'request-object');
  assert.equal(decideCashWorkTip(optional).decision, 'no-go');
});

test('published Host SDK 0.29 can accept a caller id without requiring an SDK-wide object API', () => {
  const host = readFileSync(new URL('./fixtures/cash-host-0.29.d.ts', import.meta.url), 'utf8');
  const protocol = 'interface HostPaymentRequest { id: HexString; } type HostPaymentError = { tag: "AlreadyExists" };';
  const surface = inspectPaymentDeclarations(host, protocol);
  assert.equal(surface.callerChosenId, true);
  assert.equal(surface.sdkCallerIdRequired, false);
  assert.equal(surface.sdkCallerIdForm, 'fourth-argument');
  assert.deepEqual(surface.requestParameterTypes, ['bigint', 'HexString', 'number', 'HexString']);
  assert.equal(decideCashWorkTip(surface).decision, 'no-go');
  assert.equal(decideCashWorkTip(surface).blockers.length, 3);
});

test('an optional SDK id does not make a missing or optional wire id sufficient', () => {
  const host = 'interface PaymentManager { requestPayment(amount: bigint, destination: HexString, from?: number, id?: HexString): Promise<void>; }';
  for (const wire of ['interface HostPaymentRequest { paymentId: HexString; }', 'interface HostPaymentRequest { id?: HexString; }']) {
    const surface = inspectPaymentDeclarations(host, wire);
    assert.equal(surface.sdkCallerChosenId, true);
    assert.equal(surface.protocolCallerChosenId, false);
    assert.equal(surface.callerChosenId, false);
  }
});

test('wrong fourth argument identity/type and a non-interface manager remain unknown', () => {
  const wire = 'interface HostPaymentRequest { id: HexString; }';
  for (const host of [
    'interface PaymentManager { requestPayment(amount: bigint, destination: HexString, from?: number, memo?: HexString): Promise<void>; }',
    'interface PaymentManager { requestPayment(amount: bigint, destination: HexString, from?: number, id?: string): Promise<void>; }',
    'interface PaymentManager { requestPayment: unknown; }',
    'type PaymentManager = unknown;'
  ]) {
    assert.equal(inspectPaymentDeclarations(host, wire).sdkCallerChosenId, false);
  }
});
