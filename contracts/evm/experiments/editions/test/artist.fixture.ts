import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { memoryFixture, provisionLedger, reopenLedger } from '../ledgerCustody';
import hre from 'hardhat';
import { sha256, zeroHash, type Address, type Hex } from 'viem';
import {
  masterCommitment,
  nextPeriod,
  offerMessage,
  purchaseMessage,
  reference,
  type Offer,
  type Original,
  type Purchase,
  type SignedOrder
} from '../orderTerms';
import { localReader, Route } from '../localReader';
import { store, type Funding, type Receipt, type Sources, type Issue } from '../privateOrders';

export async function artistFixture(db: DatabaseSync, originalBytes = Buffer.alloc(1024)) {
  const [artist, buyer, next, authority, operator, rights, treasury] = await hre.viem.getWalletClients();
  const address = (wallet: typeof artist) => wallet.account.address.toLowerCase() as Address;
  const [issuer, listener, recipient, signer, runtime, publisher, vault] = [artist, buyer, next, authority, operator, rights, treasury].map(address);
  const copies = await hre.viem.deployContract('ArtistCopies', [issuer, runtime, signer]);
  const contract = copies.address.toLowerCase() as Address;
  const single = reference('first'),
    monthly = reference('included plus month'),
    human = reference('humanity'),
    outside = reference('separate');
  const originals = new Map<Hex, Original>();
  const policies = new Map<Hex, 0 | 1 | 2>();
  const routes = new Map<Hex, Route>([
    [single, Route.Single],
    [monthly, Route.Month],
    [human, Route.Single],
    [outside, Route.Month]
  ]);
  const tracks = [
    { recording: single, route: 0, included: true, proofTier: 0 },
    { recording: monthly, route: 1, included: true, proofTier: 0 },
    { recording: human, route: 2, included: true, proofTier: 2 },
    { recording: outside, route: 1, included: false, proofTier: 0 }
  ].map(row => {
    policies.set(row.recording, row.recording === human ? 2 : 0);
    const original = { digest: sha256(originalBytes), size: originalBytes.length };
    if (row.included) originals.set(row.recording, original);
    return { ...row, masterCommitment: row.included ? masterCommitment(contract, row.recording, original) : zeroHash };
  });
  await copies.write.publish([reference('first edition'), tracks]);
  const published = (await copies.getEvents.Published())[0].args;
  assert.ok('edition' in published && typeof published.edition === 'string');
  const edition = published.edition as Hex;
  const offers = new Map<Hex, Offer>();
  const receipts = new Map<Hex, Receipt>();
  const proofs = new Map<Address, number>();
  const environment = { now: Date.UTC(2027, 0, 31, 11), active: true };
  const hooks: { onRecording?: () => Promise<void> } = {};
  const reads: { part: 'terms' | 'recording' | 'proof'; at: Hex }[] = [];
  const now = () => environment.now;
  // Use copies of the lab maps. Even a change and restoration between
  // two awaited lookups cannot splice a later policy into this snapshot.
  const current = () => ({ offers, policies, routes, originals, proofs, active: environment.active });
  const adapter = await localReader(contract, () => {
    const snapshot = structuredClone(current());
    return {
      unchanged: () => isDeepStrictEqual(current(), snapshot),
      offer: async (revision, block) => {
        reads.push({ part: 'terms', at: block.blockHash });
        return snapshot.offers.get(revision) ?? null;
      },
      recording: async (track, block) => {
        reads.push({ part: 'recording', at: block.blockHash });
        await hooks.onRecording?.();
        return {
          active: snapshot.active,
          route: snapshot.policies.get(track) ? Route.Personhood : snapshot.routes.get(track)!,
          proof: snapshot.policies.get(track)!,
          original: snapshot.originals.get(track) ?? null
        };
      },
      proof: async (holder, block) => {
        reads.push({ part: 'proof', at: block.blockHash });
        const tier = snapshot.proofs.get(holder);
        return tier ? { subject: holder, blockHash: block.blockHash, context: 'dotify', tier } : undefined;
      }
    };
  });
  const sources: Sources = { ...adapter, payment: async id => receipts.get(id) ?? null };
  const shop = store(db, vault, sources, now);
  function deposit(id: string, amount = 1000n, payer = listener): Funding {
    const fund = { id: reference(id), payer, amount };
    receipts.set(fund.id, {
      ...fund,
      network: 31337,
      asset: 'DEMO',
      treasury: vault,
      reference: reference(id + ' external'),
      purpose: 'credit',
      final: true
    });
    return fund;
  }
  function terms(kind: Offer['kind'], revision: string = kind): Offer {
    const recordings = kind === 'purchase' ? [single, monthly, human] : kind === 'month' ? [monthly, outside] : [single];
    const proposed: Offer = {
      network: 31337,
      asset: 'DEMO',
      treasury: vault,
      artist: issuer,
      runtime,
      contract,
      kind,
      edition: kind === 'purchase' || kind === 'extend' ? edition : null,
      revision: reference(revision),
      price: BigInt(recordings.length) * 100n,
      until: now() + 365 * 86400000,
      lines: recordings.map(track => ({
        track,
        proof: kind === 'purchase' || kind === 'extend' ? (track === human ? 2 : policies.get(track)!) : 0,
        original: kind === 'purchase' || kind === 'extend' ? structuredClone(originals.get(track)!) : null,
        shares:
          kind === 'tip'
            ? [{ role: 'artist', recipient: issuer, units: 100n }]
            : [
                { recipient: issuer, units: 71n, role: 'master' },
                { recipient: publisher, units: 29n, role: 'work' }
              ]
      }))
    };
    offers.set(proposed.revision, structuredClone(proposed));
    return proposed;
  }
  async function approve(offer: Offer, id: string, options: Partial<Purchase> = {}, payer = buyer): Promise<SignedOrder> {
    const account = address(payer);
    const purchase: Purchase = {
      id: reference(id),
      listener: account,
      offer,
      validFrom: now(),
      expires: now() + 300000,
      selection: null,
      period: offer.kind === 'month' ? nextPeriod(now(), shop.priorMonth(account, issuer, runtime)) : null,
      acceptsProofConditions: offer.lines.some(l => l.proof > 0),
      ...options
    };
    return {
      purchase,
      artistSignature: await artist.signMessage({ account: artist.account, message: offerMessage(offer) }),
      listenerSignature: await payer.signMessage({ account: payer.account, message: purchaseMessage(purchase) })
    };
  }
  async function issue(cmd: Issue | undefined) {
    assert.ok(cmd && cmd.contract === contract);
    await copies.write.issueForTest([cmd.order, cmd.edition, cmd.recipient], { account: authority.account });
    const [copy] = (await copies.read.outcome([cmd.order])) as [bigint, Address, boolean];
    return copy;
  }
  async function handoff(copy: bigint, from = buyer, to = next) {
    await copies.write.safeTransferFrom([address(from), address(to), copy, 1n, '0x'], { account: from.account });
  }
  return {
    artist,
    buyer,
    next,
    authority,
    issuer,
    runtime,
    listener,
    recipient,
    publisher,
    vault,
    copies,
    contract,
    edition,
    single,
    monthly,
    human,
    outside,
    shop,
    terms,
    deposit,
    approve,
    issue,
    handoff,
    environment,
    now,
    offers,
    originals,
    policies,
    routes,
    hooks,
    reads,
    receipts,
    proofs,
    sources,
    owner: adapter.owner
  };
}

// Keep independent rehearsal suites on the same connection lifecycle.
export { memoryFixture };
export function openHistory(path: string) {
  const binding = provisionLedger(path, path + '.witness');
  return () => reopenLedger(binding);
}
