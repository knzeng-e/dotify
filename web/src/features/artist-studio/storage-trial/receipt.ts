import { hashBytes } from '../../../shared/utils/hash';
import { digest, number, requireTrial, type Digest, type Item } from './fixture';
import { receiptWindow, type Intent, type Snapshot, type Submission } from './session';
import { assertMetadata, binary, checkReceipt, sameBytes, signedOperation } from './verify';

// All lookups stay on the original Host. System.BlockHash is read at the
// inspection's finalized head. A pruned trace is a reason to stop.
export type History = {
  blockAt: (height: number) => Promise<unknown>;
  nonceAt: (hash: Digest) => Promise<unknown>;
  header: (hash: Digest) => Promise<{ parentHash: string; number: number }>;
  metadata: (hash: Digest) => Promise<Uint8Array>;
  body: (hash: Digest) => Promise<Uint8Array[]>;
  events: (hash: Digest) => Promise<unknown>;
};

function transactionEvents(records: unknown, index: number) {
  requireTrial(Array.isArray(records) && records.length <= 16384);
  const events = [];
  for (const { phase, event } of records) {
    if (phase.type === 'Initialization' || phase.type === 'Finalization') continue;
    requireTrial(phase.type === 'ApplyExtrinsic' && number(phase.value));
    if (phase.value === index) events.push(event);
  }
  return events;
}

export async function recoverReceipt(
  account: string,
  item: Item,
  intent: Intent,
  submission: Submission,
  read: Snapshot,
  history: History,
  signal: AbortSignal
) {
  // A dedicated account can have only this one outstanding call. Use at
  // most six intermediate nonce reads and retrieve a single block body.
  signal.throwIfAborted();
  requireTrial(read.head > submission.head && read.head - submission.head <= receiptWindow && read.nonce === intent.nonce + 1);
  const block = async (height: number) => {
    const at = binary(await history.blockAt(height));
    signal.throwIfAborted();
    requireTrial(digest(at) && !/^0x0+$/.test(at));
    return { at, height };
  };
  let before = await block(submission.head);
  requireTrial(before.at === submission.at && (await history.nonceAt(before.at)) === intent.nonce);
  let after = { at: read.at, height: read.head };
  while (after.height - before.height > 1) {
    signal.throwIfAborted();
    const middle = await block(Math.floor((before.height + after.height) / 2));
    const nonce = await history.nonceAt(middle.at);
    requireTrial(nonce === intent.nonce || nonce === read.nonce);
    if (nonce === intent.nonce) before = middle;
    else after = middle;
  }

  signal.throwIfAborted();
  const header = await history.header(after.at);
  signal.throwIfAborted();
  requireTrial(header.number === after.height && header.parentHash === before.at && before.at !== after.at);
  const metadata = await history.metadata(before.at);
  await assertMetadata(metadata);
  signal.throwIfAborted();
  requireTrial(sameBytes(metadata, await history.metadata(after.at)));
  signal.throwIfAborted();

  const body = await history.body(after.at);
  requireTrial(Array.isArray(body) && body.length > 0 && body.length <= 4096);
  let index = -1;
  for (const [i, encoded] of body.entries()) {
    requireTrial(encoded instanceof Uint8Array);
    if (encoded.length > 4096 || hashBytes(encoded) !== submission.tx) continue;
    requireTrial(index < 0);
    index = i;
  }
  requireTrial(index >= 0);
  signedOperation(metadata, body[index], account, intent, item);
  signal.throwIfAborted();
  const events = transactionEvents(await history.events(after.at), index);
  signal.throwIfAborted();
  return checkReceipt(intent, account, {
    ok: events.some(event => event.type === 'System' && event.value.type === 'ExtrinsicSuccess'),
    txHash: submission.tx,
    block: { number: after.height, hash: after.at, index },
    events
  });
}
