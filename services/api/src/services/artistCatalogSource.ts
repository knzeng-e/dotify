import { z } from 'zod';
import type { Monitor } from './artistAllowance.js';
import type { CatalogObservation } from './artistCatalogExport.js';
import { PostgresState } from './sharedState/postgres.js';

// Require the operator's separate reader connection. In particular, never
// fall back to the API's DATABASE_URL or allow query parameters to redirect it.
export const catalogSourceSchema = z.object({
  STATE_NAMESPACE: z.string().regex(/^[a-z0-9_-]{3,64}$/),
  CATALOG_DATABASE_URL: z.string().refine(value => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    return (
      ['postgresql:', 'postgres:'].includes(url.protocol) &&
      !!url.username &&
      !!url.password &&
      !!url.hostname &&
      !url.hostname.includes('%') &&
      url.pathname.length > 1 &&
      !url.hash &&
      ((local && !url.search) || url.search === '?sslmode=verify-full')
    );
  }),
  CATALOG_POLL_INTERVAL_MS: z
    .string()
    .regex(/^[1-9][0-9]{3,4}$/)
    .default('10000')
    .transform(Number)
    .pipe(z.number().max(60_000)),
  CATALOG_CONFIRMATIONS: z
    .string()
    .regex(/^(0|[1-9][0-9]?|100)$/)
    .default('2')
    .transform(Number)
});

export async function readArtistCatalog(
  source: z.infer<typeof catalogSourceSchema>,
  monitor: Pick<Monitor, 'chainId' | 'directoryAddress'>
): Promise<CatalogObservation> {
  const store = new PostgresState(source.STATE_NAMESPACE, source.CATALOG_DATABASE_URL);
  try {
    const client = await store.pool.connect();
    let disconnected = false;
    const lost = () => {
      disconnected = true;
    };
    client.on('error', lost);
    try {
      await client.query('BEGIN READ ONLY');
      // One statement sees exactly one committed identity/content/progress
      // tuple, even if the indexer commits another checkpoint while we read.
      // No election, session material, upload documents or API startup.
      const { rows } = await client.query<CatalogObservation>(
        `SELECT content, progress,
                floor(extract(epoch FROM clock_timestamp()) * 1000)::float8 AS "serverNow"
           FROM public.dotify_artist_catalog_v1
          WHERE namespace=$1 AND version='1'::jsonb AND chain_id=$2::jsonb AND directory=$3
            AND current_setting('transaction_read_only')='on'`,
        [store.namespace, monitor.chainId, monitor.directoryAddress]
      );
      await client.query('COMMIT');
      if (disconnected || rows.length !== 1) throw new Error('No matching committed catalog');
      return rows[0];
    } finally {
      client.removeListener('error', lost);
      // Always discard this single-use connection. Any unfinished read-only
      // transaction is rolled back on disconnect, including on query timeout.
      client.release(true);
    }
  } finally {
    await store.close();
  }
}
