import { digest, network, number, requireTrial, trialGraph, type Item, type Digest, type Operation } from './fixture';
import { hashBytes } from '../../../shared/utils/hash';

export type Scope = {
  id: string;
  runtime: string;
  owner: string;
  publicKey: Digest;
  observed: number;
  admitUntil: number;
  reserveBytes: number;
  reserveOperations: number;
  floor: number;
  available: boolean;
};
export type Intent = { op: Operation; hash: Digest; nonce: number; after: number };
export type Receipt = Intent & { height: number; tx: Digest; at: Digest; index: number; storageIndex?: number };
export type Entry = { height: number; position: number; expires: number; registration: 'none' | 'prepaid' | 'ongoing' | 'other'; eligible: boolean };
export type Snapshot = {
  at: Digest;
  genesis: string;
  head: number;
  publicKey: Digest;
  nonce: number;
  grantEnd: number;
  retention: number;
  ops: number;
  store: bigint;
  renew: bigint;
  shared: bigint;
  inventory: Record<Digest, Entry | null>;
};
export type Stage = 'one' | 'two' | 'second-only' | 'closing';
export type Submission = { tx: Digest; at: Digest; head: number };
export const receiptWindow = 64;
export type ReceiptChoice = { receipt: Digest };
export type Book = {
  version: 1;
  binding: Digest;
  stage: Stage;
  receipts: Receipt[];
  pending: Intent | null;
  confirmed: Receipt | null;
  submission?: Submission;
};
export type Action =
  | { kind: 'ask'; intent: Intent; item: Item }
  | { kind: 'advance'; to: Stage }
  | { kind: 'prepaid' | 'closed' | 'shortfall' | 'review' | 'uncertain' };
export type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

export function scopeForTrial(projection: unknown, runtime: string, owner: string, key: string, now: number): Scope | null {
  try {
    const { observedAt, trials } = projection as { observedAt: number; trials: Record<string, Omit<Scope, 'runtime' | 'owner' | 'observed' | 'publicKey'>> };
    runtime = runtime.toLowerCase();
    owner = owner.toLowerCase();
    const offer = trials?.[runtime];
    if (
      !offer ||
      typeof offer.available !== 'boolean' ||
      !/^0x[0-9a-f]{40}$/.test(runtime) ||
      !/^0x[0-9a-f]{40}$/.test(owner) ||
      !digest(key) ||
      !Number.isSafeInteger(observedAt) ||
      now < observedAt ||
      now - observedAt >= 600000 ||
      !Number.isSafeInteger(offer.admitUntil) ||
      !number(offer.floor) ||
      offer.floor < 1 ||
      !Number.isSafeInteger(offer.reserveBytes) ||
      offer.reserveBytes < 1 ||
      !number(offer.reserveOperations) ||
      offer.reserveOperations < 1 ||
      !/^[a-f0-9]{32}$/.test(offer.id)
    )
      return null;
    return {
      runtime,
      owner,
      observed: observedAt,
      publicKey: key,
      id: offer.id,
      reserveBytes: offer.reserveBytes,
      reserveOperations: offer.reserveOperations,
      floor: offer.floor,
      admitUntil: offer.admitUntil,
      available: offer.available
    };
  } catch {
    return null;
  }
}
function binding(s: Scope) {
  return hashBytes(new TextEncoder().encode([network, s.publicKey, s.owner, s.runtime, s.id].join('/')));
}
export function keyFor(s: Scope) {
  return 'dotify:storage-trial:v1:' + binding(s);
}
function validIntent(i: Intent, items: Item[]) {
  return !!i && ['store', 'enable', 'disable'].includes(i.op) && items.some(b => b.digest === i.hash) && number(i.nonce) && number(i.after);
}
function matches(a: Intent, b: Intent) {
  return a.op === b.op && a.hash === b.hash && a.nonce === b.nonce && a.after === b.after;
}
function validReceipt(r: Receipt, items: Item[]) {
  return (
    validIntent(r, items) &&
    digest(r.tx) &&
    digest(r.at) &&
    number(r.height) &&
    r.height > r.after &&
    number(r.index) &&
    (r.op === 'store' ? number(r.storageIndex) : r.storageIndex === undefined)
  );
}
export function readTrial(s: Scope, storage: Storage): Book {
  const raw = storage.getItem(keyFor(s));
  if (raw === null) return { version: 1, binding: binding(s), stage: 'one', receipts: [], pending: null, confirmed: null };
  return decodeTrial(s, raw);
}
function decodeTrial(s: Scope, raw: string): Book {
  requireTrial(raw.length <= 16384);
  const b: Book = JSON.parse(raw),
    items = trialGraph(s.id);
  requireTrial(
    b.version === 1 &&
      b.binding === binding(s) &&
      ['one', 'two', 'second-only', 'closing'].includes(b.stage) &&
      Array.isArray(b.receipts) &&
      b.receipts.length <= 15
  );
  let height = 0,
    nonce = -1;
  const history = new Set<string>();
  const followsHistory = (intent: Intent) =>
    intent.after >= height &&
    intent.nonce > nonce &&
    !history.has(intent.op + intent.hash) &&
    (intent.op === 'store' || history.has((intent.op === 'enable' ? 'store' : 'enable') + intent.hash));
  for (const r of b.receipts) {
    requireTrial(validReceipt(r, items) && followsHistory(r) && !history.has(r.tx));
    history.add(r.op + r.hash);
    history.add(r.tx);
    height = r.height;
    nonce = r.nonce;
  }
  requireTrial(b.pending === null || (validIntent(b.pending, items) && followsHistory(b.pending)));
  requireTrial(b.confirmed === null || (b.pending && validReceipt(b.confirmed, items) && !history.has(b.confirmed.tx) && matches(b.pending, b.confirmed)));
  // Old pending journals have no transaction digest. Only their already
  // confirmed receipts can be reconciled, never an inferred store.
  if (b.submission !== undefined) {
    const m = b.submission;
    requireTrial(
      m &&
        b.pending &&
        !b.confirmed &&
        digest(m.tx) &&
        !history.has(m.tx) &&
        digest(m.at) &&
        number(m.head) &&
        m.head >= b.pending.after &&
        m.head - b.pending.after <= 10
    );
  }
  return b;
}
export function saveTrial(s: Scope, book: Book, storage: Storage) {
  const data = JSON.stringify(book);
  // Validate the replacement before giving up the only pending checkpoint.
  decodeTrial(s, data);
  storage.setItem(keyFor(s), data);
  requireTrial(JSON.stringify(readTrial(s, storage)) === data);
}
function validSnapshot(s: Scope, b: Book, read: Snapshot, now: number) {
  requireTrial(
    read.publicKey === s.publicKey &&
      read.genesis === network &&
      digest(read.at) &&
      number(read.head) &&
      number(read.nonce) &&
      now >= s.observed &&
      now - s.observed < 600000 &&
      read.head >= s.floor &&
      number(read.grantEnd) &&
      number(read.retention) &&
      read.retention > 0 &&
      number(read.ops) &&
      [read.store, read.renew, read.shared].every(x => typeof x === 'bigint' && x >= 0n)
  );
  const latest = b.receipts[b.receipts.length - 1];
  requireTrial(!latest || (latest.height <= read.head && latest.nonce < read.nonce));
}
export function reconcile(s: Scope, b: Book, read: Snapshot, now: number): Book {
  validSnapshot(s, b, read, now);
  const r = b.confirmed;
  // Even a matching storage position cannot substitute for a finalized signer receipt.
  if (!r) return b;
  requireTrial(b.pending && matches(r, b.pending) && validReceipt(r, trialGraph(s.id)) && read.head >= r.height && read.nonce > r.nonce);
  const item = read.inventory[r.hash];
  requireTrial(item && item.expires > read.head);
  if (r.op === 'store') requireTrial(item.height === r.height && item.position === r.storageIndex);
  else if (r.op === 'enable') requireTrial(item.registration === 'prepaid' || item.registration === 'ongoing');
  else requireTrial(item.registration === 'none');
  return { ...b, receipts: [...b.receipts, r], pending: null, confirmed: null };
}
export function nextStep(s: Scope, b: Book, read: Snapshot, now: number): Action {
  validSnapshot(s, b, read, now);
  if (b.pending) return { kind: 'uncertain' };
  const items = trialGraph(s.id);
  const end = now >= s.admitUntil || !s.available;
  const active = b.stage === 'one' ? [1] : b.stage === 'two' ? [1, 2] : b.stage === 'second-only' ? [2] : [];
  const wanted = (item: Item) => item.copies.some(n => active.includes(n));
  const stores: Item[] = [],
    enables: Item[] = [],
    stops: Item[] = [];
  let prepaid = false;
  const receipt = (op: Operation, item: Item) => b.receipts.find(r => r.op === op && r.hash === item.digest);
  for (const item of items) {
    const current = read.inventory[item.digest],
      stored = receipt('store', item),
      renewal = receipt('enable', item),
      disabled = receipt('disable', item);
    if (current === null && stored && !wanted(item) && (!renewal || disabled)) continue;
    if (current === undefined || current?.registration === 'other' || !!stored !== !!current) return { kind: 'review' };
    if (current) {
      if (
        !number(current.expires) ||
        current.expires <= read.head ||
        !number(current.height) ||
        current.height > read.head ||
        !number(current.position) ||
        !stored ||
        current.height < stored.height ||
        (current.height === stored.height && current.position !== stored.storageIndex) ||
        !['none', 'prepaid', 'ongoing'].includes(current.registration)
      )
        return { kind: 'review' };
      if ((current.registration !== 'none') !== !!(renewal && !disabled)) return { kind: 'review' };
    }
    if (!wanted(item)) {
      if (current?.registration === 'prepaid') prepaid = true;
      if (current?.registration === 'ongoing') stops.push(item);
    } else if (!current) stores.push(item);
    else if (!renewal) {
      if (!current.eligible || current.expires <= read.head + 100) return { kind: 'review' };
      enables.push(item);
    } else if (disabled) return { kind: 'review' };
  }
  if (end && b.stage !== 'closing') return { kind: 'advance', to: 'closing' };
  const ask = (op: Operation, item: Item): Action => ({ kind: 'ask', intent: { op, hash: item.digest, nonce: read.nonce, after: read.head }, item });
  if (stops.length) return read.ops > 0 && read.grantEnd > read.head + 100 ? ask('disable', stops[0]) : { kind: 'shortfall' };
  if (prepaid) return { kind: 'prepaid' };
  if (!stores.length && !enables.length) {
    if (b.stage === 'closing') return { kind: 'closed' };
    return { kind: 'advance', to: b.stage === 'one' ? 'two' : b.stage === 'two' ? 'second-only' : 'closing' };
  }
  // Keep room for one recovery upload and the next complete renewal window.
  const bytes = (blocks: Item[]) => blocks.reduce((sum, i) => sum + BigInt(i.data.length), 0n);
  const renew = BigInt(s.reserveBytes) + bytes(items) + bytes([...stores, ...enables]);
  if (
    read.grantEnd <= read.head + 20000 ||
    read.store < bytes(stores) + bytes(items) + BigInt(s.reserveBytes) ||
    read.shared < renew ||
    read.renew < renew ||
    read.ops < s.reserveOperations + stores.length * 2 + enables.length + items.length * 3
  )
    return { kind: 'shortfall' };
  return stores.length ? ask('store', stores[0]) : ask('enable', enables[0]);
}

type Approval = { intent: Intent; at: Digest; expires: number; retention: number };
// Keep the journal as it was before recording the pending operation. The
// pending entry intentionally blocks *new* approvals, including on restart.
type Review = { choice: Approval; book: Book; read: Snapshot; onSubmitting: (submission: Submission) => void };
export type TrialPort = {
  inspect: (signal: AbortSignal) => Promise<Snapshot>;
  receipt: (intent: Intent, submission: Submission, read: Snapshot, signal: AbortSignal) => Promise<Receipt>;
  send: (review: Review, signal: AbortSignal) => Promise<Receipt | 'declined' | 'not-sent'>;
  destroy: () => void;
};
export function approval(step: Action, read: Snapshot, now: number): Approval | null {
  return step.kind === 'ask' ? { intent: step.intent, at: read.at, expires: now + 60000, retention: read.retention } : null;
}
export function approvedStep(choice: Approval, action: Action, read: Snapshot, now: number) {
  requireTrial(
    action.kind === 'ask' &&
      Number.isSafeInteger(choice.expires) &&
      choice.expires > now &&
      choice.expires <= now + 60000 &&
      choice.intent.op === action.intent.op &&
      choice.intent.hash === action.intent.hash &&
      choice.intent.nonce === action.intent.nonce &&
      choice.intent.after <= read.head &&
      read.head - choice.intent.after <= 10 &&
      (read.head !== choice.intent.after || choice.at === read.at) &&
      (action.intent.op === 'disable' || choice.retention === read.retention)
  );
  return action;
}
function confirm(book: Book, receipt: Receipt, s: Scope): Book {
  const { pending, submission } = book;
  requireTrial(pending && submission && validReceipt(receipt, trialGraph(s.id)) && matches(pending, receipt));
  requireTrial(submission.tx === receipt.tx && receipt.height > submission.head);
  const confirmed = { ...book, confirmed: receipt };
  delete confirmed.submission;
  return confirmed;
}

// Keep a receipt button bound to the exact local visit displayed. An older
// tab must never end up inspecting or overwriting another pending operation.
export function receiptChoice(book: Book): ReceiptChoice | null {
  return book.submission ? { receipt: hashBytes(new TextEncoder().encode(JSON.stringify(book))) } : null;
}

export async function runTrial(
  s: Scope,
  port: TrialPort,
  storage: Storage,
  choice: Approval | Stage | 'read' | ReceiptChoice,
  signal: AbortSignal,
  clock = Date.now
) {
  const fresh = async () => {
    signal.throwIfAborted();
    const r = await port.inspect(signal);
    signal.throwIfAborted();
    return r;
  };
  const before = readTrial(s, storage);
  let expected = JSON.stringify(before);
  const persist = (next: Book) => {
    requireTrial(JSON.stringify(readTrial(s, storage)) === expected);
    saveTrial(s, next, storage);
    expected = JSON.stringify(next);
  };
  if (typeof choice === 'object' && 'receipt' in choice) {
    // One explicit read on the original device. There is deliberately no
    // path from this branch to the wallet or a new approval.
    const { pending, submission } = before;
    requireTrial(pending && submission && !before.confirmed && receiptChoice(before)?.receipt === choice.receipt);
    const point = await fresh();
    validSnapshot(s, before, point, clock());
    const receipt = await port.receipt(pending, submission, point, signal);
    signal.throwIfAborted();
    const confirmed = confirm(before, receipt, s);
    const read = await fresh();
    requireTrial(receipt.height <= point.head && read.head - submission.head <= receiptWindow);
    requireTrial(read.head >= point.head && (read.head !== point.head || read.at === point.at) && read.nonce === point.nonce);
    const book = reconcile(s, confirmed, read, clock());
    const action = nextStep(s, book, read, clock());
    requireTrial(action.kind !== 'review');
    persist(book);
    return { action, book, read, approval: null };
  }
  let read = await fresh(),
    book = reconcile(s, before, read, clock());
  if (before !== book) persist(book);
  let action = nextStep(s, book, read, clock());
  if (choice !== 'read') {
    // A previous interrupt may only be reconciled by a read. Never queue another signature with it.
    requireTrial(before === book && !before.pending);
    if (typeof choice === 'string') {
      requireTrial((action.kind === 'advance' && action.to === choice) || choice === 'closing');
      book = { ...book, stage: choice };
      persist(book);
    } else {
      const { intent } = approvedStep(choice, action, read, clock());
      book = { ...book, pending: intent };
      persist(book);
      signal.throwIfAborted();
      const onSubmitting = (submission: Submission) => {
        signal.throwIfAborted();
        requireTrial(!book.submission);
        book = { ...book, submission };
        persist(book);
      };
      const result = await port.send({ choice, book: before, read, onSubmitting }, signal);
      if (result === 'declined' || result === 'not-sent') {
        book = { ...book, pending: null };
        delete book.submission;
        persist(book);
        // The account could have changed during the prompt. Return only a
        // neutral status until an explicit inspection binds a fresh account.
        return { action: { kind: result }, book: null, read: null, approval: null };
      }
      book = confirm(book, result, s);
      persist(book);
      read = await fresh();
      book = reconcile(s, book, read, clock());
      persist(book);
    }
    action = nextStep(s, book, read, clock());
  }
  return { action, book, read, approval: approval(action, read, clock()) };
}
