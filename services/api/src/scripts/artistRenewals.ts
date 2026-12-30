// Dedicated operator process. No HTTP entry point, signer fallback or
// permission to submit in the default check mode.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from 'polkadot-api';
import { getWsProvider } from 'polkadot-api/ws';
import { WebSocket } from 'ws';
import { JsonCatalogSnapshotStore } from '../services/catalog/snapshotStore.js';
import { load, save, privateDirectory, sync } from '../services/bulletinMediaState.js';
import { acquireBulletinPublisherLock } from '../services/bulletinPublisherLock.js';
import { readBulletinPublisherProfile } from '../services/bulletinPublisherProfile.js';
import { loadBulletinSigner } from '../services/bulletinPublicationSession.js';
import { checkBulletinRenewal } from '../services/bulletinConservationRpc.js';
import { createBulletinRpcTransport, type BulletinRpc } from '../services/bulletinTransport.js';
import { studioProjection } from '../services/artistRenewalStatus.js';
import { enrolledPlan } from '../services/artistRenewalInventory.js';
import {
  decideRenewals,
  enroll,
  initialJournal,
  journalSchema,
  renewalPolicySchema,
  type Journal,
  type RenewalPolicy
} from '../services/artistRenewalPolicy.js';
import { executeRenewal, sendRenewal } from '../services/artistRenewalExecution.js';

const [file, mode = '--check', ...rest] = process.argv.slice(2);
const controller = new AbortController();
const stop = () => controller.abort();
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
class BoundedSocket extends WebSocket {
  constructor(address: string) {
    super(address, { maxPayload: 5 * 1024 * 1024, perMessageDeflate: false, followRedirects: false, handshakeTimeout: 10_000 });
  }
}
const filename = 'terms.json';
async function run(policy: RenewalPolicy) {
  const writing = mode === '--apply' || mode === '--serve';
  const persist = (state: Journal) => save(policy.directory, filename, journalSchema.parse(state));
  const previous = journalSchema.parse(await load(join(policy.directory, filename)));
  const profile = await readBulletinPublisherProfile(policy.publisherFile);
  assert.notEqual(resolve(profile.directory), resolve(policy.directory));
  assert.notEqual(policy.payer, profile.account);
  assert.notEqual(resolve(profile.seedFile), resolve(policy.seedFile));
  await privateDirectory(dirname(policy.catalogFile));
  const snapshot = await new JsonCatalogSnapshotStore(policy.catalogFile).load();
  assert.ok(snapshot);
  const now = Date.now();
  const { plan, inactive, unmatched } = await enrolledPlan(policy, profile, snapshot, now);
  if (!plan) {
    assert.ok(!previous.pending && !Object.keys(previous.terms).length);
    console.log(JSON.stringify({ status: 'waiting-for-publication', unmatched: unmatched.length, writes: 0 }));
    return unmatched.length > 0;
  }
  const terms = enroll(policy, previous, plan, now, inactive);
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(600_000)]);
  const client = createClient(getWsProvider(profile.endpoint, { websocketClass: BoundedSocket as unknown as typeof globalThis.WebSocket }));
  try {
    const rpc: BulletinRpc = (method, params) => client._request(method, params);
    const read = await checkBulletinRenewal(plan, policy.payer, rpc, signal);
    const { actions, blockers } = decideRenewals(policy, terms, read);
    if (unmatched.length) blockers.push('unmatched-release');
    if (writing) {
      await persist(terms.state);
      if (policy.statusDirectory) {
        await privateDirectory(policy.statusDirectory);
        assert.ok(
          ![policy.directory, dirname(policy.seedFile), profile.directory, dirname(profile.seedFile)].some(
            path => resolve(path) === resolve(policy.statusDirectory!)
          )
        );
        await save(policy.statusDirectory, 'availability.json', studioProjection(policy, terms, plan, read, blockers));
      }
    }
    let writes = 0;
    if (writing && actions.length) {
      const identity = { genesis: policy.genesis, account: policy.payer };
      const transport = createBulletinRpcTransport({ identity, request: rpc });
      const signer = await loadBulletinSigner({ account: policy.payer, seedFile: policy.seedFile });
      try {
        const dependencies = new Map(read.blocks.map(b => [b.cid, b.bytes]));
        for (const action of actions) {
          signal.throwIfAborted();
          // Bound decision age and reread the exact dependency, registration
          // and payer counters before every explicit nonce.
          if (Date.now() - now > 240_000) {
            blockers.push('refresh-inventory');
            break;
          }
          await executeRenewal(action, terms.state, policy.payer, {
            inspect: cid =>
              checkBulletinRenewal(
                {
                  ...plan,
                  retainedReserve: { transactions: policy.maxBlocks + 1, bytes: String(BigInt(policy.maxBytes) + BigInt(dependencies.get(cid)!)) },
                  sources: [{ id: 'maintenance', kind: 'diagnostic', root: cid, blocks: [{ cid, bytes: dependencies.get(cid)! }] }]
                },
                policy.payer,
                rpc,
                signal
              ),
            nonce: () => transport.nextNonce(signal),
            persist,
            send: intent => sendRenewal(client, signer, intent, signal)
          });
          writes++;
        }
      } finally {
        signer.dispose();
      }
    }
    const report = {
      head: read.head,
      at: read.blockHash,
      observedAt: now,
      grantUntil: read.authorization?.expiresAt ?? null,
      proposed: actions.length,
      writes,
      blockers,
      unmatched: unmatched.length,
      overBudget: terms.issues.length,
      terms: Object.keys(terms.state.terms).length,
      requiredBlocks: terms.held.size,
      managed: Object.keys(terms.state.managed).length
    };
    if (writing) await save(policy.directory, 'last-pass.json', report);
    console.log(JSON.stringify(report));
    return !!blockers.length || actions.length > writes;
  } finally {
    client.destroy();
  }
}

async function main() {
  assert.ok(file && isAbsolute(file) && !rest.length && ['--init', '--check', '--apply', '--serve'].includes(mode));
  await privateDirectory(dirname(file));
  const policy = renewalPolicySchema.parse(await load(file));
  assert.notEqual(resolve(policy.directory), resolve(dirname(policy.seedFile)));
  if (mode === '--init') {
    await mkdir(policy.directory, { mode: 0o700 });
    await save(policy.directory, filename, initialJournal(policy));
    await sync(dirname(policy.directory));
    return;
  }
  const unlock = await acquireBulletinPublisherLock(policy);
  try {
    do {
      const alert = await run(policy);
      if (mode !== '--serve') {
        process.exitCode = alert ? 3 : 0;
        return;
      }
      if (!controller.signal.aborted) await delay(60_000, undefined, { signal: controller.signal });
    } while (!controller.signal.aborted);
  } finally {
    await unlock();
  }
}
try {
  await main();
} catch {
  console.error('ARTIST_RENEWAL_INCOMPLETE: inspect private inventory, grant and pending intent before resuming.');
  process.exitCode = 1;
}
