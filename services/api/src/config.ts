import { z } from 'zod';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function loadLocalEnv(): void {
  const envPath = resolve(process.cwd(), '.env');
  if (!existsSync(envPath)) return;

  const lines = readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const equalsAt = trimmed.indexOf('=');
    if (equalsAt === -1) continue;

    const key = trimmed.slice(0, equalsAt).trim();
    const value = trimmed
      .slice(equalsAt + 1)
      .trim()
      .replace(/^['"]|['"]$/g, '');
    if (!key || process.env[key] !== undefined) continue;
    process.env[key] = value;
  }
}

loadLocalEnv();

const optionalNonEmptyString = z.preprocess(value => (typeof value === 'string' && value.trim() === '' ? undefined : value), z.string().optional());

const optionalContentKeyVersion = z.preprocess(
  value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z
    .string()
    .regex(/^dotify-content-key-v(?:[2-9]|[1-9][0-9]+)$/, 'CONTENT_KEY_ACTIVE_VERSION must be release-bound version 2 or later')
    .optional()
);

const optionalCapabilitySecret = z.preprocess(
  value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(32, 'TURN_CAPABILITY_SECRET must contain at least 32 characters').optional()
);

const optionalOriginList = z.preprocess(
  value =>
    typeof value === 'string'
      ? value
          .split(',')
          .map(origin => origin.trim())
          .filter(Boolean)
      : value,
  z.array(z.string().url()).min(1).optional()
);

const optionalTurnUrlList = z.preprocess(
  value =>
    typeof value === 'string'
      ? value
          .split(',')
          .map(url => url.trim())
          .filter(Boolean)
      : value,
  z
    .array(
      z.string().refine(url => /^turns?:[^\s,]+$/i.test(url), {
        message: 'TURN URLs must start with turn: or turns:'
      })
    )
    .min(1)
    .optional()
);

const envSchema = z.object({
  BULLETIN_MEDIA_RPC_URL: z.preprocess(
    value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .refine(value => {
        try {
          const url = new URL(value);
          return (
            url.protocol === 'https:' &&
            !url.username &&
            !url.password &&
            !url.search &&
            !url.hash &&
            url.pathname === '/' &&
            url.hostname !== 'localhost' &&
            !url.hostname.endsWith('.localhost') &&
            !url.hostname.endsWith('.local') &&
            !/^[\d.]+$/.test(url.hostname) &&
            !url.hostname.includes(':')
          );
        } catch {
          return false;
        }
      }, 'BULLETIN_MEDIA_RPC_URL must be a public credential-free HTTPS RPC origin')
      .optional()
  ),
  MEDIA_EDGE_URL: z.preprocess(
    value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .url()
      .refine(value => {
        try {
          const url = new URL(value);
          return (
            url.protocol === 'https:' &&
            !url.username &&
            !url.password &&
            !url.port &&
            !url.search &&
            !url.hash &&
            url.pathname === '/' &&
            url.hostname !== 'localhost' &&
            !url.hostname.endsWith('.local') &&
            !/^[\d.]+$/.test(url.hostname) &&
            !url.hostname.includes(':')
          );
        } catch {
          return false;
        }
      }, 'MEDIA_EDGE_URL must be a public HTTPS origin without credentials or a path')
      .optional()
  ),
  MEDIA_IPFS_GATEWAY: z.preprocess(
    value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .url()
      .refine(value => {
        try {
          const url = new URL(value);
          return (
            url.protocol === 'https:' &&
            url.hostname.endsWith('.mypinata.cloud') &&
            !url.username &&
            !url.password &&
            !url.port &&
            !url.search &&
            !url.hash &&
            url.pathname === '/'
          );
        } catch {
          return false;
        }
      }, 'MEDIA_IPFS_GATEWAY must be a dedicated HTTPS mypinata.cloud origin')
      .optional()
  ),
  STATE_STORE: z.enum(['local', 'postgres']).default('local'),
  DATABASE_URL: optionalNonEmptyString,
  STATE_NAMESPACE: z
    .string()
    .regex(/^[a-z0-9_-]{3,64}$/)
    .default('dotify'),
  API_ROLE: z.enum(['combined', 'edge', 'custody']).default('combined'),
  CUSTODY_SERVICE_URL: z.string().url().optional(),
  CUSTODY_SERVICE_TOKEN: z.string().min(32).max(256).optional(),
  SESSION_SECRET: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'SESSION_SECRET must contain 32 random bytes encoded as hex')
    .optional(),
  SESSION_PREVIOUS_SECRET: z
    .string()
    .regex(/^(0x)?(?:[0-9a-fA-F]{2}){32,}$/, 'SESSION_PREVIOUS_SECRET must contain 32+ bytes encoded as hex')
    .optional(),
  SESSION_PREVIOUS_SECRET_UNTIL: z.string().datetime().optional(),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(8790),
  API_ORIGIN: z.string().url().default('http://localhost:5273'),
  API_ORIGINS: optionalOriginList,
  PASEO_ASSET_HUB_RPC: z.string().url().optional(),
  // Optional second RPC used by access checks when the primary fails.
  PASEO_ASSET_HUB_RPC_FALLBACK: z.preprocess(value => (typeof value === 'string' && value.trim() === '' ? undefined : value), z.string().url().optional()),
  // 'fly' keys rate limits on the Fly-Client-IP header set by the Fly edge.
  // Keep 'off' anywhere that header could come from the client itself.
  API_TRUST_PROXY: z.enum(['off', 'fly']).default('off'),
  PASEO_ASSET_HUB_NATIVE_RPC: z
    .string()
    .url()
    .refine(value => new URL(value).protocol === 'https:', 'Native receipt RPC must use HTTPS')
    .optional(),
  DOTIFY_FACTORY_ADDRESS: optionalNonEmptyString,
  DOTIFY_DIRECTORY_ADDRESS: optionalNonEmptyString,
  DOTIFY_CHAIN_ID: z.coerce.number().int().default(420420417),
  NATIVE_RECEIPT_SERVICE_TOKEN: z.preprocess(
    value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().min(32).max(256).optional()
  ),
  NATIVE_CONTRIBUTION_SNAPSHOT_PATH: z.string().default('.data/native-contributions.json'),
  STREAMING_WORKER_URL: z.string().url().optional(),
  STREAMING_WORKER_TOKEN: z.string().min(32).optional(),
  STREAMING_AUDIO_STORAGE: z.enum(['pinata', 'bulletin']).default('pinata'),
  BULLETIN_PUBLICATION_PROFILE: optionalNonEmptyString,
  PUBLIC_ASSET_STORAGE: z.enum(['pinata', 'bulletin']).default('pinata'),
  BULLETIN_PUBLIC_ASSET_POLICY: optionalNonEmptyString,
  STREAMING_STATE_PATH: z.string().default('.data/streaming'),
  CATALOG_SNAPSHOT_PATH: z.string().default('.data/catalog.json'),
  ARTIST_RENEWAL_STATUS_DIRECTORY: z.string().startsWith('/').optional(),
  ARTIST_INVENTORY_DIRECTORY: z.string().startsWith('/').optional(),
  ARTIST_PLANNING_DIRECTORY: z.string().startsWith('/').optional(),
  // A stable epoch keeps sessions valid across redeploys; rotating it signs
  // everyone out. Unset keeps the per-process random epoch.
  SESSION_EPOCH: z.preprocess(
    value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().min(16, 'SESSION_EPOCH must contain at least 16 characters').max(128).optional()
  ),
  SESSION_REVOCATIONS_PATH: z.string().default('.data/session-revocations.json'),
  CATALOG_READ_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(8),
  CATALOG_LOG_BLOCK_RANGE: z.coerce.number().int().min(1).max(10_000).default(1000),
  CATALOG_LOG_ADDRESS_BATCH: z.coerce.number().int().min(1).max(1000).default(100),
  CATALOG_POLL_INTERVAL_MS: z.coerce.number().int().min(1_000).default(10_000),
  CATALOG_RECONCILE_INTERVAL_MS: z.coerce.number().int().min(10_000).default(300_000),
  CATALOG_STALE_AFTER_MS: z.coerce.number().int().min(1_000).default(60_000),
  CATALOG_CONFIRMATIONS: z.coerce.number().int().min(0).max(100).default(2),
  // Compatibility master secret for HKDF per-track key derivation (hex, 32+
  // bytes). Must never reach the frontend. When CONTENT_KEY_MASTER_SECRETS does
  // not provide explicit versions, keyVault maps this value to legacy v1 and
  // default release-bound v2 derivation.
  CONTENT_KEY_MASTER_SECRET: z.preprocess(
    value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .regex(/^(0x)?[0-9a-fA-F]{64,}$/, 'CONTENT_KEY_MASTER_SECRET must be hex encoding at least 32 bytes')
      .optional()
  ),
  // Optional JSON object mapping explicit content-key versions to 32+ byte hex
  // secrets. CONTENT_KEY_MASTER_SECRET supplies release-bound v2 when the map
  // omits that version. No hash-only version is supported.
  CONTENT_KEY_MASTER_SECRETS: optionalNonEmptyString,
  CONTENT_KEY_ACTIVE_VERSION: optionalContentKeyVersion,
  // Pinata JWT — must stay server-side only. Never expose in frontend env.
  PINATA_JWT: optionalNonEmptyString,
  // Upload authorizations are short-lived, single-use capabilities. Byte
  // quotas are rolling counters shared by PostgreSQL in shared mode.
  // Local mode remains single-instance and loses capabilities on restart.
  UPLOAD_AUTH_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(30)
    .max(15 * 60)
    .default(5 * 60),
  UPLOAD_QUOTA_WINDOW_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(24 * 60 * 60)
    .default(60 * 60),
  UPLOAD_PRINCIPAL_BYTES_PER_WINDOW: z.coerce
    .number()
    .int()
    .positive()
    .default(200 * 1024 * 1024),
  UPLOAD_GLOBAL_BYTES_PER_WINDOW: z.coerce
    .number()
    .int()
    .positive()
    .default(2 * 1024 * 1024 * 1024),
  UPLOAD_PRINCIPAL_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  UPLOAD_GLOBAL_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(8),
  // TURN relay grants for production room WebRTC. TURN_URLS is browser-safe;
  // TURN_REST_SECRET is the server-side HMAC secret shared with the TURN relay.
  TURN_URLS: optionalTurnUrlList,
  TURN_REST_SECRET: optionalNonEmptyString,
  TURN_USERNAME: optionalNonEmptyString,
  TURN_CREDENTIAL: optionalNonEmptyString,
  TURN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(24 * 60 * 60)
    .default(3600),
  // Shared only with the signaling service. It signs short-lived proof that a
  // browser is already participating in a room before the API reveals relay
  // credentials. This is distinct from TURN_REST_SECRET.
  TURN_CAPABILITY_SECRET: optionalCapabilitySecret,
  // Deploy-time commit SHA surfaced by /version (set by CI/Docker builds; the
  // service falls back to `git rev-parse HEAD` in dev checkouts).
  GIT_COMMIT_SHA: optionalNonEmptyString,
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development')
});

function parseEnv() {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const issues = result.error.issues.map(i => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    console.error(`[dotify-api] Invalid environment configuration:\n${issues}`);
    process.exit(1);
  }
  return {
    ...result.data,
    API_ORIGINS: result.data.API_ORIGINS ?? [result.data.API_ORIGIN]
  };
}

export const config = parseEnv();
export type Config = typeof config;
