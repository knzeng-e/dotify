// Explicit operator invocation only. No application configuration or seed file.
import { dirname, isAbsolute, resolve } from 'node:path';
import { artistForecast } from '../services/artistConservation.js';
import { canonicalCheckpointDirectory } from '../services/bulletinCheckpointFiles.js';
import { load, privateDirectory } from '../services/bulletinMediaState.js';
import { conservationPlanSchema, assessBulletinConservation } from '../services/bulletinConservation.js';
import { assertRenewalAccount, checkBulletinRenewal, readBulletinConservation, readTimedConservation } from '../services/bulletinConservationRpc.js';
import { initializeHealth, observeHealth, readHealth } from '../services/conservationHealth.js';
import { withDeadline } from '../services/deadline.js';
import { openConservationSocket } from '../services/conservationSocket.js';
import type { BulletinRpc } from '../services/bulletinTransport.js';

const args = process.argv.slice(2);
const controller = new AbortController();
const stop = () => controller.abort();
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

async function connected<T>(endpoint: string, timeout: number, read: (request: BulletinRpc, signal: AbortSignal) => Promise<T>): Promise<T> {
  return withDeadline(controller.signal, timeout, async deadline => {
    const session = await openConservationSocket(endpoint, deadline);
    try {
      const result = await read(session.request, session.signal);
      session.signal.throwIfAborted();
      deadline.throwIfAborted();
      return result;
    } finally {
      session.close();
    }
  });
}

async function health() {
  const [mode, file, directory, endpoint] = args;
  if ((mode !== '--observe' && args.length !== 3) || !file || !directory || !isAbsolute(file) || !isAbsolute(directory) || file !== resolve(file))
    throw new Error('Expected absolute inventory and health paths');
  await canonicalCheckpointDirectory(dirname(file));
  const plan = conservationPlanSchema.parse(await load(file));
  if (mode === '--init-health') return initializeHealth(directory, plan);
  if (mode === '--health') return readHealth(directory, plan);
  return observeHealth(directory, plan, async () => {
    // When the target is identifiable, even an omitted endpoint retires a pass.
    if (!endpoint || args.length !== 4) throw new Error('Expected one public WSS endpoint');
    return connected(endpoint, 60_000, (rpc, signal) => readTimedConservation(plan, rpc, signal));
  });
}

async function once() {
  const offline = args[0] === '--snapshot';
  const budget = args[0] === '--artist-budget';
  const renewal = budget || args[0] === '--renewal-account';
  const [file, endpoint, ...extra] = args.slice(offline ? 1 : renewal ? 2 : 0);
  if (!file || !endpoint || extra.length) throw new Error('Expected plan file and explicit endpoint');
  if (renewal) assertRenewalAccount(args[1]);
  await privateDirectory(dirname(file));
  const plan = conservationPlanSchema.parse(await load(file));
  if (offline) {
    await privateDirectory(dirname(endpoint));
    return assessBulletinConservation(plan, await load(endpoint));
  }
  return connected(endpoint, budget ? 300_000 : renewal ? 120_000 : 60_000, async (request, signal) => {
    if (!renewal) return assessBulletinConservation(plan, await readBulletinConservation(plan, request, signal));
    const read = await checkBulletinRenewal(plan, args[1], request, signal);
    if (!budget) return read;
    return {
      schema: 'dotify.artist-budget.v1',
      writes: 0,
      head: read.head,
      blockHash: read.blockHash,
      genesis: read.genesis,
      payer: read.renewalAccount,
      grant: read.authorization,
      grantAbsent: read.grantAbsent,
      checks: read.checks,
      severity: read.severity,
      ...artistForecast(plan, read, Date.now())
    };
  });
}

try {
  const report = ['--init-health', '--health', '--observe'].includes(args[0]) ? await health() : await once();
  controller.signal.throwIfAborted();
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = args[0] === '--init-health' || report.severity === 'ok' ? 0 : report.severity === 'warning' ? 2 : report.severity === 'critical' ? 3 : 1;
} catch {
  // Never emit arbitrary provider exceptions or private input contents.
  console.error('CONSERVATION_CHECK_INCOMPLETE: no retention guarantee. Check the explicit plan, network identity and read-only RPC.');
  process.exitCode = 1;
} finally {
  process.removeListener('SIGINT', stop);
  process.removeListener('SIGTERM', stop);
}
