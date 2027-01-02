import { deployments } from '../shared/config/deployments';
import { PRODUCT_DEVNET_BOOTSTRAP_CATALOG, PRODUCT_DEVNET_BOOTSTRAP_PRODUCT_ID } from './productDevnetCatalogBootstrap';

const DEFAULT_API_URL = (import.meta.env.VITE_DOTIFY_API_URL as string | undefined)?.replace(/\/$/, '');
const CACHE_VERSION = 2;
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const DEFAULT_CATALOG_TIMEOUT_MS = 8_000;

export type CatalogApiState = 'fresh' | 'stale-cache' | 'indexer-outage' | 'rpc-outage' | 'empty';

export type CatalogApiMetadata = {
  state: CatalogApiState;
  cacheAvailable: boolean;
  excludedRuntimeCount?: number;
  excludedReleaseCount?: number;
  indexedAt: string | null;
  lastIndexedBlock: number | null;
  chainHeadBlock: number | null;
  blockLag: number | null;
  staleAfterMs: number;
  lastErrorCode: 'CATALOG_INDEXER_UNAVAILABLE' | 'CHAIN_RPC_UNAVAILABLE' | null;
};

export type CatalogApiRelease = {
  id: string;
  hash: `0x${string}`;
  runtimeAddress: `0x${string}`;
  artistAddress: `0x${string}`;

  title: string;
  artist: string;
  description: string;
  imageRef: string;
  coverVariants: string[];
  audioRef: string;
  metadataRef: string;
  bulletinRef: string;
  artistContractRef: string;
  accessMode: 'human-free' | 'classic' | 'free' | 'subscription';
  priceWei: string;
  priceDot: string;
  personhoodLevel: 'DIM1' | 'DIM2';
  active: boolean;
  encrypted: boolean;
  royaltyBps: number;
  royaltySplits: Array<{
    label: string;
    recipient: `0x${string}`;
    bps: number;
  }>;
  registeredAtBlock: number;
  sourceBlock: number;
};

export type CatalogApiResponse = {
  items: CatalogApiRelease[];
  artists: Array<{
    artistAddress: `0x${string}`;
    runtimeAddress: `0x${string}`;
    name: string;
    releaseCount: number;
    activeReleaseCount: number;
    latestReleaseBlock: number;
  }>;
  pagination: {
    limit: number;
    nextCursor: string | null;
    total: number;
  };
  meta: CatalogApiMetadata;
};

// The index can be up to date while the indexer has left out a runtime
// or a release. Its public counts do not identify the affected artist.
function hasCompleteIndex(meta: CatalogApiMetadata) {
  return (
    meta.cacheAvailable === true &&
    !meta.lastErrorCode &&
    (meta.excludedRuntimeCount === undefined || meta.excludedRuntimeCount === 0) &&
    (meta.excludedReleaseCount === undefined || meta.excludedReleaseCount === 0)
  );
}

export function isAuthoritativeCatalogResponse({ meta, items, pagination }: CatalogApiResponse): boolean {
  if (!hasCompleteIndex(meta) || pagination.nextCursor !== null || items.length !== pagination.total) return false;
  if (meta.state === 'empty') return items.length === 0;
  if (meta.state !== 'fresh') return false;
  const rows = new Set<string>();
  for (const item of items) {
    if (typeof item?.id !== 'string' || !item.id.trim()) return false;
    rows.add(item.id.toLowerCase());
  }
  return rows.size === items.length;
}

type CachedCatalog = {
  version: typeof CACHE_VERSION;
  apiUrl: string;
  storedAt: number;
  etag: string | null;
  response: CatalogApiResponse;
};

export class CatalogApiError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'CatalogApiError';
    this.code = code;
  }
}

export function isCatalogApiConfigured(): boolean {
  return Boolean(DEFAULT_API_URL);
}

export function readBundledCatalog(options: { apiUrl?: string; productId?: string } = {}): CatalogApiResponse | null {
  const apiUrl = (options.apiUrl ?? DEFAULT_API_URL)?.replace(/\/$/, '');
  const productId = (options.productId ?? (import.meta.env.VITE_DOTIFY_PRODUCT_ID as string | undefined))?.trim();
  if (!apiUrl || productId !== PRODUCT_DEVNET_BOOTSTRAP_PRODUCT_ID) return null;
  return PRODUCT_DEVNET_BOOTSTRAP_CATALOG;
}

export function readCachedCatalog(options: { apiUrl?: string; storage?: Storage | null } = {}): CatalogApiResponse | null {
  return readCache(options.apiUrl ?? DEFAULT_API_URL, true, 100, resolveStorage(options.storage))?.response ?? null;
}

export async function fetchCatalog(
  options: {
    includeInactive?: boolean;
    limit?: number;
    apiUrl?: string;
    storage?: Storage | null;
    timeoutMs?: number;
    /** Post-write reconciliation must bypass browser/CDN freshness. */
    fresh?: boolean;
    allPages?: boolean;
  } = {}
): Promise<CatalogApiResponse> {
  const apiUrl = (options.apiUrl ?? DEFAULT_API_URL)?.replace(/\/$/, '');
  if (!apiUrl) throw new CatalogApiError('Catalog API is not configured', 'CATALOG_API_NOT_CONFIGURED');

  const includeInactive = options.includeInactive === true;
  const limit = options.limit ?? 100;
  const timeoutMs = options.timeoutMs ?? DEFAULT_CATALOG_TIMEOUT_MS;
  const storage = resolveStorage(options.storage);
  const cached = readCache(apiUrl, includeInactive, limit, storage);
  const query = new URLSearchParams({
    limit: String(limit),
    includeInactive: String(includeInactive)
  });
  const headers = new Headers();
  if (cached?.etag && !options.fresh) headers.set('If-None-Match', cached.etag);

  const controller = timeoutMs > 0 ? new AbortController() : null;
  const timeoutId = controller ? globalThis.setTimeout(() => controller.abort(), timeoutMs) : undefined;
  let response: Response;

  try {
    response = await fetch(`${apiUrl}/api/catalog?${query}`, { headers, signal: controller?.signal, ...(options.fresh ? { cache: 'no-store' as const } : {}) });
    if (response.status === 304 && cached && !options.fresh) {
      // The ETag covers the records, not the health of the indexer. A
      // matching revision can be served during an outage.
      const state = response.headers.get('x-catalog-state');
      const meta = { ...cached.response.meta, state: isCatalogState(state) ? state : ('stale-cache' as const) };
      // Recovery need not change any records. Drop only the old fault.
      // Exclusions belong to the unchanged content revision.
      if (state === 'fresh' || state === 'empty') meta.lastErrorCode = null;
      return { ...cached.response, meta };
    }

    const body = await parseResponseBody(response);
    if (!isCatalogResponse(body)) {
      throw new CatalogApiError(`Catalog request failed (${response.status})`, 'INVALID_CATALOG_RESPONSE');
    }
    if (!response.ok && response.status !== 503) {
      throw new CatalogApiError(`Catalog request failed (${response.status})`, 'CATALOG_REQUEST_FAILED');
    }

    if (response.ok && options.allPages) {
      let cursor = body.pagination.nextCursor;
      const seen = new Set<string>();
      while (cursor) {
        if (seen.has(cursor) || seen.size >= 100) throw new CatalogApiError('Catalog pagination did not finish', 'INVALID_CATALOG_RESPONSE');
        seen.add(cursor);
        query.set('cursor', cursor);
        const next = await fetch(`${apiUrl}/api/catalog?${query}`, { signal: controller?.signal, cache: 'no-store' });
        const page = await parseResponseBody(next);
        if (!next.ok || !isCatalogResponse(page)) throw new CatalogApiError('Catalog changed while refreshing; check again', 'CATALOG_REQUEST_FAILED');
        if (body.meta.state !== 'fresh' || page.meta.state !== 'fresh' || !hasCompleteIndex(page.meta) || page.pagination.total !== body.pagination.total) {
          body.meta.state = 'stale-cache';
        }
        body.items.push(...page.items);
        body.pagination = page.pagination;
        cursor = page.pagination.nextCursor;
      }
    }

    if (response.ok && body.meta.cacheAvailable && !options.allPages) {
      writeCache(apiUrl, includeInactive, limit, response.headers.get('etag'), body, storage);
    }
    return body;
  } catch (error) {
    if (isAbortError(error)) {
      throw new CatalogApiError('Catalog request timed out', 'CATALOG_REQUEST_TIMEOUT');
    }
    throw error;
  } finally {
    if (timeoutId !== undefined) globalThis.clearTimeout(timeoutId);
  }
}

function resolveStorage(storage: Storage | null | undefined): Storage | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function cacheKey(apiUrl: string, includeInactive: boolean, limit: number): string {
  return `dotify:catalog:v${CACHE_VERSION}:${apiUrl}:${deployments.directory.toLowerCase()}:${includeInactive ? 'all' : 'active'}:${limit}`;
}

function readCache(apiUrl: string | undefined, includeInactive: boolean, limit: number, storage: Storage | null): CachedCatalog | null {
  if (!apiUrl || !storage) return null;
  try {
    const parsed = JSON.parse(storage.getItem(cacheKey(apiUrl, includeInactive, limit)) ?? 'null') as CachedCatalog | null;
    if (
      !parsed ||
      parsed.version !== CACHE_VERSION ||
      parsed.apiUrl !== apiUrl ||
      Date.now() - parsed.storedAt > CACHE_MAX_AGE_MS ||
      !isCatalogResponse(parsed.response)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(apiUrl: string, includeInactive: boolean, limit: number, etag: string | null, response: CatalogApiResponse, storage: Storage | null): void {
  if (!storage) return;
  try {
    const cached: CachedCatalog = {
      version: CACHE_VERSION,
      apiUrl,
      storedAt: Date.now(),
      etag,
      response
    };
    storage.setItem(cacheKey(apiUrl, includeInactive, limit), JSON.stringify(cached));
  } catch {
    // The network response still succeeds when browser storage is unavailable.
  }
}

async function parseResponseBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function isCatalogState(value: unknown): value is CatalogApiState {
  return value === 'fresh' || value === 'stale-cache' || value === 'indexer-outage' || value === 'rpc-outage' || value === 'empty';
}

function isCatalogResponse(value: unknown): value is CatalogApiResponse {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<CatalogApiResponse>;
  return (
    Array.isArray(candidate.items) &&
    Array.isArray(candidate.artists) &&
    Boolean(candidate.pagination && typeof candidate.pagination.total === 'number') &&
    Boolean(candidate.meta && isCatalogState(candidate.meta.state))
  );
}
