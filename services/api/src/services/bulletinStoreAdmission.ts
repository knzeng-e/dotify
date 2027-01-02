import type { BulletinWriteIntent } from './bulletinMedia.js';
import { PublicationCapacityError } from './publicationAdmission.js';

export class StaleStoreAuthorization extends Error {
  constructor() {
    super('Stale store authorization');
  }
}

// Only this transport's reservation, before it can enter the signer, can
// attest that a specific call did not start. An error code, a nonce or an
// absent CID alone cannot establish that fact. Never serialize this proof.
const unsigned = new WeakMap<Error, BulletinWriteIntent>();

export function refusedBeforeSigning(error: unknown, intent: BulletinWriteIntent) {
  return error instanceof Error && unsigned.get(error) === intent;
}

/** One ordered lane per writer session. Once a nonce fails admission,
 * no queued sibling can sign past the hole, even if a refill lands now.
 * Only reserve quota in check. Creating a transaction goes after this gate. */
export function serializeStoreAdmission() {
  let tail = Promise.resolve();
  return (intent: BulletinWriteIntent, check: () => Promise<void>) => {
    tail = tail.then(check);
    return tail.catch(error => {
      let refusal: Error;
      if (error instanceof PublicationCapacityError && error.capacity.kind !== 'release-slots') refusal = new PublicationCapacityError(error.capacity);
      else if (error instanceof StaleStoreAuthorization) refusal = new StaleStoreAuthorization();
      else throw error;
      unsigned.set(refusal, intent);
      throw refusal;
    });
  };
}
