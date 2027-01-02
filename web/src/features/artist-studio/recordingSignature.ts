// Private rehearsal only. No transport, submission, raw message signing or
// permission acquisition. The caller must independently verify enrollment,
// funding and the approved recording graph before offering ONE block.
import { awaitSignature, declinedByArtist } from './hostDecision';
import { getDynamicBuilder, getLookupFn } from '@polkadot-api/metadata-builders';
import { verify } from '@scure/sr25519';
import { AccountId, compactNumber, decAnyMetadata, u16, u32, unifyMetadata } from 'bulletin-bindings';
import { throwError } from 'rxjs';
import { CID } from 'multiformats/cid';
import { bytesToHex, concatBytes, hexToBytes } from 'viem';
import { hashBytes } from '../../shared/utils/hash';
import { network, number, digest, type Operation } from './storage-trial/fixture';
import { sameBytes } from './storage-trial/verify';

type Step = { account: string; op: Operation; cid: string; head: number; blockHash: string; nonce: number };
type Review = Step & { genesis: string; bytes: number; expiresAt: number };
type Request = Step & { call: Uint8Array; extra: Uint8Array; additional: Uint8Array; signing: Uint8Array };
type Session = {
  signal: AbortSignal;
  metadata: Uint8Array;
  // Synchronous invalidation, including leave and return to the same account.
  current: () => boolean;
  getSigner: import('@parity/product-sdk/wallet').SignerManager['getSigner'];
};
const maximum = 512 * 1024;
const pinned = '0xeca41de15e976fe44a447e64477815fa480b34ae381abb0493362acda5bbfe2b';
const era = 64;
const noBinding = (): never => {
  throw Error('A recording approval cannot request a different chain observation');
};
function requireMatch(match: unknown): asserts match {
  if (!match) throw Error('Recording approval unavailable');
}

function checkCall(review: Review, request: Request, metadata: Uint8Array) {
  const { account, op, cid, bytes, head, blockHash, nonce } = review;
  requireMatch(review.genesis === network && number(head) && head > 0 && head <= 0xffffffff - era && digest(blockHash) && number(nonce) && nonce < 0xffffffff);
  requireMatch(
    request.account === account &&
      request.head === head &&
      request.blockHash === blockHash &&
      request.nonce === nonce &&
      request.cid === cid &&
      request.op === op
  );
  requireMatch(typeof cid === 'string' && cid.length <= 128 && number(bytes) && bytes > 0 && bytes <= maximum);
  const id = CID.parse(cid);
  requireMatch(id.version === 1 && id.toString() === cid && (id.code === 85 || id.code === 112) && id.multihash.code === 0xb220 && id.multihash.size === 32);
  const hash = bytesToHex(id.multihash.digest);
  const meta = unifyMetadata(decAnyMetadata(metadata));
  const builder = getDynamicBuilder(getLookupFn(meta));
  const item = meta.pallets.find(p => p.name === 'System')?.constants.find(c => c.name === 'Version');
  requireMatch(item);
  const version: { spec_version: number; transaction_version: number } = builder.buildConstant('System', 'Version').dec(item.value);
  requireMatch(version.spec_version === 2005005 && version.transaction_version === 1);
  requireMatch(request.call instanceof Uint8Array && request.call.length <= maximum + 32);
  const call = Uint8Array.from(request.call);
  if (op === 'store') {
    const data = call.subarray(-bytes);
    requireMatch(data.length === bytes && hashBytes(data) === hash);
    const store = builder.buildCall('TransactionStorage', 'store_with_cid_config');
    const args = store.codec.enc({ data, cid: { codec: BigInt(id.code), hashing: { type: 'Blake2b256', value: undefined } } });
    requireMatch(sameBytes(call, concatBytes([Uint8Array.from(store.location), args])));
  } else {
    requireMatch(op === 'enable' || op === 'disable');
    const change = builder.buildCall('DataRenewal', op === 'enable' ? 'enable_auto_renew' : 'disable_auto_renew');
    requireMatch(sameBytes(call, concatBytes([Uint8Array.from(change.location), change.codec.enc({ content_hash: hash })])));
  }
  const extra = concatBytes([u16.enc(((head % era) << 4) | 5), compactNumber.enc(nonce), compactNumber.enc(0), Uint8Array.of(0)]);
  const additional = concatBytes([
    u32.enc(version.spec_version),
    u32.enc(version.transaction_version),
    hexToBytes(network),
    hexToBytes(blockHash),
    Uint8Array.of(0)
  ]);
  const payload = concatBytes([call, extra, additional]);
  const signing = payload.length > 256 ? hexToBytes(hashBytes(payload)) : payload;
  requireMatch(sameBytes(request.extra, extra) && sameBytes(request.additional, additional) && sameBytes(request.signing, signing));
  return { call, extra, signing };
}

function verifiedReply(hex: string, key: Uint8Array, { call, extra, signing }: ReturnType<typeof checkCall>) {
  const prefix = concatBytes([Uint8Array.of(0x84, 0), key, Uint8Array.of(1)]);
  const size = prefix.length + 64 + extra.length + call.length;
  const start = concatBytes([compactNumber.enc(size), prefix]);
  requireMatch(typeof hex === 'string' && hex.length === 2 + (start.length + 64 + extra.length + call.length) * 2 && /^0x[0-9a-fA-F]+$/.test(hex));
  const result = hexToBytes(hex as `0x${string}`);
  const after = start.length + 64;
  requireMatch(
    sameBytes(result.subarray(0, start.length), start) &&
      sameBytes(result.subarray(after, after + extra.length), extra) &&
      sameBytes(result.subarray(after + extra.length), call) &&
      verify(signing, result.subarray(start.length, after), key)
  );
  return result;
}

/** One deliberate decision. A disconnect invalidates the response, even if a
 * Host dialog already opened. The writer must still check the envelope and
 * finalized allowance and persist its intent before it can broadcast. */
export function recordingApproval(approved: Review, session: Session) {
  const step = { ...approved };
  if (Number.isSafeInteger(step.expiresAt)) step.expiresAt = Math.min(step.expiresAt, Date.now() + 60_000);
  const { signal } = session;
  let used = false;
  const current = () => {
    requireMatch(!signal.aborted && Number.isSafeInteger(step.expiresAt) && Date.now() < step.expiresAt && session.current() === true);
    const signer = session.getSigner();
    requireMatch(
      signer &&
        signer.publicKey instanceof Uint8Array &&
        signer.publicKey.length === 32 &&
        signer.publicKey.some(n => n !== 0) &&
        !signer.publicKey.subarray(20).every(n => n === 0xee) &&
        !['5DDa6Wx3AV7UNCF7rf7dvHuU29Q6scojoQMohpMnCUiQN7BJ', '5DnPdzxJWgfFuh1VYzpvz2TzU8BhPzfGKSzsDhGEkhvXEdca'].includes(step.account) &&
        AccountId(42).dec(signer.publicKey) === step.account
    );
    return signer;
  };
  return async (request: Request): Promise<Uint8Array | 'declined' | 'unavailable'> => {
    if (used) return 'unavailable';
    used = true;
    try {
      current();
      requireMatch(session.metadata instanceof Uint8Array && session.metadata.length <= 1024 * 1024);
      const metadata = Uint8Array.from(session.metadata);
      requireMatch(bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', metadata))) === pinned);
      const checked = checkCall(step, request, metadata);
      const signer = current();
      const key = Uint8Array.from(signer.publicKey);
      let hex: string;
      try {
        hex = await awaitSignature(signal, step.expiresAt, () => {
          return current()(
            {
              version: 1,
              signer: step.account,
              callData: bytesToHex(checked.call),
              extensions: [],
              txExtVersion: 0,
              context: { metadata: bytesToHex(metadata), genesisHash: network, bestBlockHeight: step.head, bestBlockHash: step.blockHash, token: null }
            },
            { nonce: step.nonce, tip: 0n, mortality: { mortal: true, period: era, at: { number: step.head, hash: step.blockHash } } },
            {
              // The SDK destructures this stream even with explicit mortality.
              // Any attempt to subscribe would fetch an unreviewed anchor.
              blocks: throwError(noBinding),
              call: noBinding,
              hasher: noBinding
            },
            false
          );
        });
      } catch (error) {
        current();
        return declinedByArtist(error) ? 'declined' : 'unavailable';
      }
      current();
      return verifiedReply(hex, key, checked);
    } catch {
      return 'unavailable';
    }
  };
}
