// Read-only, one-window rehearsal. An authorization is not consent, and
// eligibility at a finalized block is not a reservation or a receipt.
import assert from 'node:assert/strict';
import { CID } from 'multiformats/cid';
import { assessBulletinConservation, type ConservationPlan, type ConservationSnapshot } from './bulletinConservation.js';
import { bulletinBytes, bulletinHex, type BulletinCodecs } from './bulletinReceipt.js';

type Read = (method: 'state_call' | 'state_getStorage', params: unknown[]) => Promise<unknown>;
type Check = 'eligible' | 'refused' | 'registered' | 'unknown' | 'not-retained';

// Keep absent or unconfirmed payer balances distinct from a measured zero.
// The network-wide counter is independent of the selected account.
const missingBytes = (required: bigint, available: bigint) => (required > available ? required - available : 0n).toString();

export function payerRenewalShortfall(head: number, authorization: ConservationSnapshot['authorization'], required: ConservationPlan['retainedReserve']) {
  const active = authorization && authorization.expiresAt > head;
  return {
    dotifyOperations: active ? Math.max(0, required.transactions - authorization.remainingTransactions) : null,
    payerRenewBytes: active ? missingBytes(BigInt(required.bytes), BigInt(authorization.remainingRenewBytes)) : null
  };
}

export function renewalShortfall(
  head: number,
  authorization: ConservationSnapshot['authorization'],
  chainRemaining: bigint,
  required: ConservationPlan['retainedReserve']
) {
  return {
    ...payerRenewalShortfall(head, authorization, required),
    chainRenewBytes: missingBytes(BigInt(required.bytes), chainRemaining)
  };
}

export async function remainingRenewalBytes({ builder, constant }: BulletinCodecs, read: Read, blockHash: string) {
  const usage = builder.buildStorage('DataRenewal', 'PermanentStorageUsed');
  const cap = constant('DataRenewal', 'MaxPermanentStorageSize');
  const raw = bulletinBytes(await read('state_getStorage', [usage.keys.enc(), blockHash]), 8);
  const used = usage.value.dec(raw);
  assert.deepEqual(usage.value.enc(used), raw, 'Malformed chain renewal usage');
  assert.ok(typeof cap === 'bigint' && typeof used === 'bigint' && used >= 0n && used <= cap, 'Invalid chain renewal capacity');
  return cap - used;
}

export async function assessRenewalAccount(
  inventoryAccount: string,
  plan: ConservationPlan,
  snapshot: ConservationSnapshot,
  codecs: BulletinCodecs,
  read: Read,
  signal: AbortSignal,
  activeTerms?: ReadonlyMap<string, number>
) {
  const inventory = assessBulletinConservation(plan, snapshot);
  const { blockHash, authorization, head, requiredRenewalReserve } = inventory;
  const payer = plan.identity.account;
  const { builder } = codecs;
  const api = 'BulletinTransactionStorageApi';
  const canRenew = builder.buildRuntimeCall(api, 'can_renew');
  const registration = builder.buildStorage('DataRenewal', 'Renewals');
  const chainRemaining = await remainingRenewalBytes(codecs, read, blockHash);

  // can_renew only tests an individual entry against the current caps. The
  // dispatch also rejects a second registration, including another payer's.
  const registrations = new Map<string, { own: boolean; recurring: boolean; paid: boolean }>();
  async function check(cid: string): Promise<Check> {
    const digest = bulletinHex(CID.parse(cid).multihash.digest);
    try {
      const current = await read('state_getStorage', [registration.keys.enc(digest), blockHash]);
      if (current !== null) {
        const bytes = bulletinBytes(current, 256);
        const entry = registration.value.dec(bytes);
        assert.deepEqual(registration.value.enc(entry), bytes);
        assert.ok(typeof entry.account === 'string' && typeof entry.recurring === 'boolean' && typeof entry.paid === 'boolean');
        registrations.set(cid, { own: entry.account === payer, recurring: entry.recurring, paid: entry.paid });
        return 'registered';
      }
      const args = canRenew.args.enc([payer, { type: 'ContentHash', value: digest }]);
      const bytes = bulletinBytes(await read('state_call', [api + '_can_renew', bulletinHex(args), blockHash]), 1);
      const accepted = canRenew.value.dec(bytes);
      assert.deepEqual(canRenew.value.enc(accepted), bytes);
      assert.equal(typeof accepted, 'boolean');
      return accepted ? 'eligible' : 'refused';
    } catch {
      signal.throwIfAborted();
      return 'unknown';
    }
  }

  const absent = new Set<string>();
  const blocks = inventory.blocks.map(b => ({ ...b, renewal: 'not-retained' as Check }));
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, blocks.length) }, async () => {
      while (next < blocks.length) {
        signal.throwIfAborted();
        const block = blocks[next++];
        if (block.state === 'retained') block.renewal = await check(block.cid);
        else if (activeTerms && !activeTerms.has(block.cid) && (block.state === 'missing' || block.state === 'expired')) {
          // A sweep may still be pending. Only the artist monitor needs to
          // rule out a charge for ended titles at this exact finalized head.
          const digest = bulletinHex(CID.parse(block.cid).multihash.digest);
          try {
            const value = await read('state_getStorage', [registration.keys.enc(digest), blockHash]);
            if (value === null) absent.add(block.cid);
          } catch {
            signal.throwIfAborted();
          }
        }
      }
    })
  );
  blocks.sort((a, b) => (a.expiresAt ?? 0) - (b.expiresAt ?? 0) || a.cid.localeCompare(b.cid));
  const counts = { eligible: 0, refused: 0, registered: 0, unknown: 0, 'not-retained': 0 };
  for (const block of blocks) counts[block.renewal]++;
  const shortfall = renewalShortfall(head, authorization, chainRemaining, requiredRenewalReserve);
  const grantActive = authorization !== null && authorization.expiresAt > head;
  const accountBytesFit = shortfall.payerRenewBytes === '0';
  const chainBytesFit = shortfall.chainRenewBytes === '0';
  // Dotify keeps its own conservative operation ceiling even on runtimes
  // where the native transaction counter is a priority signal.
  const operationsFit = shortfall.dotifyOperations === 0;
  const fits = accountBytesFit && chainBytesFit && operationsFit && counts.eligible === blocks.length;
  const firstExpiry = inventory.earliestBlockExpiry;
  const nextDeadline = authorization && firstExpiry !== null ? Math.min(authorization.expiresAt, firstExpiry) : null;
  const declaredBytes = blocks.reduce((sum, block) => sum + BigInt(block.bytes), 0n);
  return {
    schema: 'dotify.bulletin.renewal-check.v1',
    scope: 'one-window-declared-dependencies',
    inventoryAccount,
    renewalAccount: payer,
    genesis: plan.identity.genesis,
    head,
    blockHash,
    writes: 0,
    bytesRetrievabilityTested: false,
    // Per-source counts include shared CIDs. Only the distinct totals below
    // describe the cost of the declared set, before applying the reserve floor.
    inventory: {
      sources: plan.sources.map(source => ({
        id: source.id,
        kind: source.kind,
        root: source.root,
        otherBlocks: source.blocks.length - 1
      })),
      uniqueBlocks: blocks.length,
      bytes: declaredBytes.toString()
    },
    severity: fits ? inventory.severity : 'critical',
    earliestBlockExpiry: firstExpiry,
    nextKnownDeadline: nextDeadline,
    warningAt: nextDeadline === null ? null : Math.max(0, nextDeadline - plan.warningBlocks),
    authorization,
    requiredRenewalReserve,
    shortfall,
    remainingChainRenewBytes: chainRemaining.toString(),
    checks: { grantConfirmedActive: grantActive, accountBytesFit, chainBytesFit, operationsFit, individuallyEligible: counts.eligible === blocks.length },
    counts,
    grantAbsent: snapshot.authorizationAbsent === true,
    blocks: blocks.map(b => ({ ...b, registration: registrations.get(b.cid) ?? null, ...(absent.has(b.cid) ? { absenceConfirmed: true } : {}) }))
  };
}
