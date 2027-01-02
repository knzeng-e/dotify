// The browser test replaces only the Host port. Use the actual journal and panel.
import { createRoot } from 'react-dom/client';
import { setLanguage } from '../../src/i18n/language';
import { network, trialGraph, type Digest } from '../../src/features/artist-studio/storage-trial/fixture';
import { readTrial, saveTrial, scopeForTrial, type Snapshot, type TrialPort } from '../../src/features/artist-studio/storage-trial/session';
import Trial from '../../src/features/artist-studio/storage-trial/panel';
import '../../src/styles/index.css';

if (!('testTrialPort' in window)) throw Error('A simulated Host is required');
const params = new URLSearchParams(location.search);
setLanguage(params.get('lang') === 'fr' ? 'fr' : 'en');
const closing = params.get('mode') === 'closing';
const digest = (n: number): Digest => `0x${n.toString(16).padStart(64, '0')}`;
const runtime = '0x' + '68'.repeat(20),
  owner = '0x' + '84'.repeat(20),
  publicKey = digest(42);
const now = Date.now();
const id = (closing ? 'c1' : params.get('mode') === 'store' ? '51' : '0f').repeat(16);
const option = { id, available: true, admitUntil: now + 120000, floor: 80, reserveBytes: 1000, reserveOperations: 10 };
const projection = { observedAt: now, trials: { [runtime]: option } };
const scope = scopeForTrial(projection, runtime, owner, publicKey, now)!;
const book = readTrial(scope, localStorage);
const items = trialGraph(option.id);
const inventory: Snapshot['inventory'] = Object.fromEntries(items.map(item => [item.digest, null]));
if (closing) {
  book.stage = 'closing';
  for (const [index, { digest: hash }] of items.slice(0, 2).entries()) {
    const height = 92 + index * 2;
    book.receipts.push(
      { op: 'store', hash, nonce: index * 2, after: height - 1, height, at: digest(height), tx: digest(height + 100), index: 0, storageIndex: 1 },
      { op: 'enable', hash, nonce: index * 2 + 1, after: height, height: height + 1, at: digest(height + 1), tx: digest(height + 101), index: 0 }
    );
    inventory[hash] = { height, position: 1, expires: height + 20000, registration: index === 0 ? 'none' : 'ongoing', eligible: false };
  }
} else {
  inventory[items[0].digest] = { height: 101, position: 1, expires: 20101, registration: 'none', eligible: true };
}
book.pending = { op: closing ? 'disable' : 'store', hash: items[0].digest, after: 100, nonce: 6 };
book.submission = { head: 100, at: digest(100), tx: digest(201) };
saveTrial(scope, book, localStorage);
let checks = 0,
  sends = 0;
function count() {
  document.body.dataset.calls = `${checks} receipt, ${sends} sends`;
}
const port: TrialPort = {
  async inspect() {
    return {
      genesis: network,
      head: 101,
      at: digest(101),
      publicKey,
      nonce: 7,
      grantEnd: 120000,
      retention: 20000,
      ops: 100,
      store: 5000n,
      renew: 5000n,
      shared: 5000n,
      inventory
    };
  },
  async receipt(intent, proof) {
    checks++;
    count();
    if (params.get('mode') === 'unavailable') throw Error('History missing');
    return { ...intent, index: 0, height: 101, at: digest(101), tx: proof.tx, ...(closing ? {} : { storageIndex: 1 }) };
  },
  async send() {
    sends++;
    count();
    throw Error('A read cannot submit');
  },
  destroy() {}
};
Object.assign(window, { testTrialPort: port });
createRoot(document.getElementById('root')!).render(<Trial {...{ runtime, owner, publicKey, projection }} />);
