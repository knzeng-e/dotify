// Offline reference model for #408. The readers and transaction store used by
// this harness are synthetic. Nothing here is an entitlement issuer or Host API.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { deriveH160 } from '@parity/product-sdk/address';

const schema = 'dotify.cash-access-rehearsal.v1';
const hex32 = /^0x[0-9a-f]{64}$/;
const hex20 = /^0x[0-9a-f]{40}$/;
const uint128 = (1n << 128n) - 1n;
const integer = value => Number.isSafeInteger(value) && value >= 0;
const identifier = (value, pattern = hex32) => typeof value === 'string' && pattern.test(value) && !/^0x0+$/.test(value);
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const terminalHostStatuses = new Set(['completed', 'partial', 'failed']);
const paymentFailures = new Set(['partial', 'failed', 'reverted']);
const needsReview = order => order.paymentReview != null || ['partial', 'failed', 'conflicting'].includes(order.hostStatus);

function units(value) {
  assert.ok(typeof value === 'string' && /^[1-9][0-9]{0,38}$/.test(value) && BigInt(value) <= uint128, 'Invalid atomic amount');
  return BigInt(value);
}

function normalizeQuote(input, network) {
  const {
    productId,
    paymentId,
    payer,
    recipient,
    paymentGenesis,
    assetId,
    runtimeGenesis,
    runtime,
    offerRevision,
    kind,
    releases,
    amount,
    reviewedAt,
    expiresAt,
    shares
  } = input;
  assert.ok(
    [paymentId, payer, recipient, paymentGenesis, runtimeGenesis, offerRevision].every(value => identifier(value)),
    'Invalid payment or account identity'
  );
  assert.ok(identifier(runtime, hex20), 'Invalid runtime address');
  assert.ok(
    productId === network.productId && paymentGenesis === network.paymentGenesis && runtimeGenesis === network.runtimeGenesis && assetId === network.assetId,
    'Wrong Product, network or asset'
  );
  units(amount);
  assert.ok(kind === 'track' || kind === 'month');
  assert.ok(Array.isArray(releases) && releases.length > 0 && releases.length <= 256 && releases.every(value => identifier(value)));
  assert.equal(new Set(releases).size, releases.length);
  assert.ok(kind !== 'track' || releases.length === 1);
  assert.ok(integer(reviewedAt) && integer(expiresAt) && expiresAt > reviewedAt);
  assert.ok(Array.isArray(shares) && shares.length > 0 && shares.length <= 32 && shares[0].account === recipient);
  assert.ok(shares.every(share => identifier(share.account) && integer(share.bps) && share.bps <= 10000));
  assert.equal(new Set(shares.map(share => share.account)).size, shares.length);
  assert.equal(
    shares.reduce((sum, share) => sum + share.bps, 0),
    10000
  );
  const payerH160 = deriveH160(Uint8Array.from(Buffer.from(payer.slice(2), 'hex'))).toLowerCase();
  return {
    productId,
    paymentId,
    payer,
    payerH160,
    recipient,
    paymentGenesis,
    assetId,
    runtimeGenesis,
    runtime,
    offerRevision,
    kind,
    releases: [...releases].sort(),
    amount,
    reviewedAt,
    expiresAt,
    shares: shares.map(({ account, bps }) => ({ account, bps }))
  };
}

// The reviewed primary beneficiary receives indivisible atomic-unit residue.
function allocations(quote) {
  const amount = units(quote.amount);
  let remainder = amount;
  const others = quote.shares.slice(1).map(({ account, bps }) => {
    const due = (amount * BigInt(bps)) / 10000n;
    remainder -= due;
    return { account, amount: due.toString() };
  });
  return [{ account: quote.recipient, amount: remainder.toString() }, ...others];
}

function firstMonthEnd(start) {
  const date = new Date(start);
  const anchor = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + 2, 0);
  date.setUTCDate(Math.min(anchor, date.getUTCDate()));
  return date.getTime();
}

function observePayment(orders, order, payment, now) {
  const q = order.quote;
  const { receipt } = order;
  if (
    !payment ||
    payment.productId !== q.productId ||
    payment.paymentId !== q.paymentId ||
    payment.quoteDigest !== order.quoteDigest ||
    payment.payer !== q.payer ||
    payment.recipient !== q.recipient ||
    payment.paymentGenesis !== q.paymentGenesis ||
    payment.assetId !== q.assetId ||
    (receipt && payment.receiptId != null && payment.receiptId !== receipt.receiptId) ||
    (receipt && payment.settlementId != null && payment.settlementId !== receipt.settlementId) ||
    orders.some(
      other => other !== order && other.receipt && (other.receipt.receiptId === payment.receiptId || other.receipt.settlementId === payment.settlementId)
    )
  )
    return null;
  // A previously bound receipt explicitly losing canonicality is a
  // contradiction even when the reader still calls the payment finalized.
  if (
    receipt &&
    payment.status === 'finalized' &&
    payment.canonical === false &&
    payment.receiptId === receipt.receiptId &&
    payment.settlementId === receipt.settlementId
  ) {
    order.paymentReview ??= 'noncanonical';
    return null;
  }
  // A partial or failed payment may lack a full amount or final receipt.
  // Keep the first attributable failure even if a later read looks successful.
  if (paymentFailures.has(payment.status)) {
    order.paymentReview ??= payment.status;
    return null;
  }
  if (
    payment.status !== 'finalized' ||
    payment.canonical !== true ||
    !identifier(payment.receiptId) ||
    !identifier(payment.settlementId) ||
    payment.amount !== q.amount ||
    !integer(payment.authorizedAt) ||
    payment.authorizedAt < q.reviewedAt ||
    payment.authorizedAt >= q.expiresAt ||
    !integer(payment.finalizedAt) ||
    payment.finalizedAt < payment.authorizedAt ||
    payment.finalizedAt > now
  )
    return null;
  return { receiptId: payment.receiptId, settlementId: payment.settlementId, finalizedAt: payment.finalizedAt };
}

function matchesGrant(order, grant, requestedRelease) {
  const q = order.quote;
  return (
    grant &&
    grant.finalized === true &&
    grant.current === true &&
    identifier(grant.grantId) &&
    grant.quoteDigest === order.quoteDigest &&
    grant.receiptId === order.receipt.receiptId &&
    grant.settlementId === order.receipt.settlementId &&
    grant.runtimeGenesis === q.runtimeGenesis &&
    grant.runtime === q.runtime &&
    grant.payerH160 === q.payerH160 &&
    grant.kind === q.kind &&
    grant.requestedRelease === requestedRelease &&
    same(grant.releases, q.releases) &&
    same(grant.allocations, allocations(q)) &&
    integer(grant.issuedAt) &&
    grant.issuedAt >= order.receipt.finalizedAt &&
    grant.startsAt === grant.issuedAt &&
    grant.endsAt === (q.kind === 'month' ? firstMonthEnd(grant.startsAt) : null)
  );
}

const result = (status, allowsPlayback = false) => ({ status, allowsPlayback });
export const emptyCashJournal = () => ({ schema, orders: [] });

/**
 * One synthetic journal owner. The harness store commits a complete snapshot
 * atomically. A production adapter would need transactional multi-process
 * uniqueness, independent finality readers and private authenticated access.
 */
export function cashAccessRehearsal({ network, store, readPayment, readGrant }) {
  assert.ok(typeof network.productId === 'string' && network.productId.length > 0);
  assert.ok(identifier(network.paymentGenesis) && identifier(network.runtimeGenesis));
  assert.ok(typeof network.assetId === 'string' && network.assetId.length > 0);
  let tail = Promise.resolve();
  function transaction(operation) {
    const task = tail.then(async () => {
      const state = JSON.parse(JSON.stringify(await store.read()));
      assert.equal(state.schema, schema);
      assert.ok(Array.isArray(state.orders));
      for (const order of state.orders) {
        const normalized = normalizeQuote(order.quote, network);
        assert.deepEqual(order.quote, normalized, 'Changed reserved quote');
        assert.equal(digest(normalized), order.quoteDigest, 'Changed reserved quote');
      }
      assert.equal(new Set(state.orders.map(order => order.quote.paymentId)).size, state.orders.length, 'Duplicate reserved payment');
      const value = await operation(state.orders);
      await store.write(state);
      return value;
    });
    tail = task.catch(() => undefined);
    return task;
  }
  function find(orders, paymentId) {
    const order = orders.find(item => item.quote.paymentId === paymentId);
    assert.ok(order, 'Unknown payment reference');
    return order;
  }
  return {
    reserve(input, now) {
      return transaction(orders => {
        const quote = normalizeQuote(input, network);
        const quoteDigest = digest(quote);
        const saved = orders.find(item => item.quote.paymentId === quote.paymentId);
        if (saved) {
          assert.equal(saved.quoteDigest, quoteDigest, 'Payment reference already bound to another quote');
          return { paymentId: quote.paymentId, quoteDigest, requestAllowed: false };
        }
        assert.ok(integer(now) && now >= quote.reviewedAt && now < quote.expiresAt, 'Quote expired');
        // A new reference must never be used to retry an unresolved purchase.
        // Renewals need their own canonical previous-period evidence and are
        // deliberately excluded from this first-month rehearsal.
        const conflicts = orders.some(
          ({ quote: previous }) =>
            previous.payer === quote.payer &&
            previous.runtime === quote.runtime &&
            previous.kind === quote.kind &&
            (quote.kind === 'month' || same(previous.releases, quote.releases))
        );
        assert.ok(!conflicts, 'Recover the existing order first');
        orders.push({ quote, quoteDigest, hostStatus: 'unknown', receipt: null, grant: null });
        return { paymentId: quote.paymentId, quoteDigest, requestAllowed: true };
      });
    },
    observeHost(paymentId, status) {
      assert.ok(['unknown', 'processing', 'completed', 'partial', 'failed'].includes(status));
      return transaction(orders => {
        const order = find(orders, paymentId);
        if (order.hostStatus === 'conflicting') return;
        if (terminalHostStatuses.has(order.hostStatus)) {
          if (terminalHostStatuses.has(status) && order.hostStatus !== status) order.hostStatus = 'conflicting';
          return;
        }
        order.hostStatus = status;
      });
    },
    reconcile(paymentId, requestedRelease, now) {
      assert.ok(integer(now));
      return transaction(async orders => {
        const order = find(orders, paymentId);
        if (!order.quote.releases.includes(requestedRelease)) return result('outside-offer');
        const payment = await readPayment(paymentId);
        const receipt = observePayment(orders, order, payment, now);
        if (!receipt) {
          const review = order.receipt || needsReview(order) || payment?.status === 'finalized' || paymentFailures.has(payment?.status);
          return result(review ? 'review-required' : 'awaiting-payment');
        }
        if (order.receipt && !same(order.receipt, receipt)) return result('review-required');
        // Persist the receipt before asking the independent runtime reader.
        order.receipt = receipt;
        return result(needsReview(order) ? 'review-required' : 'paid-awaiting-access');
      })
        .then(paymentResult => {
          if (paymentResult.status !== 'paid-awaiting-access') return paymentResult;
          return transaction(async orders => {
            const order = find(orders, paymentId);
            if (needsReview(order)) return result('review-required');
            const grant = await readGrant(order.receipt.receiptId, requestedRelease);
            // Recheck the payment after the first commit and before claiming access.
            const receipt = observePayment(orders, order, await readPayment(paymentId), now);
            if (!same(order.receipt, receipt)) return result('review-required');
            if (!grant) return result(order.grant ? 'review-required' : 'paid-awaiting-access');
            if (!matchesGrant(order, grant, requestedRelease) || grant.issuedAt > now || typeof grant.canAccess !== 'boolean') return result('review-required');
            const binding = { grantId: grant.grantId, startsAt: grant.startsAt, endsAt: grant.endsAt };
            if (order.grant && !same(order.grant, binding)) return result('review-required');
            if (orders.some(other => other !== order && other.grant?.grantId === grant.grantId)) return result('review-required');
            order.grant = binding;
            if (!grant.canAccess || (grant.endsAt !== null && now >= grant.endsAt)) return result('access-ended');
            return result('access-confirmed', true);
          });
        })
        .catch(() => result('review-required'));
    }
  };
}
