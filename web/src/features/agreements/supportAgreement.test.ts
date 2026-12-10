import { describe, expect, it } from 'vitest';
import { getAddress, hexToBytes, keccak256, toHex, zeroAddress, zeroHash, type Address, type Hash } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { getPublicKey, secretFromSeed, sign } from '@scure/sr25519';
import { acceptAgreement, agreementDigest, proposeAgreement, readAgreement } from './supportAgreement';
import { matchSettlement, planNativeAllocation } from './nativeAgreement';
import { emptyPolicy, type ContributionReceipt } from '../donations/contributions';

const artist = privateKeyToAccount(generatePrivateKey());
const secret = secretFromSeed(crypto.getRandomValues(new Uint8Array(32)));
const publicKey = toHex(getPublicKey(secret));
const collaborator = getAddress('0x' + keccak256(publicKey).slice(-40));
const runtime = '0x0000000000000000000000000000000000000022' as Address;
const recording = keccak256(hexToBytes('0x01'));
function propose() {
  return proposeAgreement({ chainId: 420420417, runtime, recording, artist: artist.address, collaborator, collaboratorBps: 3000, asset: 'native' });
}
const artistSigner = { address: artist.address, signMessage: (message: string) => artist.signMessage({ message }) };
const collaboratorSigner = {
  address: collaborator,
  signatureScheme: 'product-sr25519-v1' as const,
  productPublicKey: publicKey,
  signMessage: async (message: string) => toHex(sign(secret, new TextEncoder().encode('<Bytes>' + message + '</Bytes>')))
};
async function both() {
  const proposal = await acceptAgreement(propose(), artistSigner);
  return acceptAgreement(await readAgreement(JSON.stringify(proposal)), collaboratorSigner);
}

describe('private track support agreements', () => {
  it('verifies a second account offline and binds each signature to the version, release and shares', async () => {
    const doc = await both();
    expect((await readAgreement(JSON.stringify(doc))).approvals).toHaveLength(2);
    for (const patch of [{ collaboratorBps: 4000 }, { recording: keccak256(hexToBytes('0x02')) }, { asset: 'cash-devnet' }, { chainId: 1 }]) {
      await expect(readAgreement(JSON.stringify({ ...doc, terms: { ...doc.terms, ...patch } }))).rejects.toThrow();
    }
    await expect(readAgreement(JSON.stringify({ ...doc, approvals: [doc.approvals[0], doc.approvals[0]] }))).rejects.toThrow();
    const revised = proposeAgreement({ ...doc.terms, collaboratorBps: 4000 }, doc);
    expect(revised.terms.previous).toBe(agreementDigest(doc.terms));
    expect(revised.terms.revision).toBe(2);
    expect(revised.approvals).toEqual([]);
  });
  it('refuses another signer, malformed imports and an invalid Product public-key binding', async () => {
    await expect(acceptAgreement(propose(), collaboratorSigner)).rejects.toThrow(/next approval/);
    await expect(readAgreement(' '.repeat(8193))).rejects.toThrow();
    const doc = await both();
    await expect(readAgreement(JSON.stringify({ ...doc, approvals: [doc.approvals[0], { ...doc.approvals[1], publicKey: zeroHash }] }))).rejects.toThrow();
    expect(agreementDigest(propose().terms)).not.toBe(agreementDigest(propose().terms));
  });
  it('installs only compatible track policies and preserves independent revenue destinations', async () => {
    const doc = await both();
    const plan = planNativeAllocation(doc, emptyPolicy, []);
    expect(plan.policy.recipients).toEqual([collaborator]);
    expect(plan.policy.shares).toEqual([3000]);
    expect(planNativeAllocation(doc, plan.policy, []).status).toBe('active');
    expect(planNativeAllocation(doc, emptyPolicy, [[collaborator, 3000]]).policy.recipients).toEqual([]);
    expect(() => planNativeAllocation(doc, emptyPolicy, [[collaborator, 1000]])).toThrow(/existing shares/);
    expect(() => planNativeAllocation(doc, { ...emptyPolicy, hostBps: 1000 }, [])).toThrow();
    expect(() => planNativeAllocation(doc, { ...emptyPolicy, campaign: recording }, [])).toThrow();
    expect(() => planNativeAllocation({ ...doc, approvals: [] }, emptyPolicy, [])).toThrow();
    expect(() => planNativeAllocation({ ...doc, terms: { ...doc.terms, asset: 'cash-devnet' } }, emptyPolicy, [])).toThrow();
  });
  it('matches exact attributed native amounts, separating receipt, claim, mismatch and unrelated income', async () => {
    const doc = await both();
    const receipt: ContributionReceipt = {
      runtime,
      contentHash: recording,
      campaign: agreementDigest(doc.terms),
      id: zeroHash,
      transactionHash: zeroHash,
      amount: 101n,
      sender: zeroAddress,
      host: zeroAddress,
      room: zeroHash,
      timestamp: 1000,
      shares: [
        { recipient: artist.address, amount: 71n, role: 0, paid: true, claimed: false },
        { recipient: collaborator, amount: 30n, role: 1, paid: false, claimed: false }
      ]
    };
    expect(matchSettlement(doc, receipt)).toEqual({ status: 'matched', totals: [71n, 30n], received: [71n, 0n] });
    receipt.shares[1].claimed = true;
    expect(matchSettlement(doc, receipt)).toMatchObject({ received: [71n, 30n] });
    expect(matchSettlement(doc, { ...receipt, amount: 102n })).toEqual({ status: 'mismatch' });
    expect(matchSettlement(doc, { ...receipt, campaign: zeroHash as Hash })).toBeNull();
  });
});
