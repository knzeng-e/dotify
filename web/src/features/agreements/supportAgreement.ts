import { getAddress, hexToBytes, isAddress, keccak256, stringToHex, toHex, verifyMessage, zeroAddress, zeroHash, type Address, type Hex } from 'viem';
import type { KeyRequestSigner } from '../../services/keyService';

const schema = 'dotify.track-support-agreement.v1';
export type SupportTerms = {
  chainId: number;
  runtime: Address;
  recording: Hex;
  artist: Address;
  collaborator: Address;
  collaboratorBps: number;
  asset: 'native' | 'cash-devnet';
  revision: number;
  previous: Hex;
  salt: Hex;
};
type Approval = { account: Address; scheme: 'eip191'; signature: Hex } | { account: Address; scheme: 'product-sr25519-v1'; publicKey: Hex; signature: Hex };
export type SupportAgreement = { schema: typeof schema; terms: SupportTerms; approvals: Approval[] };

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Invalid agreement file.');
  return value as Record<string, unknown>;
}
function address(value: unknown): Address {
  if (typeof value !== 'string' || !isAddress(value) || value.toLowerCase() === zeroAddress) throw new Error('A valid receiving account is required.');
  return getAddress(value);
}
function word(value: unknown): Hex {
  if (typeof value !== 'string' || !/^0x[0-9a-f]{64}$/i.test(value)) throw new Error('Invalid release or revision reference.');
  return value.toLowerCase() as Hex;
}
function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) throw new Error('Invalid network, revision or share.');
  return value;
}
function termsOf(input: unknown): SupportTerms {
  const t = object(input);
  const asset = t.asset;
  if (asset !== 'native' && asset !== 'cash-devnet') throw new Error('Unrecognized payment asset.');
  const terms = {
    chainId: integer(t.chainId, 1, Number.MAX_SAFE_INTEGER),
    runtime: address(t.runtime),
    recording: word(t.recording),
    artist: address(t.artist),
    collaborator: address(t.collaborator),
    collaboratorBps: integer(t.collaboratorBps, 1, 9999),
    asset,
    revision: integer(t.revision, 1, Number.MAX_SAFE_INTEGER),
    previous: word(t.previous),
    salt: word(t.salt)
  } satisfies SupportTerms;
  if (terms.artist === terms.collaborator || terms.runtime === terms.collaborator || terms.recording === zeroHash || terms.salt === zeroHash)
    throw new Error('Choose a distinct collaborator and a registered recording.');
  if ((terms.revision === 1) !== (terms.previous === zeroHash)) throw new Error('The previous agreement reference does not match this revision.');
  if (asset === 'cash-devnet' && terms.chainId !== 420420417) throw new Error('CASH qualification requires the Paseo artist runtime.');
  return terms;
}
export function agreementDigest(terms: SupportTerms): Hex {
  return keccak256(stringToHex(JSON.stringify([schema, termsOf(terms)])));
}
function message(terms: SupportTerms) {
  // A fresh salt keeps private percentages and collaborators out of Host transport payloads.
  return [
    'Dotify',
    'Accept track support allocation',
    'Scope: voluntary solo and Room track tips; remainder to the artist after collaborator rounding',
    'Agreement: ' + agreementDigest(terms)
  ].join('\n');
}
export function proposeAgreement(input: Omit<SupportTerms, 'revision' | 'previous' | 'salt'>, prior?: SupportAgreement): SupportAgreement {
  if (
    prior &&
    (prior.approvals.length !== 2 ||
      prior.terms.runtime.toLowerCase() !== input.runtime.toLowerCase() ||
      prior.terms.recording !== input.recording ||
      prior.terms.chainId !== input.chainId ||
      prior.terms.asset !== input.asset ||
      prior.terms.artist.toLowerCase() !== input.artist.toLowerCase() ||
      prior.terms.collaborator.toLowerCase() !== input.collaborator.toLowerCase())
  )
    throw new Error('Revise the jointly signed agreement for the same recording and parties.');
  return {
    schema,
    terms: termsOf({
      ...input,
      revision: prior ? prior.terms.revision + 1 : 1,
      previous: prior ? agreementDigest(prior.terms) : zeroHash,
      salt: toHex(crypto.getRandomValues(new Uint8Array(32)))
    }),
    approvals: []
  };
}
async function approvalOf(input: unknown, terms: SupportTerms): Promise<Approval> {
  const p = object(input);
  const account = address(p.account);
  if (account !== terms.artist && account !== terms.collaborator) throw new Error('This approval is from another account.');
  if (typeof p.signature !== 'string' || !/^0x(?:[\da-f]{2}){64,65}$/i.test(p.signature)) throw new Error('Invalid approval signature.');
  const signature = p.signature as Hex;
  const text = message(terms);
  if (p.scheme === 'eip191' && (await verifyMessage({ address: account, message: text, signature }))) return { account, signature, scheme: p.scheme };
  if (p.scheme === 'product-sr25519-v1') {
    const publicKey = word(p.publicKey);
    if (!publicKey.endsWith('ee'.repeat(12)) && getAddress('0x' + keccak256(publicKey).slice(-40)) === account) {
      const { verify } = await import('@scure/sr25519');
      const bytes = hexToBytes(signature);
      const raw = bytes.length === 65 && bytes[0] === 1 ? bytes.slice(1) : bytes;
      if (raw.length === 64 && [text, '<Bytes>' + text + '</Bytes>'].some(payload => verify(new TextEncoder().encode(payload), raw, hexToBytes(publicKey))))
        return { account, scheme: p.scheme, publicKey, signature };
    }
  }
  throw new Error('The signature does not verify for this agreement.');
}
export async function readAgreement(json: string): Promise<SupportAgreement> {
  if (json.length > 8192) throw new Error('Agreement exceeds 8 KiB.');
  const data = object(JSON.parse(json));
  if (data.schema !== schema || !Array.isArray(data.approvals) || data.approvals.length > 2) throw new Error('Unrecognized agreement file.');
  const terms = termsOf(data.terms);
  const approvals = await Promise.all(data.approvals.map(item => approvalOf(item, terms)));
  if ((approvals.length && approvals[0].account !== terms.artist) || (approvals.length === 2 && approvals[1].account !== terms.collaborator))
    throw new Error('The artist proposes first and the collaborator accepts second.');
  return { schema, terms, approvals };
}
export async function acceptAgreement(agreement: SupportAgreement, signer: KeyRequestSigner): Promise<SupportAgreement> {
  const checked = await readAgreement(JSON.stringify(agreement));
  const { terms, approvals } = checked;
  const expected = approvals.length === 0 ? terms.artist : terms.collaborator;
  if (approvals.length >= 2 || getAddress(signer.address) !== expected) throw new Error('Connect the account named for the next approval.');
  const signature = await signer.signMessage(message(terms));
  const item = await approvalOf(
    {
      account: signer.address,
      signature,
      scheme: signer.signatureScheme ?? 'eip191',
      publicKey: signer.signatureScheme === 'product-sr25519-v1' ? signer.productPublicKey : undefined
    },
    terms
  );
  return { ...checked, approvals: [...approvals, item] };
}
