import { it, expect, vi } from 'vitest';
import { draftReading } from '../trackReading';
import { decode } from '@ipld/dag-pb';
import { expectedCall, network, trialGraph, type Item, type Digest } from './fixture';
import { approval, keyFor, nextStep, readTrial, runTrial, scopeForTrial, type Entry, type Receipt, type Scope, type Snapshot, type TrialPort } from './session';
import { checkReceipt, assertMetadata } from './verify';
import { counters, lookupItem } from './host';
const hex = (n: number): Digest => ('0x' + n.toString(16).padStart(64, '0')) as Digest;
const now = Date.UTC(2026, 11, 30);
const scope: Scope = {
  id: 'ab'.repeat(16),
  runtime: '0x' + '23'.repeat(20),
  publicKey: hex(9),
  owner: '0x' + '12'.repeat(20),
  observed: now,
  admitUntil: now + 1000000,
  reserveBytes: 1000,
  reserveOperations: 10,
  floor: 200,
  available: true
};
const graph = trialGraph(scope.id);
function setup() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => {
      values.set(k, v);
    }
  };
  const reader = (): Snapshot => ({
    at: hex(500),
    nonce: 0,
    head: 500,
    genesis: network,
    publicKey: scope.publicKey,
    grantEnd: 120000,
    retention: 10000,
    ops: 1000,
    renew: 99999n,
    store: 99999n,
    shared: 99999n,
    inventory: Object.fromEntries(graph.map(b => [b.digest, null]))
  });
  const read = reader();
  const sender: TrialPort['send'] = async ({ choice, book, read: checked, onSubmitting }) => {
    const action = nextStep(scope, book, checked, now);
    if (action.kind !== 'ask') throw Error('Expected a reviewed request');
    const { intent, item: b } = action;
    expect(intent.hash).toBe(choice.intent.hash);
    const pending = readTrial(scope, storage).pending;
    expect(pending).toEqual(intent);
    const item = read.inventory[b.digest];
    onSubmitting({ tx: hex(read.nonce + 1), at: read.at, head: read.head });
    read.nonce++;
    read.head++;
    read.at = hex(read.head);
    const r: Receipt = { ...intent, tx: hex(read.nonce), height: read.head, at: read.at, index: 4 };
    if (intent.op === 'store') {
      read.inventory[b.digest] = { height: read.head, position: 2, registration: 'none', expires: read.head + 10000, eligible: true };
      r.storageIndex = 2;
    } else item!.registration = intent.op === 'enable' ? 'prepaid' : 'none';
    return r;
  };
  const send = vi.fn(sender);
  const port: TrialPort = { inspect: vi.fn(async () => structuredClone(read)), receipt: vi.fn(), send, destroy: vi.fn() };
  const abort = new AbortController();
  const run = (choice: Parameters<typeof runTrial>[3] = 'read') => runTrial(scope, port, storage, choice, abort.signal, () => now);
  const approve = async () => {
    const result = await run();
    expect(result.approval).toBeTruthy();
    return run(result.approval!);
  };
  return { read, storage, send, port, abort, run, approve };
}
it('has two bounded DAGs and five distinct blocks with no private file or user handle', () => {
  const [cover, a, x, b, y] = graph;
  expect(graph.reduce((n, g) => n + g.data.length, 0)).toBeLessThan(512);
  for (const [sample, index] of [
    [a, x],
    [b, y]
  ]) {
    const links = decode(index.data).Links;
    expect(links.map(l => l.Hash.toString())).toEqual([cover.cid, sample.cid]);
    expect(expectedCall('store', sample).slice(0, 3)).toEqual(Uint8Array.of(40, 9, 85));
    expect(expectedCall('store', index).slice(0, 3)).toEqual(Uint8Array.of(40, 9, 112));
    expect(expectedCall('enable', index).length).toBe(34);
  }
  expect(trialGraph('09'.repeat(16)).every(b => !graph.some(g => g.cid === b.cid))).toBe(true);
  expect(() => trialGraph('random path')).toThrow();
});
it('validates a fresh operator projection, artist binding and separate per-account state', () => {
  const data = { observedAt: now, trials: { [scope.runtime]: scope } };
  const read = (when: number) => scopeForTrial(data, scope.runtime, scope.owner, scope.publicKey, when);
  expect(read(now)).toEqual(scope);
  expect(read(now - 1)).toBeNull();
  expect(read(now + 600000)).toBeNull();
  expect(scopeForTrial(data, scope.owner, scope.owner, scope.publicKey, now)).toBeNull();
  expect(keyFor(scope)).not.toContain(scope.publicKey);
  expect(keyFor(scope)).not.toBe(keyFor({ ...scope, publicKey: hex(10) }));
});
it('keeps the existing trial accessible for retirement after an artist releases a hold', async () => {
  const { approve, port, storage, abort, send, read } = setup();
  for (let i = 0; i < 6; i++) await approve();
  const projection = {
    observedAt: now,
    drafts: [{ runtime: scope.runtime, status: 'released', operations: 8, bytes: 1024, months: 6, renewals: 12 }],
    trials: { [scope.runtime]: { ...scope, available: false } }
  };
  expect(draftReading(projection, scope.runtime, now)?.status).toBe('released');
  const current = scopeForTrial(projection, scope.runtime, scope.owner, scope.publicKey, now)!;
  expect(current.available).toBe(false);
  const run = (choice: Parameters<typeof runTrial>[3] = 'read') => runTrial(current, port, storage, choice, abort.signal, () => now);
  expect((await run()).action).toEqual({ kind: 'advance', to: 'closing' });
  expect((await run('closing')).action).toEqual({ kind: 'prepaid' });
  expect(send).toHaveBeenCalledTimes(6);
  for (const item of Object.values(read.inventory))
    if (item) {
      item.registration = 'ongoing';
      item.expires += 10000;
    }
  for (let i = 0; i < 3; i++) await run((await run()).approval!);
  expect((await run()).action).toEqual({ kind: 'closed' });
  expect(send.mock.calls.slice(6).map(([row]) => row.choice.intent.op)).toEqual(['disable', 'disable', 'disable']);
});
it('charges a shared cover only once and keeps it until the last release ends', async () => {
  const { run, approve, send, read } = setup();
  await run();
  expect(send).not.toHaveBeenCalled();
  for (let i = 0; i < 6; i++) await approve();
  expect((await run()).action).toEqual({ kind: 'advance', to: 'two' });
  await run('two');
  for (let i = 0; i < 4; i++) await approve();
  expect((await run()).action).toEqual({ kind: 'advance', to: 'second-only' });
  expect((await run('second-only')).action).toEqual({ kind: 'prepaid' });
  expect(send).toHaveBeenCalledTimes(10);
  for (const b of Object.values(read.inventory)) {
    b!.registration = 'ongoing';
    b!.expires += 10000;
  }
  for (let i = 0; i < 2; i++) await approve();
  expect(read.inventory[graph[0].digest]?.registration).toBe('ongoing');
  expect((await run()).action).toEqual({ kind: 'advance', to: 'closing' });
  await run('closing');
  for (let i = 0; i < 3; i++) await approve();
  expect((await run()).action).toEqual({ kind: 'closed' });
  expect(send).toHaveBeenCalledTimes(15);
  const approved = send.mock.calls.map(([review]) => review.choice.intent);
  for (const block of graph) expect(approved.filter(i => i.hash === block.digest).map(i => i.op)).toEqual(['store', 'enable', 'disable']);
});
it('checks caps, nonce, account, chain, ledger and preview before each signature', async () => {
  for (const patch of [
    { genesis: 'wrong' },
    { publicKey: hex(2) },
    { head: 150 },
    { nonce: 5 },
    { at: hex(555) },
    { ops: 2 },
    { shared: 3n },
    { store: 3n },
    { renew: 1n },
    { retention: 9000 },
    { grantEnd: 20500 }
  ]) {
    const { run, send, read } = setup();
    const current = await run();
    Object.assign(read, patch);
    await expect(run(current.approval!)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  }
  const { run, send, storage } = setup();
  const request = (await run()).approval!;
  await expect(run({ ...request, expires: now })).rejects.toThrow();
  storage.setItem = () => {
    throw Error('full');
  };
  await expect(run(request)).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});
it('does not resume a lost submission automatically, but can reconcile a persisted finalized receipt', async () => {
  const a = setup();
  a.send.mockRejectedValueOnce(Error('unknown'));
  await expect(a.approve()).rejects.toThrow();
  expect((await a.run()).action.kind).toBe('uncertain');
  expect(a.send).toHaveBeenCalledOnce();
  const b = setup();
  const inspect = b.port.inspect;
  let count = 0;
  b.port.inspect = async s => {
    if (++count === 3) throw Error('interrupted');
    return inspect(s);
  };
  await expect(b.approve()).rejects.toThrow();
  expect(readTrial(scope, b.storage).confirmed?.storageIndex).toBe(2);
  expect((await b.run()).book?.receipts).toHaveLength(1);
  expect(b.send).toHaveBeenCalledOnce();
});
it('keeps a decline separate from submission uncertainty and refuses foreign registrations or lost managed blocks', async () => {
  const { run, approve, read, send, storage } = setup();
  send.mockResolvedValueOnce('declined');
  expect(await approve()).toEqual({ action: { kind: 'declined' }, book: null, read: null, approval: null });
  expect(readTrial(scope, storage).pending).toBeNull();
  await approve();
  const item = read.inventory[graph[0].digest]!;
  item.registration = 'other';
  expect((await run()).action.kind).toBe('review');
  expect(approval(nextStep(scope, readTrial(scope, storage), read, now), read, now)).toBeNull();
  read.inventory[graph[0].digest] = null;
  expect((await run()).action.kind).toBe('review');
});
it('reads each counter and verifies codec, size, hash, position, expiry and recurring payer', () => {
  expect(
    counters({ transactions_allowance: 3, transactions_used: 1, bytes_allowance: 100n, bytes_used: 5n, bytes_permanent_used: 17n, expires_at: 100 })
  ).toEqual({ ops: 2, store: 95n, renew: 83n, grantEnd: 100 });
  expect(() =>
    counters({ transactions_allowance: 0, transactions_used: 1, bytes_allowance: 100n, bytes_used: 0n, bytes_permanent_used: 0n, expires_at: 100 })
  ).toThrow();
  const b = graph[0];
  const row = { cid_codec: BigInt(b.codec), size: b.data.length, content_hash: b.digest, hashing: { type: 'Blake2b256' } };
  const reg = { account: 'test', recurring: true, paid: true };
  const lookup = (r: object, p?: object): Entry | null => lookupItem(b, 100, [90, 0], [r], 120, p, 'test', true);
  expect(lookup(row, reg)?.registration).toBe('prepaid');
  expect(lookup(row, { ...reg, account: 'guest' })?.registration).toBe('other');
  expect(lookup(row)?.expires).toBe(210);
  for (const patch of [{ size: 1 }, { cid_codec: 1n }, { content_hash: hex(0) }, { hashing: { type: 'fake' } }])
    expect(() => lookup({ ...row, ...patch })).toThrow();
});
it('refuses unreviewed metadata, missing dispatch success, replay, duplicates, wrong payer and changed registration', async () => {
  await expect(assertMetadata(new Uint8Array([0]))).rejects.toThrow();
  const one: Item = graph[0],
    intent = { op: 'enable' as const, hash: one.digest, nonce: 1, after: 1 };
  const system = { type: 'System', value: { type: 'ExtrinsicSuccess' } };
  const event = (who = 'mine', recurring = true) => ({
    type: 'DataRenewal',
    value: { type: 'RenewalEnabled', value: { who, recurring, content_hash: one.digest } }
  });
  const check = (events: unknown[], number = 2) =>
    checkReceipt(intent, 'mine', { ok: true, txHash: hex(1), block: { hash: hex(2), number, index: 4 }, events });
  expect(check([system, event()]).height).toBe(2);
  expect(() => check([system, event()], 1)).toThrow();
  for (const events of [[event()], [system], [system, event(), event()], [system, event('other')], [system, event('mine', false)]])
    expect(() => check(events)).toThrow();
});
