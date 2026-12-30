import test from 'node:test';
import assert from 'node:assert/strict';
import { toFunctionSelector, stringToHex } from 'viem';
import { inspectPersonhoodReader } from './personhood-reader-smoke.mjs';

const runtime = '0x' + '1'.repeat(40);
const catalog = { items: [{ runtimeAddress: runtime }, { runtimeAddress: runtime }] };
const head = { number: '0x1a', hash: '0x' + '2'.repeat(64) };
const none = '0x' + '0'.repeat(128);
const live = none + '0'.repeat(63) + '1';

function fixture(overrides = {}) {
  const calls = [];
  const rpc = async (method, params) => {
    calls.push({ method, params });
    if (method === 'eth_chainId') return overrides.chain ?? '0x' + (420420417).toString(16);
    if (method === 'eth_getBlockByNumber') return params[0] === 'finalized' ? (overrides.head ?? head) : (overrides.after ?? head);
    assert.equal(method, 'eth_call');
    assert.deepEqual(params[1], { blockHash: head.hash, requireCanonical: true });
    if (overrides.outage) throw new Error('RPC unavailable');
    return params[0].to === runtime ? (overrides.reader ?? live) : (overrides.direct ?? none);
  };
  return { calls, run: () => inspectPersonhoodReader(rpc, catalog) };
}

test('probes only zero and the fixed context at a single canonical hash per distinct runtime', async () => {
  const { calls, run } = fixture();
  const result = await run();
  assert.equal(result.positiveProofTested, false);
  assert.equal(result.status, 'None');
  assert.equal(result.writes, 0);
  assert.equal(result.readerLive, true);
  assert.deepEqual(result.runtimes, [runtime]);
  assert.deepEqual(
    calls.map(c => c.method),
    ['eth_chainId', 'eth_getBlockByNumber', 'eth_call', 'eth_call', 'eth_getBlockByNumber']
  );
  assert.deepEqual(calls[2].params[0], {
    to: '0x000000000000000000000000000000000a010000',
    data: toFunctionSelector('personhoodStatus(address,bytes32)') + '0'.repeat(64) + stringToHex('dotify', { size: 32 }).slice(2)
  });
  assert.equal(calls[3].params[0].data, toFunctionSelector('musicAccPersonhoodInfo(address)') + '0'.repeat(64));
  assert.deepEqual(calls[4].params, [head.number, false]);
  assert.doesNotMatch(JSON.stringify(result), /alias|0x0{40}/i);
});

test('rejects empty or invalid inventories before sending a request', async () => {
  for (const items of [[], [{ runtimeAddress: '0x' + '0'.repeat(40) }], [{ runtimeAddress: 'unknown' }]]) {
    let calls = 0;
    await assert.rejects(inspectPersonhoodReader(() => calls++, { items }));
    assert.equal(calls, 0);
  }
});

for (const [label, overrides] of [
  ['wrong chain', { chain: '0x1' }],
  ['missing finality', { head: { number: '0x1' } }],
  ['replaced block', { after: { ...head, hash: '0x' + '9'.repeat(64) } }],
  ['empty precompile', { direct: '0x' }],
  ['extra bytes', { direct: none + '00' }],
  ['unexpected alias', { direct: none.slice(0, 66) + 'f'.repeat(64) }],
  ['unsupported status', { direct: '0x' + '0'.repeat(63) + '3' + '0'.repeat(64) }],
  ['non-live reader', { reader: none + '0'.repeat(64) }],
  ['noncanonical live flag', { reader: live.slice(0, -1) + '2' }],
  ['short reader', { reader: none }],
  ['RPC failure', { outage: true }]
]) {
  test('does not report support on ' + label, async () => {
    await assert.rejects(fixture(overrides).run(), error => !/0x[a-f0-9]{64}/i.test(error.message));
  });
}
