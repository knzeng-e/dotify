// Explicit operator invocation only. No application configuration or seed file.
import { artistForecast } from '../services/artistConservation.js';
import { dirname } from 'node:path';
import { createClient } from 'polkadot-api';
import { getWsProvider } from 'polkadot-api/ws';
import { WebSocket } from 'ws';
import { load, privateDirectory } from '../services/bulletinMediaState.js';
import { conservationPlanSchema, assessBulletinConservation } from '../services/bulletinConservation.js';
import { assertRenewalAccount, checkBulletinRenewal, readBulletinConservation } from '../services/bulletinConservationRpc.js';
import type { BulletinRpc } from '../services/bulletinTransport.js';

const args = process.argv.slice(2);
const offline = args[0] === '--snapshot';
const budget = args[0] === '--artist-budget';
const renewal = budget || args[0] === '--renewal-account';
const [file, endpoint, ...extra] = args.slice(offline ? 1 : renewal ? 2 : 0);
let client: ReturnType<typeof createClient> | undefined;
const controller = new AbortController();
const stop = () => controller.abort();
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
try {
  if (!file || !endpoint || extra.length) throw new Error('Expected plan file and explicit endpoint');
  if (renewal) assertRenewalAccount(args[1]);
  await privateDirectory(dirname(file));
  const plan = conservationPlanSchema.parse(await load(file));
  let report;
  if (offline) {
    await privateDirectory(dirname(endpoint));
    report = assessBulletinConservation(plan, await load(endpoint));
  } else {
    const url = new URL(endpoint);
    if (url.protocol !== 'wss:' || url.username || url.password || url.search || url.hash)
      throw new Error('Expected explicit public wss endpoint without credentials');
    class BoundedSocket extends WebSocket {
      constructor(address: string) {
        super(address, { maxPayload: 5 * 1024 * 1024, perMessageDeflate: false, followRedirects: false, handshakeTimeout: 10_000 });
      }
    }
    client = createClient(getWsProvider(url.toString(), { websocketClass: BoundedSocket as unknown as typeof globalThis.WebSocket }));
    const selected = client;
    const request: BulletinRpc = (method, params) => selected._request(method, params);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(budget ? 300_000 : renewal ? 120_000 : 60_000)]);
    if (renewal) {
      const read = await checkBulletinRenewal(plan, args[1], request, signal);
      report = budget
        ? {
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
          }
        : read;
    } else report = assessBulletinConservation(plan, await readBulletinConservation(plan, request, signal));
  }
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.severity === 'ok' ? 0 : report.severity === 'warning' ? 2 : 3;
} catch {
  // Never emit arbitrary provider exceptions or private input contents.
  console.error('CONSERVATION_CHECK_INCOMPLETE: no retention guarantee. Check the explicit plan, network identity and read-only RPC.');
  process.exitCode = 1;
} finally {
  client?.destroy();
  process.removeListener('SIGINT', stop);
  process.removeListener('SIGTERM', stop);
}
