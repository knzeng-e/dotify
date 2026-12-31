// Run the actual CLI in a child with synthetic inventory and finalized reads.
// The monitor, journal, projection, account checks and watchdog are unmocked.
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { readFile } from 'node:fs/promises';
import { assertRenewalAccount } from './bulletinConservationRpc.js';
import type { ConservationPlan } from './bulletinConservation.js';
import type { RenewalRead } from './artistConservation.js';
import type { EnrollmentPolicy } from './artistRenewalPolicy.js';

const [file] = process.argv.splice(4);
const { now, profile, catalog, entries } = JSON.parse(await readFile(file, 'utf8')) as {
  now: number;
  profile: unknown;
  catalog: unknown;
  entries: Record<string, { plan: ConservationPlan | null; read: RenewalRead | null }>;
};
mock.method(Date, 'now', () => now);
let closed = false;
mock.module('polkadot-api/ws', { namedExports: { getWsProvider: () => null } });
mock.module('polkadot-api', { namedExports: { createClient: () => ({ destroy: () => (closed = true) }) } });
mock.module(new URL('./bulletinPublisherProfile.ts', import.meta.url), { namedExports: { readBulletinPublisherProfile: async () => profile } });
mock.module(new URL('./catalog/snapshotStore.ts', import.meta.url), {
  namedExports: {
    JsonCatalogSnapshotStore: class {
      async load() {
        return catalog;
      }
    }
  }
});
mock.module(new URL('./artistRenewalInventory.ts', import.meta.url), {
  namedExports: {
    enrolledPlan: async ({ payer }: EnrollmentPolicy) => ({ plan: entries[payer].plan, inactive: new Set(), unmatched: [] })
  }
});
function read(account: string) {
  const { read } = entries[account];
  if (!read) throw new Error('RPC disconnected');
  return read;
}
mock.module(new URL('./bulletinConservationRpc.ts', import.meta.url), {
  namedExports: { assertRenewalAccount, checkBulletinRenewal: (_plan: unknown, account: string) => read(account), readArtistGrant: read }
});
await import('../scripts/monitorArtistAllowances.js');
assert.ok(closed, 'Monitor must release the client even after a failed read');
