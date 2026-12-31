import { dirname } from 'node:path';
import { createClient } from 'polkadot-api';
import { getWsProvider } from 'polkadot-api/ws';
import { WebSocket } from 'ws';
import { load, privateDirectory } from '../services/bulletinMediaState.js';
import { prepareTrialReview } from '../services/artistTrialRecord.js';
import { auditArtistTrial } from '../services/artistTrialAudit.js';

const [mode, policy, file, endpoint, ...rest] = process.argv.slice(2);
let client: ReturnType<typeof createClient> | undefined;
const controller = new AbortController();
const stop = () => controller.abort();
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
try {
  if (!policy || !file || rest.length || (mode === '--offline' ? endpoint !== undefined : mode !== '--verify' || !endpoint)) throw new Error();
  await privateDirectory(dirname(policy));
  await privateDirectory(dirname(file));
  const review = prepareTrialReview(await load(policy), await load(file));
  controller.signal.throwIfAborted();
  if (mode === '--offline') {
    console.log(
      JSON.stringify({
        result: 'shape-only',
        archiveRead: false,
        checkpoint: review.approved.checkpoint,
        blocks: review.graph.length,
        signed: review.receipts.length
      })
    );
    process.exitCode = 2;
  } else {
    const url = new URL(endpoint);
    if (url.protocol !== 'wss:' || url.username || url.password || url.search || url.hash) throw new Error();
    class Socket extends WebSocket {
      constructor(address: string) {
        super(address, { maxPayload: 22 * 1024 * 1024, perMessageDeflate: false, followRedirects: false, handshakeTimeout: 10000 });
      }
    }
    client = createClient(getWsProvider(url.toString(), { websocketClass: Socket as unknown as typeof globalThis.WebSocket }));
    const selected = client;
    const report = await auditArtistTrial(review, (method, params) => selected._request(method, params), controller.signal);
    console.log(JSON.stringify(report));
  }
} catch {
  console.error('TRIAL_AUDIT_INCOMPLETE. Check the private policy, inspection, archive access and selected checkpoint. Do not retry a write.');
  process.exitCode = 1;
} finally {
  client?.destroy();
  process.removeListener('SIGINT', stop);
  process.removeListener('SIGTERM', stop);
}
