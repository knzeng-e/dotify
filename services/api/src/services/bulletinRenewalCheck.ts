// Read-only, one-window rehearsal. An authorization is not consent, and
// eligibility at a finalized block is not a reservation or a receipt.
import assert from 'node:assert/strict';
import { CID } from 'multiformats/cid';
import { assessBulletinConservation, type ConservationPlan, type ConservationSnapshot } from './bulletinConservation.js';
import { bulletinBytes, bulletinHex, type BulletinCodecs } from './bulletinReceipt.js';

type Read = (method: 'state_call' | 'state_getStorage', params: unknown[]) => Promise<unknown>;
type Check = 'eligible' | 'refused' | 'registered' | 'unknown' | 'not-retained';

export async function assessRenewalAccount(
  inventoryAccount: string,
  plan: ConservationPlan,
  snapshot: ConservationSnapshot,
  { builder, constant }: BulletinCodecs,
  read: Read,
  signal: AbortSignal
) {
  const inventory = assessBulletinConservation(plan, snapshot);
  const { blockHash, authorization, head, requiredRenewalReserve } = inventory;
  const payer = plan.identity.account;
  const api = 'BulletinTransactionStorageApi';
  const canRenew = builder.buildRuntimeCall(api, 'can_renew');
  const registration = builder.buildStorage('DataRenewal', 'Renewals');
  const usage = builder.buildStorage('DataRenewal', 'PermanentStorageUsed');
  const cap = constant('DataRenewal', 'MaxPermanentStorageSize');
  const raw = bulletinBytes(await read('state_getStorage', [usage.keys.enc(), blockHash]), 8);
  const used = usage.value.dec(raw);
  assert.deepEqual(usage.value.enc(used), raw, 'Malformed chain renewal usage');
  assert.ok(typeof cap === 'bigint' && typeof used === 'bigint' && used >= 0n && used <= cap, 'Invalid chain renewal capacity');
  const chainRemaining = cap - used;

  // can_renew only tests an individual entry against the current caps. The
  // dispatch also rejects a second registration, including another payer's.
  async function check(cid: string): Promise<Check> {
    const digest = bulletinHex(CID.parse(cid).multihash.digest);
    try {
      const current = await read('state_getStorage', [registration.keys.enc(digest), blockHash]);
      if (current !== null) {
        const bytes = bulletinBytes(current, 256);
        assert.deepEqual(registration.value.enc(registration.value.dec(bytes)), bytes);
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

  const blocks = inventory.blocks.map(b => ({ ...b, renewal: 'not-retained' as Check }));
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, blocks.length) }, async () => {
      while (next < blocks.length) {
        signal.throwIfAborted();
        const block = blocks[next++];
        if (block.state === 'retained') block.renewal = await check(block.cid);
      }
    })
  );
  blocks.sort((a, b) => (a.expiresAt ?? 0) - (b.expiresAt ?? 0) || a.cid.localeCompare(b.cid));
  const counts = { eligible: 0, refused: 0, registered: 0, unknown: 0, 'not-retained': 0 };
  for (const block of blocks) counts[block.renewal]++;
  const requiredBytes = BigInt(requiredRenewalReserve.bytes);
  const grantActive = authorization !== null && authorization.expiresAt > head;
  const accountBytesFit = grantActive && BigInt(authorization.remainingRenewBytes) >= requiredBytes;
  const chainBytesFit = chainRemaining >= requiredBytes;
  // Dotify keeps its own conservative operation ceiling even on runtimes
  // where the native transaction counter is a priority signal.
  const operationsFit = grantActive && authorization.remainingTransactions >= requiredRenewalReserve.transactions;
  const fits = accountBytesFit && chainBytesFit && operationsFit && counts.eligible === blocks.length;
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
    severity: fits ? inventory.severity : 'critical',
    earliestBlockExpiry: inventory.earliestBlockExpiry,
    authorization,
    requiredRenewalReserve,
    remainingChainRenewBytes: chainRemaining.toString(),
    checks: { grantConfirmedActive: grantActive, accountBytesFit, chainBytesFit, operationsFit, allEligible: counts.eligible === blocks.length },
    counts,
    blocks
  };
}
