import assert from 'node:assert/strict';
import { join } from 'node:path';
import { CID } from 'multiformats/cid';
import { conservationPlanSchema, type ConservationPlan } from './bulletinConservation.js';
import { jobSchema, load, type BulletinMediaInventory } from './bulletinMediaState.js';
import { publicationBinding, type BulletinPublisherProfile } from './bulletinPublisherProfile.js';
import { createReleaseAdmission, type ReleaseAdmissionLedger } from './bulletinReleaseAdmission.js';
import { publicAssetPath } from './bulletinPublicAssets.js';
import { parseStreamingReference } from './streamingReference.js';
import type { EnrollmentPolicy } from './artistRenewalPolicy.js';
import type { CatalogSnapshot } from './catalog/types.js';

function assetRoot(ref: string, kind: 'cover' | 'metadata') {
  const m = /^ipfs:\/\/([^/]+)\/(.+)$/.exec(ref);
  assert.ok(m && publicAssetPath(m[2])?.kind === kind, 'Unexpected registered asset');
  return m[1];
}

// No HTTP callback can nominate arbitrary content. Join the committed catalog
// with the publisher's private, finalized receipts, including every child.
export async function collectArtistTracks(
  policy: EnrollmentPolicy,
  catalog: CatalogSnapshot,
  now: number,
  writer: string,
  ledger: ReleaseAdmissionLedger,
  getJob: (job: string) => Promise<BulletinMediaInventory>
) {
  const age = now - Date.parse(catalog.indexedAt);
  assert.ok(
    age >= 0 && age <= 300_000 && !catalog.catchingUp && !catalog.excludedReleases?.length && !catalog.excludedRuntimes?.length,
    'Incomplete or stale catalog'
  );
  assert.equal(catalog.chainId, policy.chainId);
  assert.equal(catalog.directoryAddress.toLowerCase(), policy.directoryAddress);
  const inactive = new Set<string>();
  const sources: ConservationPlan['sources'] = [];
  const jobs: BulletinMediaInventory[] = [];
  const unmatched: string[] = [];
  for (const item of catalog.releases) {
    const runtime = item.runtimeAddress.toLowerCase(),
      hash = item.hash.toLowerCase();
    const artist = policy.artists.find(a => a.runtime === runtime);
    if (!artist) continue;
    const key = runtime + ':' + hash;
    const claim = ledger.releases.find(e => e.scope.runtimeAddress === runtime && e.scope.contentHash === hash && e.scope.chainId === policy.chainId);
    if (!claim) {
      unmatched.push(key);
      continue;
    }
    assert.ok(artist.owner === item.artistAddress.toLowerCase() && claim.owner === artist.owner, 'Artist owner mismatch');
    assert.ok(item.encrypted && !item.bulletinRef);
    const audio = parseStreamingReference(item.audioRef, v => CID.parse(v));
    assert.ok(audio && audio.keyVersion === claim.scope.keyVersion);
    const roots = { audio: audio.root, cover: assetRoot(item.imageRef, 'cover'), metadata: assetRoot(item.metadataRef, 'metadata') };
    assert.ok(item.coverVariants.every(v => assetRoot(v, 'cover') === roots.cover));
    if (!item.active) inactive.add(key);
    for (const kind of ['audio', 'cover', 'metadata'] as const) {
      const name: string | undefined = claim[kind];
      assert.ok(name, 'Incomplete admission');
      const job = await getJob(name);
      assert.equal(job.job, name);
      assert.equal(job.account, writer);
      assert.equal(job.genesis, policy.genesis);
      assert.deepEqual(job.scope, claim.scope);
      assert.equal(job.root, roots[kind]);
      assert.ok(job.ready && !Object.keys(job.pending).length);
      for (const block of job.blocks) {
        const receipt = job.receipts[block.cid];
        assert.ok(receipt?.finalized && receipt.cid === block.cid && receipt.bytes === block.bytes, 'Missing finalized custody receipt');
      }
      sources.push({ id: kind + ':' + key, kind, root: job.root, blocks: job.blocks });
      jobs.push(job);
    }
  }
  return { jobs, sources, inactive, unmatched };
}

export async function enrolledPlan(policy: EnrollmentPolicy, profile: BulletinPublisherProfile, catalog: CatalogSnapshot, now: number) {
  assert.ok(profile.releasePolicy?.registeredArtists && profile.account !== policy.payer && profile.genesis === policy.genesis);
  const binding = publicationBinding(profile);
  assert.deepEqual(await load(join(profile.directory, 'publisher.json')), binding);
  const admission = createReleaseAdmission({
    directory: profile.directory,
    profileSha256: binding.profileSha256,
    policy: profile.releasePolicy,
    audio: profile.budget
  });
  const inventory = await collectArtistTracks(policy, catalog, now, profile.account, await admission.validate(), async name =>
    jobSchema.parse(await load(join(profile.directory, name + '.json')))
  );
  await admission.validateInventories(inventory.jobs);
  const { sources, inactive, unmatched } = inventory;
  // This account is dedicated to these terms. The writer keeps all of its
  // own historical reserves. No credit is transferred between the accounts.
  const plan = sources.length
    ? conservationPlanSchema.parse({
        schema: 'dotify.bulletin.conservation-plan.v1',
        identity: { genesis: profile.genesis, account: profile.account },
        retainedReserve: { transactions: policy.maxBlocks, bytes: String(policy.maxBytes) },
        warningBlocks: 20000,
        criticalBlocks: 5000,
        sources
      })
    : null;
  return { plan, inactive, unmatched };
}
