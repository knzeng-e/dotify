import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cashAccessRehearsal, emptyCashJournal } from './cash-access-reconciliation.mjs';

const hex = (byte, length = 32) => `0x${byte.repeat(length)}`;
const network = { productId: 'dotify-rehearsal.dot', paymentGenesis: hex('11'), runtimeGenesis: hex('22'), assetId: 'synthetic-cash' };
const reviewedAt = Date.UTC(2026, 0, 31, 12);
const finalizedAt = reviewedAt + 2_000;
const issuedAt = reviewedAt + 3_000;
const monthEnd = Date.UTC(2026, 1, 28, 12, 0, 3);
const title = hex('aa');
const review = { status: 'review-required', allowsPlayback: false };

function quote(overrides = {}) {
  return {
    ...network,
    paymentId: hex('31'),
    payer: hex('41'),
    recipient: hex('51'),
    runtime: hex('61', 20),
    offerRevision: hex('71'),
    kind: 'month',
    releases: [title, hex('ab')],
    amount: '2000003',
    reviewedAt,
    expiresAt: reviewedAt + 10_000,
    shares: [
      { account: hex('51'), bps: 7500 },
      { account: hex('52'), bps: 2500 }
    ],
    ...overrides
  };
}

function fixture() {
  let saved = JSON.stringify(emptyCashJournal());
  let writeFails = false;
  const payments = new Map(),
    grants = new Map();
  const store = {
    read: () => JSON.parse(saved),
    write(state) {
      if (writeFails) throw new Error('simulated unavailable journal');
      saved = JSON.stringify(state);
    }
  };
  const restart = (readPayment = id => payments.get(id)) =>
    cashAccessRehearsal({
      network,
      store,
      readPayment,
      readGrant: (id, requestedRelease) => (grants.has(id) ? { requestedRelease, ...grants.get(id) } : null)
    });
  const get = id => store.read().orders.find(order => order.quote.paymentId === id);
  function payment(id, overrides = {}) {
    const { quote: q, quoteDigest } = get(id);
    const value = {
      productId: q.productId,
      paymentId: q.paymentId,
      quoteDigest,
      payer: q.payer,
      recipient: q.recipient,
      paymentGenesis: q.paymentGenesis,
      assetId: q.assetId,
      amount: q.amount,
      receiptId: hex('81'),
      settlementId: hex('91'),
      authorizedAt: reviewedAt + 1000,
      finalizedAt,
      status: 'finalized',
      canonical: true,
      ...overrides
    };
    payments.set(id, value);
    return value;
  }
  function grant(id, overrides = {}) {
    const { quote: q, quoteDigest, receipt } = get(id);
    const value = {
      quoteDigest,
      receiptId: receipt.receiptId,
      settlementId: receipt.settlementId,
      grantId: hex('a1'),
      runtimeGenesis: q.runtimeGenesis,
      runtime: q.runtime,
      payerH160: q.payerH160,
      kind: q.kind,
      releases: q.releases,
      allocations: [
        { account: hex('51'), amount: '1500003' },
        { account: hex('52'), amount: '500000' }
      ],
      issuedAt,
      startsAt: issuedAt,
      endsAt: q.kind === 'month' ? monthEnd : null,
      finalized: true,
      current: true,
      canAccess: true,
      ...overrides
    };
    grants.set(receipt.receiptId, value);
    return value;
  }
  return {
    restart,
    get,
    payment,
    grant,
    payments,
    grants,
    store,
    failWrites: () => {
      writeFails = true;
    },
    allowWrites: () => {
      writeFails = false;
    }
  };
}

test('one reviewed reference is committed before the Host request and restart only recovers it', async () => {
  const f = fixture(),
    q = quote(),
    app = f.restart();
  f.failWrites();
  await assert.rejects(app.reserve(q, reviewedAt), /unavailable journal/);
  assert.equal(f.store.read().orders.length, 0);
  f.allowWrites();
  const [first, retry] = await Promise.all([app.reserve(q, reviewedAt), app.reserve(q, reviewedAt)]);
  assert.equal(first.requestAllowed, true);
  assert.deepEqual(retry, { ...first, requestAllowed: false });
  assert.deepEqual(await f.restart().reserve(q, q.expiresAt), retry);
  await assert.rejects(app.reserve({ ...q, amount: '3000000' }, reviewedAt), /another quote/);
  await assert.rejects(app.reserve({ ...q, paymentId: hex('32') }, reviewedAt), /existing order/);
  assert.equal(f.store.read().orders.length, 1);
});

test('Host completion, inclusion and unknown finality never enable playback', async () => {
  const f = fixture(),
    q = quote(),
    app = f.restart();
  await app.reserve(q, reviewedAt);
  await app.observeHost(q.paymentId, 'completed');
  assert.deepEqual(await app.reconcile(q.paymentId, title, issuedAt), { status: 'awaiting-payment', allowsPlayback: false });
  for (const status of ['included', 'unknown']) {
    f.payment(q.paymentId, { status });
    assert.deepEqual(await app.reconcile(q.paymentId, title, issuedAt), { status: 'awaiting-payment', allowsPlayback: false });
    assert.equal(f.get(q.paymentId).receipt, null);
  }
  f.payment(q.paymentId, { canonical: false });
  assert.equal((await app.reconcile(q.paymentId, title, issuedAt)).status, 'review-required');
  assert.equal(f.get(q.paymentId).receipt, null);
});

test('an independent terminal result survives restart, late Host completion and a matching receipt and grant', async () => {
  for (const status of ['partial', 'failed', 'reverted']) {
    const f = fixture(),
      q = quote(),
      app = f.restart();
    await app.reserve(q, reviewedAt);
    f.payment(q.paymentId, { status, canonical: false, amount: status === 'partial' ? '1' : q.amount, receiptId: null, settlementId: null });
    assert.deepEqual(await app.reconcile(q.paymentId, title, issuedAt), review);
    assert.equal(f.get(q.paymentId).receipt, null);
    const recovered = f.restart();
    await recovered.observeHost(q.paymentId, 'completed');
    f.payment(q.paymentId);
    assert.deepEqual(await recovered.reconcile(q.paymentId, title, issuedAt), review);
    assert.equal(f.get(q.paymentId).receipt.receiptId, hex('81'));
    f.grant(q.paymentId);
    assert.deepEqual(await f.restart().reconcile(q.paymentId, title, issuedAt), review);
    assert.equal(f.get(q.paymentId).paymentReview, status);
    assert.equal(f.get(q.paymentId).grant, null);
    assert.equal((await recovered.reserve(q, issuedAt)).requestAllowed, false);
    await assert.rejects(recovered.reserve({ ...q, paymentId: hex('32') }, issuedAt), /existing order/);
  }
});

test('a reversal on either payment read blocks initial and previously confirmed access without erasing its bindings', async () => {
  for (const { reversalRead, confirmed, status = 'reverted' } of [
    { reversalRead: 2, confirmed: false },
    { reversalRead: 1, confirmed: true },
    { reversalRead: 2, confirmed: true },
    { reversalRead: 2, confirmed: false, status: 'finalized' },
    { reversalRead: 1, confirmed: true, status: 'finalized' },
    { reversalRead: 2, confirmed: true, status: 'finalized' }
  ]) {
    const f = fixture(),
      q = quote(),
      app = f.restart();
    await app.reserve(q, reviewedAt);
    const payment = f.payment(q.paymentId);
    await app.reconcile(q.paymentId, title, issuedAt);
    f.grant(q.paymentId);
    if (confirmed) assert.equal((await app.reconcile(q.paymentId, title, issuedAt)).allowsPlayback, true);
    const before = f.get(q.paymentId);
    let reads = 0;
    const reversing = f.restart(() => (++reads === reversalRead ? { ...payment, status, canonical: false } : payment));
    assert.deepEqual(await reversing.reconcile(q.paymentId, title, issuedAt), review);
    assert.equal(reads, reversalRead);
    assert.deepEqual(await f.restart().reconcile(q.paymentId, title, issuedAt), review);
    assert.deepEqual(f.get(q.paymentId), { ...before, paymentReview: status === 'reverted' ? 'reverted' : 'noncanonical' });
    assert.equal((await f.restart().reserve(q, issuedAt)).requestAllowed, false);
  }
});

test('an unrelated noncanonical receipt cannot freeze a previously confirmed order', async () => {
  const f = fixture();
  const q = quote();
  const app = f.restart();
  await app.reserve(q, reviewedAt);
  const payment = f.payment(q.paymentId);
  await app.reconcile(q.paymentId, title, issuedAt);
  f.grant(q.paymentId);
  for (const mismatch of [{ receiptId: hex('99') }, { settlementId: hex('33') }, { receiptId: null }, { quoteDigest: 'another quote' }]) {
    const reader = f.restart(() => ({ ...payment, ...mismatch, canonical: false }));
    assert.deepEqual(await reader.reconcile(q.paymentId, title, issuedAt), review);
    assert.equal((await f.restart().reconcile(q.paymentId, title, issuedAt)).allowsPlayback, true);
  }
});

test('a concurrent failure between receipt and grant commits blocks the queued grant', async () => {
  const f = fixture(),
    q = quote(),
    app = f.restart();
  await app.reserve(q, reviewedAt);
  const payment = f.payment(q.paymentId);
  await app.reconcile(q.paymentId, title, issuedAt);
  f.grant(q.paymentId);
  let reads = 0;
  const concurrent = f.restart(() => (++reads === 2 ? { ...payment, status: 'failed' } : payment));
  const results = await Promise.all([concurrent.reconcile(q.paymentId, title, issuedAt), concurrent.reconcile(q.paymentId, title, issuedAt)]);
  assert.deepEqual(results, [review, review]);
  assert.equal(reads, 2);
  assert.equal(f.get(q.paymentId).grant, null);
  assert.deepEqual(await f.restart().reconcile(q.paymentId, title, issuedAt), review);
});

test('a timeout, absent grant and unrelated terminal evidence do not permanently hold the order', async () => {
  const f = fixture(),
    q = quote(),
    app = f.restart();
  await app.reserve(q, reviewedAt);
  const offline = f.restart(() => {
    throw Error('payment reader timed out');
  });
  assert.deepEqual(await offline.reconcile(q.paymentId, title, issuedAt), review);
  for (const change of [
    { productId: 'other.dot' },
    { paymentId: hex('32') },
    { quoteDigest: 'another-offer' },
    { payer: hex('42') },
    { recipient: hex('53') },
    { paymentGenesis: hex('12') },
    { assetId: 'PAS' }
  ]) {
    f.payment(q.paymentId, { status: 'failed', ...change });
    assert.deepEqual(await app.reconcile(q.paymentId, title, issuedAt), review);
  }
  f.payment(q.paymentId);
  assert.equal((await f.restart().reconcile(q.paymentId, title, issuedAt)).status, 'paid-awaiting-access');
  f.grant(q.paymentId);
  for (const change of [{ receiptId: hex('82') }, { settlementId: hex('92') }]) {
    f.payment(q.paymentId, { status: 'reverted', ...change });
    assert.deepEqual(await app.reconcile(q.paymentId, title, issuedAt), review);
  }
  f.payment(q.paymentId);
  assert.deepEqual(await f.restart().reconcile(q.paymentId, title, issuedAt), { status: 'access-confirmed', allowsPlayback: true });
});

test('a terminal Host failure or partial result keeps a contradictory independent receipt under review', async () => {
  for (const hostStatus of ['failed', 'partial']) {
    const f = fixture(),
      q = quote(),
      app = f.restart();
    await app.reserve(q, reviewedAt);
    await app.observeHost(q.paymentId, hostStatus);
    assert.equal((await app.reconcile(q.paymentId, title, issuedAt)).status, 'review-required');
    f.payment(q.paymentId);
    assert.equal((await app.reconcile(q.paymentId, title, issuedAt)).status, 'review-required');
    assert.equal(f.get(q.paymentId).receipt.receiptId, hex('81'));
    f.grant(q.paymentId);
    await f.restart().observeHost(q.paymentId, 'unknown');
    assert.equal(f.get(q.paymentId).hostStatus, hostStatus);
    await app.observeHost(q.paymentId, 'completed');
    assert.equal(f.get(q.paymentId).hostStatus, 'conflicting');
    assert.equal((await app.reconcile(q.paymentId, title, issuedAt)).allowsPlayback, false);
    assert.equal(f.get(q.paymentId).grant, null);
  }
});

test('invalid quote identities, integer units, duplicate release identities and unbalanced shares are refused before reservation', async () => {
  const f = fixture(),
    app = f.restart();
  for (const change of [
    { paymentId: hex('00') },
    { productId: 'another-product.dot' },
    { assetId: 'native-PAS' },
    { runtimeGenesis: hex('23') },
    { amount: '2.00' },
    { amount: '340282366920938463463374607431768211456' },
    { releases: [title, title] },
    { shares: [{ account: hex('51'), bps: 9999 }] }
  ])
    await assert.rejects(app.reserve(quote(change), reviewedAt));
  assert.deepEqual(f.store.read(), emptyCashJournal());
});

test('a changed derived payer or duplicated journal order cannot survive a restart', async () => {
  const f = fixture(),
    app = f.restart(),
    q = quote();
  await app.reserve(q, reviewedAt);
  const original = f.store.read();
  const changed = f.store.read();
  changed.orders[0].quote.payerH160 = hex('42', 20);
  f.store.write(changed);
  assert.equal((await f.restart().reconcile(q.paymentId, title, issuedAt)).status, 'review-required');
  f.store.write({ ...original, orders: [original.orders[0], original.orders[0]] });
  await assert.rejects(f.restart().reserve(q, reviewedAt), /Duplicate reserved payment/);
});

test('independent finalized evidence must match the exact reviewed payment and time window', async () => {
  const f = fixture(),
    q = quote(),
    app = f.restart();
  await app.reserve(q, reviewedAt);
  for (const change of [
    { productId: 'another-product.dot' },
    { payer: hex('42') },
    { recipient: hex('53') },
    { amount: '2000002' },
    { assetId: 'PAS' },
    { paymentGenesis: hex('12') },
    { quoteDigest: 'another-offer' },
    { paymentId: hex('32') },
    { authorizedAt: q.expiresAt },
    { finalizedAt: issuedAt + 1 }
  ]) {
    f.payment(q.paymentId, change);
    assert.deepEqual(await app.reconcile(q.paymentId, title, issuedAt), { status: 'review-required', allowsPlayback: false });
    assert.equal(f.get(q.paymentId).receipt, null);
  }
  f.payment(q.paymentId);
  assert.equal((await app.reconcile(q.paymentId, title, issuedAt)).status, 'paid-awaiting-access');
});

test('payment survives a crash before grant read, and only the matching final and current runtime entitlement confirms access', async () => {
  const f = fixture(),
    q = quote(),
    app = f.restart();
  await app.reserve(q, reviewedAt);
  f.payment(q.paymentId);
  const interrupted = cashAccessRehearsal({
    network,
    store: f.store,
    readPayment: id => f.payments.get(id),
    readGrant: () => {
      throw Error('crash after receipt');
    }
  });
  assert.equal((await interrupted.reconcile(q.paymentId, title, issuedAt)).status, 'review-required');
  assert.equal(f.get(q.paymentId).receipt.receiptId, hex('81'));
  assert.equal(f.get(q.paymentId).grant, null);
  const recovered = f.restart();
  assert.equal((await recovered.reconcile(q.paymentId, title, issuedAt)).status, 'paid-awaiting-access');
  for (const change of [
    { payerH160: hex('42', 20) },
    { runtime: hex('62', 20) },
    { runtimeGenesis: hex('23') },
    { receiptId: hex('82') },
    { settlementId: hex('92') },
    { quoteDigest: 'old-order' },
    { releases: [title] },
    { requestedRelease: hex('ab') },
    { finalized: false },
    { current: false },
    { issuedAt: reviewedAt },
    { endsAt: monthEnd + 1 },
    { allocations: [{ account: hex('51'), amount: q.amount }] },
    {
      allocations: [
        { account: hex('51'), amount: '1500003' },
        { account: hex('53'), amount: '500000' }
      ]
    },
    {
      allocations: [
        { account: hex('51'), amount: '1500002' },
        { account: hex('52'), amount: '500001' }
      ]
    }
  ]) {
    f.grant(q.paymentId, change);
    assert.equal((await recovered.reconcile(q.paymentId, title, issuedAt)).status, 'review-required');
    assert.equal(f.get(q.paymentId).grant, null);
  }
  f.grant(q.paymentId);
  const failedGrantCommit = cashAccessRehearsal({
    network,
    store: f.store,
    readPayment: id => f.payments.get(id),
    readGrant: (id, requestedRelease) => {
      f.failWrites();
      return { requestedRelease, ...f.grants.get(id) };
    }
  });
  assert.equal((await failedGrantCommit.reconcile(q.paymentId, title, issuedAt)).allowsPlayback, false);
  assert.equal(f.get(q.paymentId).grant, null);
  f.allowWrites();
  assert.deepEqual(await recovered.reconcile(q.paymentId, title, issuedAt), { status: 'access-confirmed', allowsPlayback: true });
  assert.equal((await f.restart().reconcile(q.paymentId, title, issuedAt)).status, 'access-confirmed');
  assert.equal(f.store.read().orders.length, 1);
  assert.equal((await recovered.reconcile(q.paymentId, hex('ac'), issuedAt)).status, 'outside-offer');
});

test('receipt, settlement and runtime grant identifiers cannot be borrowed by another order', async () => {
  const f = fixture(),
    app = f.restart(),
    first = quote(),
    second = quote({ paymentId: hex('32'), payer: hex('42') });
  await app.reserve(first, reviewedAt);
  await app.reserve(second, reviewedAt);
  f.payment(first.paymentId);
  await app.reconcile(first.paymentId, title, issuedAt);
  f.grant(first.paymentId);
  await app.reconcile(first.paymentId, title, issuedAt);
  for (const change of [{ settlementId: hex('92') }, { receiptId: hex('82') }]) {
    f.payment(second.paymentId, { ...change, status: 'reverted' });
    assert.deepEqual(await app.reconcile(second.paymentId, title, issuedAt), review);
    f.payment(second.paymentId, change);
    assert.equal((await app.reconcile(second.paymentId, title, issuedAt)).status, 'review-required');
    assert.equal(f.get(second.paymentId).receipt, null);
  }
  f.payment(second.paymentId, { receiptId: hex('82'), settlementId: hex('92') });
  assert.equal((await f.restart().reconcile(second.paymentId, title, issuedAt)).status, 'paid-awaiting-access');
  f.grant(second.paymentId);
  assert.equal((await app.reconcile(second.paymentId, title, issuedAt)).status, 'review-required');
  f.grant(second.paymentId, { grantId: hex('a2') });
  assert.equal((await app.reconcile(second.paymentId, title, issuedAt)).allowsPlayback, true);
});

test('concurrent reconciliation of the same receipt claims it for only one order', async () => {
  const f = fixture(),
    app = f.restart();
  const first = quote(),
    second = quote({ paymentId: hex('32'), payer: hex('42') });
  await app.reserve(first, reviewedAt);
  await app.reserve(second, reviewedAt);
  f.payment(first.paymentId);
  f.payment(second.paymentId);
  const results = await Promise.all([app.reconcile(first.paymentId, title, issuedAt), app.reconcile(second.paymentId, title, issuedAt)]);
  assert.deepEqual(results.map(value => value.status).sort(), ['paid-awaiting-access', 'review-required']);
  assert.equal(f.store.read().orders.filter(order => order.receipt !== null).length, 1);
});

test('expiry, release withdrawal and lost finality are checked again while a separate lasting purchase survives expiry', async () => {
  const f = fixture(),
    app = f.restart(),
    month = quote(),
    track = quote({ paymentId: hex('32'), kind: 'track', releases: [title] });
  await app.reserve(month, reviewedAt);
  await app.reserve(track, reviewedAt);
  f.payment(month.paymentId);
  f.payment(track.paymentId, { receiptId: hex('82'), settlementId: hex('92') });
  await app.reconcile(month.paymentId, title, issuedAt);
  await app.reconcile(track.paymentId, title, issuedAt);
  f.grant(month.paymentId);
  f.grant(track.paymentId, { grantId: hex('a2') });
  assert.equal((await app.reconcile(month.paymentId, title, monthEnd - 1)).allowsPlayback, true);
  assert.equal((await app.reconcile(month.paymentId, title, monthEnd)).status, 'access-ended');
  assert.equal((await app.reconcile(track.paymentId, title, monthEnd)).allowsPlayback, true);
  f.grant(track.paymentId, { grantId: hex('a2'), canAccess: false });
  assert.equal((await app.reconcile(track.paymentId, title, monthEnd)).status, 'access-ended');
  f.payment(month.paymentId, { status: 'reverted' });
  assert.equal((await app.reconcile(month.paymentId, title, monthEnd)).status, 'review-required');
  assert.equal(f.get(month.paymentId).receipt.receiptId, hex('81'));
});
