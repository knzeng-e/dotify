// W17 negative control only. Never take a listener address, sign, or persist aliases.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { encodeFunctionData, getAddress, parseAbi, stringToHex, zeroAddress } from 'viem';
import { musicAccessAbi } from '../src/generated/contracts/musicAccess.ts';

const chainId = 420420417;
const endpoint = 'https://eth-rpc-testnet.polkadot.io/';
const precompile = '0x000000000000000000000000000000000a010000';
const context = stringToHex('dotify', { size: 32 });
// External IPersonhood interface. The artist call below uses the generated Dotify ABI.
const directCall = encodeFunctionData({
  abi: parseAbi(['function personhoodStatus(address, bytes32) view returns (uint8, bytes32)']),
  functionName: 'personhoodStatus',
  args: [zeroAddress, context]
});
const artistCall = encodeFunctionData({ abi: musicAccessAbi, functionName: 'musicAccPersonhoodInfo', args: [zeroAddress] });
const none = '0x' + '0'.repeat(128);
const liveNone = none + '0'.repeat(63) + '1';

export async function inspectPersonhoodReader(rpc, catalog) {
  const runtimes = [...new Set(catalog.items.map(item => getAddress(item.runtimeAddress)))];
  if (!runtimes.length || runtimes.length > 32 || runtimes.includes(zeroAddress)) throw new Error('Invalid frozen runtime inventory');
  if ((await rpc('eth_chainId', [])) !== '0x' + chainId.toString(16)) throw new Error('Unexpected EVM chain');
  const head = await rpc('eth_getBlockByNumber', ['finalized', false]);
  if (
    !/^0x[0-9a-f]{64}$/i.test(head?.hash) ||
    /^0x0+$/.test(head.hash) ||
    !/^0x[1-9a-f][0-9a-f]*$/i.test(head.number) ||
    !Number.isSafeInteger(Number(head.number))
  ) {
    throw new Error('Missing finalized block');
  }
  const block = { blockHash: head.hash, requireCanonical: true };
  const read = (to, data) => rpc('eth_call', [{ to, data }, block]);
  // Exact wire lengths and words, including a zero alias and the supported flag.
  // Never print unexpected responses. This control must not discover real identities.
  if ((await read(precompile, directCall)) !== none) throw new Error('Unexpected precompile control');
  for (const runtime of runtimes) {
    if ((await read(runtime, artistCall)) !== liveNone) throw new Error('Unexpected artist reader control');
  }
  const canonical = await rpc('eth_getBlockByNumber', [head.number, false]);
  if (canonical?.hash !== head.hash || canonical.number !== head.number) throw new Error('Finalized block changed');
  return {
    scope: 'zero-address-control',
    chainId,
    height: Number(head.number),
    hash: head.hash,
    context: 'dotify',
    runtimes,
    status: 'None',
    readerLive: true,
    positiveProofTested: false,
    writes: 0
  };
}

async function run() {
  if (process.argv.length !== 2) throw new Error('No arguments accepted');
  const profile = readFileSync(new URL('../.env.product-devnet', import.meta.url), 'utf8');
  if (profile.match(/^VITE_ETH_RPC_URL=(.+)$/m)?.[1]?.trim() !== endpoint) throw new Error('Review the Product RPC profile');
  const catalog = JSON.parse(readFileSync(new URL('../fixtures/product-devnet-catalog.json', import.meta.url), 'utf8'));
  const signal = globalThis.AbortSignal.timeout(45_000);
  let requestId = 0;
  async function rpc(method, params) {
    const id = ++requestId;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      redirect: 'error',
      signal
    });
    if (!response.ok) throw new Error('HTTP failure');
    const body = await response.json();
    if (body?.jsonrpc !== '2.0' || body.id !== id || body.error || body.result == null) throw new Error('RPC failure');
    return body.result;
  }
  console.log(JSON.stringify(await inspectPersonhoodReader(rpc, catalog), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch(() => {
    console.error('Unable to confirm the zero-address reader on the finalized Product network. No verification established.');
    process.exitCode = 1;
  });
}
