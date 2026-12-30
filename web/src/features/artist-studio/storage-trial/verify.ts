import { getDynamicBuilder, getLookupFn } from '@polkadot-api/metadata-builders';
import { Tuple, compactNumber, decAnyMetadata, extrinsicFormat, unifyMetadata } from 'bulletin-bindings';
import { bytesToHex } from 'viem';
import { digest, expectedCall, number, requireTrial, type Item } from './fixture';
import type { Intent, Receipt } from './session';

// Acceptance is restricted to the two observed encodings of the same
// reviewed DevNet runtime. Any upgrade requires rechecking calls and events.
const approved = ['0x44a55ecc123ceb96aa3074e62ac1a8d2a18427c424c0506b1532cae6819014a4', '0xeca41de15e976fe44a447e64477815fa480b34ae381abb0493362acda5bbfe2b'];
export async function assertMetadata(bytes: Uint8Array) {
  requireTrial(bytes.length > 0 && bytes.length <= 1024 * 1024);
  const checksum = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes));
  requireTrial(approved.includes(bytesToHex(new Uint8Array(checksum))));
}

export function sameBytes(a: Uint8Array, b: Uint8Array) {
  return a instanceof Uint8Array && b instanceof Uint8Array && a.length === b.length && a.every((byte, i) => b[i] === byte);
}
export function binary(v: unknown) {
  if (v instanceof Uint8Array) return bytesToHex(v);
  requireTrial(typeof v === 'string' && /^0x([a-f0-9]{2})+$/.test(v));
  return v;
}

// Decode the wallet result independently before allowing the client to
// submit. A changed nonce, tip, payer, batch or wrapped call is refused.
export function signedOperation(metadata: Uint8Array, encoded: Uint8Array, account: string, intent: Intent, item: Item) {
  requireTrial(metadata.length > 0 && metadata.length <= 1048576 && encoded.length > 0 && encoded.length <= 4096);
  const meta = unifyMetadata(decAnyMetadata(Uint8Array.from(metadata)));
  requireTrial('address' in meta.extrinsic && meta.extrinsic.version.includes(4));
  const extensions = meta.extrinsic.extensionsByVersion[0];
  requireTrial(
    extensions &&
      extensions.filter(e => e.identifier === 'CheckNonce').length === 1 &&
      extensions.filter(e => e.identifier === 'ChargeTransactionPayment').length === 1
  );
  const lookup = getLookupFn(meta),
    builder = getDynamicBuilder(lookup);
  requireTrial(lookup.call != null);
  const codec = Tuple(
    compactNumber,
    extrinsicFormat,
    builder.buildDefinition(meta.extrinsic.address),
    builder.buildDefinition(meta.extrinsic.signature),
    Tuple(...extensions.map(x => builder.buildDefinition(x.type))),
    builder.buildDefinition(lookup.call)
  );
  const decoded = codec.dec(Uint8Array.from(encoded));
  const [size, format, sender, signature, extra, call] = decoded;
  requireTrial(
    format.type === 'signed' && format.version === 4 && size === encoded.length - compactNumber.enc(size).length && sameBytes(encoded, codec.enc(decoded))
  );
  const who = typeof sender === 'string' ? sender : sender?.type === 'Id' ? sender.value : null;
  requireTrial(who === account && intent.hash === item.digest && signature?.type === 'Sr25519');
  const era = extra[extensions.findIndex(x => x.identifier === 'CheckMortality')];
  requireTrial(era && typeof era.type === 'string' && /^Mortal\d+$/.test(era.type));
  const nonce = extra[extensions.findIndex(x => x.identifier === 'CheckNonce')];
  const fee = extra[extensions.findIndex(x => x.identifier === 'ChargeTransactionPayment')];
  requireTrial(number(nonce) && nonce === intent.nonce && (fee === 0n || fee === 0));
  const pallet = intent.op === 'store' ? 'TransactionStorage' : 'DataRenewal';
  const method = intent.op === 'store' ? 'store_with_cid_config' : intent.op === 'enable' ? 'enable_auto_renew' : 'disable_auto_renew';
  requireTrial(call.type === pallet && call.value.type === method);
  const expected = expectedCall(intent.op, item);
  requireTrial(sameBytes(encoded.slice(-expected.length), expected));
}

type Event = { type: string; value: { type: string; value: Record<string, unknown> } };
export function checkReceipt(
  intent: Intent,
  account: string,
  result: { ok: boolean; txHash: string; block: { hash: string; number: number; index: number }; events: unknown[] }
): Receipt {
  const { block, events, txHash } = result;
  requireTrial(
    result.ok === true &&
      digest(txHash) &&
      digest(block.hash) &&
      number(block.number) &&
      block.number > intent.after &&
      number(block.index) &&
      Array.isArray(events)
  );
  const rows = events as Event[];
  const system = rows.filter(e => e.type === 'System' && ['ExtrinsicSuccess', 'ExtrinsicFailed'].includes(e.value.type));
  requireTrial(system.length === 1 && system[0].value.type === 'ExtrinsicSuccess');
  const matches = rows.filter(
    e =>
      (e.type === 'TransactionStorage' && e.value.type === 'Stored') ||
      (e.type === 'DataRenewal' && ['RenewalEnabled', 'AutoRenewalDisabled'].includes(e.value.type))
  );
  requireTrial(matches.length === 1);
  const { type, value } = matches[0].value;
  requireTrial(binary(value.content_hash) === intent.hash);
  const receipt = { ...intent, tx: txHash, height: block.number, at: block.hash, index: block.index };
  if (intent.op === 'store') {
    requireTrial(type === 'Stored' && number(value.index));
    return { ...receipt, storageIndex: value.index };
  }
  requireTrial(value.who === account && (intent.op === 'enable' ? type === 'RenewalEnabled' && value.recurring === true : type === 'AutoRenewalDisabled'));
  return receipt;
}
