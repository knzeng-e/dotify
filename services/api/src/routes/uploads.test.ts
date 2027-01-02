import { CoverReservationConflictError } from '../services/bulletinReleaseAdmission.js';
import { registerCustodyProxy } from '../services/sharedState/custodyProxy.js';
import { request as httpRequest } from 'node:http';
import { once } from 'node:events';
import { PreparedReleaseConflictError } from '../services/bulletinMetadataRepair.js';
import { StreamingJobs, StreamingJobError, initializeStreamingJobs } from '../services/streamingJobs.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import Fastify, { type FastifyInstance } from 'fastify';
import multipart from '@fastify/multipart';
import { blake2b } from '@noble/hashes/blake2';
import sharp from 'sharp';
import { COVER_MAX_BYTES, createUploadRoutes, type UploadRouteDeps } from './uploads.js';
import { createResponsiveCover } from '../services/coverVariants.js';
import { createUploadAuthorizationService } from '../services/uploadAuthorizations.js';
import { RELEASE_BOUND_CONTENT_KEY_VERSION } from '../services/keyVault.js';
import { PublicationAdmissionError, PublicationCapacityError } from '../services/publicationAdmission.js';
import { PinataError } from '../services/pinata.js';

const ADDRESS = '0x1111111111111111111111111111111111111111' as const;
const RUNTIME = '0x2222222222222222222222222222222222222222' as const;
const CHAIN_ID = 420420417;
const SESSION_TOKEN = 'valid-session-token';
const BOUNDARY = '----dotifytest';
function mpegFrame(): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  return frame;
}
const audioBytes = Buffer.concat([mpegFrame(), mpegFrame()]);
const audioHash = `0x${Buffer.from(blake2b(audioBytes, { dkLen: 32 })).toString('hex')}`;
const truncatedMpegBytes = mpegFrame();
const truncatedMpegHash = `0x${Buffer.from(blake2b(truncatedMpegBytes, { dkLen: 32 })).toString('hex')}`;
const privateMarker = 'synthetic-camera-serial';
const pngBytes = await sharp({ create: { width: 96, height: 64, channels: 3, background: '#332211' } })
  .withExif({ IFD0: { Model: privateMarker } })
  .png()
  .toBuffer();

let app: FastifyInstance | null = null;

type BuildOptions = {
  jobs?: StreamingJobs | null;
  routeDeps?: Partial<UploadRouteDeps>;
  publicAssets?: Parameters<typeof createUploadRoutes>[2];
  previewPreparation?: Parameters<typeof createUploadRoutes>[3];
  authorizationOptions?: Parameters<typeof createUploadAuthorizationService>[0];
  logs?: string[];
};

async function buildApp(options: BuildOptions = {}): Promise<FastifyInstance> {
  const authorizations = createUploadAuthorizationService({
    epoch: 'upload-test-process',
    masterSecret: () => '11'.repeat(32),
    authorizationTtlMs: 60_000,
    quotaWindowMs: 60_000,
    principalByteLimit: 200 * 1024 * 1024,
    globalByteLimit: 2 * 1024 * 1024 * 1024,
    principalConcurrencyLimit: 2,
    globalConcurrencyLimit: 8,
    ...options.authorizationOptions
  });
  const deps: UploadRouteDeps = {
    verifySessionToken: token =>
      token === SESSION_TOKEN
        ? { valid: true, address: ADDRESS, chainId: CHAIN_ID, jti: 'session-jti' }
        : { valid: false, code: 'SESSION_INVALID', reason: 'bad session' },
    checkArtistAuthority: async () => ({ allowed: true, runtime: RUNTIME }),
    authorizations,
    getActiveContentKeyVersion: () => RELEASE_BOUND_CONTENT_KEY_VERSION,
    deriveContentKeyBytes: () => Buffer.alloc(32, 7),
    createCover: createResponsiveCover,
    pinFiles: async () => 'cover-directory-cid',
    pinJson: async () => 'json-cid',
    ...options.routeDeps
  };

  app = Fastify(options.logs ? { logger: { stream: { write: (line: string) => options.logs!.push(line) } } } : {});
  await app.register(multipart);
  await app.register(
    createUploadRoutes(
      deps,
      options.jobs === null
        ? undefined
        : (options.jobs ??
            ({
              enqueue: async () => ({ id: '12345678-1234-4234-8234-123456789abc', state: 'queued', attempts: 0, updatedAt: Date.now() })
            } as unknown as StreamingJobs)),
      options.publicAssets,
      options.previewPreparation
    ),
    { prefix: '/api/uploads' }
  );
  return app;
}

afterEach(async () => {
  if (app) await app.close();
  app = null;
});

function multipartHeaders(authorization?: string) {
  return {
    'content-type': `multipart/form-data; boundary=${BOUNDARY}`,
    ...(authorization ? { authorization: `Bearer ${authorization}` } : {})
  };
}

function multipartFile(fieldName: string, filename: string, contentType: string, content: Buffer, contentHash?: string) {
  return Buffer.concat([
    Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`),
    content,
    Buffer.from(
      contentHash === undefined
        ? `\r\n--${BOUNDARY}--\r\n`
        : `\r\n--${BOUNDARY}\r\nContent-Disposition: form-data; name="contentHash"\r\n\r\n${contentHash}\r\n--${BOUNDARY}--\r\n`
    )
  ]);
}

function multipartAudio(content: Buffer, contentHash: string, contentType = 'audio/mpeg') {
  return Buffer.concat([
    Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="audio"; filename="track.bin"\r\nContent-Type: ${contentType}\r\n\r\n`),
    content,
    Buffer.from(`\r\n--${BOUNDARY}\r\nContent-Disposition: form-data; name="contentHash"\r\n\r\n${contentHash}\r\n--${BOUNDARY}--\r\n`)
  ]);
}

async function authorize(server: FastifyInstance, purpose: 'audio' | 'cover' | 'metadata', bytes: number, contentHash?: string) {
  return server.inject({
    method: 'POST',
    url: '/api/uploads/authorize',
    headers: { authorization: `Bearer ${SESSION_TOKEN}` },
    payload: { purpose, bytes, contentHash }
  });
}

describe('POST /api/uploads/authorize', () => {
  it('checks known audio against the current artist and writer without reserving upload bytes on a deficit', async () => {
    const seen: unknown[] = [];
    let blocked = true;
    const capacity = { kind: 'release-slots', scope: 'artist' } as const;
    const server = await buildApp({
      authorizationOptions: { principalByteLimit: audioBytes.length, principalConcurrencyLimit: 1 },
      previewPreparation: async (scope, owner) => {
        seen.push([scope, owner]);
        if (blocked) throw new PublicationCapacityError(capacity);
      }
    });
    const check = () =>
      server.inject({
        method: 'POST',
        url: '/api/uploads/authorize',
        headers: { authorization: `Bearer ${SESSION_TOKEN}` },
        payload: {
          purpose: 'audio',
          bytes: audioBytes.length,
          contentHash: '0x' + audioHash.slice(2).toUpperCase(),
          runtimeAddress: ADDRESS,
          owner: RUNTIME,
          chainId: 7,
          keyVersion: 'client-version'
        }
      });
    const initial = await check();
    assert.equal(initial.statusCode, 409);
    assert.deepEqual(initial.json().capacity, capacity);
    assert.equal(initial.json().code, 'STREAMING_PUBLICATION_CAPACITY');
    assert.equal(initial.headers['cache-control'], 'no-store');
    assert.ok(!initial.body.includes(audioHash) && !initial.body.includes('uploadAuthorization'));
    const expected = [{ chainId: CHAIN_ID, runtimeAddress: RUNTIME, contentHash: audioHash, keyVersion: RELEASE_BOUND_CONTENT_KEY_VERSION }, ADDRESS];
    assert.deepEqual(seen, [expected]);
    blocked = false;
    const allowed = await check();
    assert.equal(allowed.statusCode, 200);
    assert.equal(allowed.headers['cache-control'], 'no-store');
    assert.ok(allowed.json().uploadAuthorization);
    assert.deepEqual(seen, [expected, expected]);
  });

  it('keeps an unavailable status private and leaves the upload budget untouched', async () => {
    const logs: string[] = [];
    let failure = true;
    const server = await buildApp({
      logs,
      authorizationOptions: { principalConcurrencyLimit: 1 },
      previewPreparation: async () => {
        if (failure) throw new Error('RPC detail ' + privateMarker + ' ' + audioHash);
      }
    });
    const denied = await authorize(server, 'audio', audioBytes.length, audioHash);
    assert.equal(denied.statusCode, 503);
    assert.equal(denied.headers['cache-control'], 'no-store');
    assert.equal(denied.json().code, 'STREAMING_CAPACITY_UNAVAILABLE');
    assert.equal(denied.json().capacity, undefined);
    assert.equal(denied.json().uploadAuthorization, undefined);
    failure = false;
    assert.equal((await authorize(server, 'audio', audioBytes.length, audioHash)).statusCode, 200);
    for (const secret of [privateMarker, audioHash]) assert.ok(!(denied.body + logs.join('')).includes(secret));
  });

  it('checks only valid audio after authentication, purpose size and artist authority', async () => {
    let calls = 0;
    let artist = false;
    const server = await buildApp({
      authorizationOptions: { principalConcurrencyLimit: 4 },
      routeDeps: {
        checkArtistAuthority: async () =>
          artist ? { allowed: true, runtime: RUNTIME } : { allowed: false, code: 'ARTIST_RUNTIME_REQUIRED', reason: 'No artist' }
      },
      previewPreparation: async () => {
        calls++;
      }
    });
    const guest = await server.inject({ method: 'POST', url: '/api/uploads/authorize', payload: { purpose: 'audio', bytes: 8, contentHash: audioHash } });
    assert.equal(guest.statusCode, 401);
    assert.equal((await authorize(server, 'audio', 8, audioHash)).statusCode, 403);
    artist = true;
    assert.equal((await authorize(server, 'audio', 8, 'not-a-hash')).statusCode, 400);
    assert.equal((await authorize(server, 'audio', 100 * 1024 * 1024, audioHash)).statusCode, 413);
    assert.equal((await authorize(server, 'audio', 8)).statusCode, 200);
    assert.equal((await authorize(server, 'cover', 8)).statusCode, 200);
    assert.equal((await authorize(server, 'metadata', 8)).statusCode, 200);
    assert.equal(calls, 0);
    assert.equal((await authorize(server, 'audio', 8, audioHash)).statusCode, 200);
    assert.equal(calls, 1);
  });

  it('checks authority and session again after a slow availability read', async () => {
    type State = 'ready' | 'expired' | 'moved';
    let mode: State = 'ready';
    let next: State = 'expired';
    const server = await buildApp({
      authorizationOptions: { principalConcurrencyLimit: 1 },
      routeDeps: {
        verifySessionToken: () =>
          mode === 'expired'
            ? { valid: false, code: 'SESSION_EXPIRED', reason: 'Expired' }
            : { valid: true, address: ADDRESS, chainId: CHAIN_ID, jti: 'original' },
        checkArtistAuthority: async () => ({ allowed: true, runtime: mode === 'moved' ? ADDRESS : RUNTIME })
      },
      previewPreparation: async () => {
        mode = next;
      }
    });
    const check = () => authorize(server, 'audio', audioBytes.length, audioHash);
    assert.equal((await check()).statusCode, 401);
    mode = 'ready';
    next = 'moved';
    const stale = await check();
    assert.equal(stale.statusCode, 403);
    assert.equal(stale.json().uploadAuthorization, undefined);
    mode = 'ready';
    next = 'ready';
    assert.equal((await check()).statusCode, 200);
  });

  it('cancels the check on disconnect and discards a late result without charging the upload budget', async () => {
    let disconnect!: () => void, entered!: () => void, release!: () => void;
    const ready = new Promise<void>(resolve => (entered = resolve));
    const gate = new Promise<void>(resolve => (release = resolve));
    let cancelled = 0,
      checks = 0;
    const server = await buildApp({
      authorizationOptions: { principalByteLimit: audioBytes.length, principalConcurrencyLimit: 1 },
      previewPreparation: async (_scope, _owner, signal) => {
        if (++checks !== 1) return;
        signal?.addEventListener(
          'abort',
          () => {
            cancelled++;
          },
          { once: true }
        );
        entered();
        await gate;
      }
    });
    server.addHook('onRequest', async request => {
      if (request.url === '/api/uploads/authorize') disconnect = () => request.raw.emit('aborted');
    });
    const check = () => authorize(server, 'audio', audioBytes.length, audioHash);
    const stale = check();
    await ready;
    disconnect();
    release();
    const response = await stale;
    assert.equal(cancelled, 1);
    assert.equal(response.statusCode, 499);
    assert.equal(response.json().code, 'UPLOAD_CANCELLED');
    assert.equal(response.json().uploadAuthorization, undefined);
    assert.equal((await check()).statusCode, 200);
  });

  it('preserves a closed writer refusal without echoing internal details', async () => {
    const server = await buildApp({
      previewPreparation: async () => {
        const error = new PublicationAdmissionError();
        error.message = privateMarker;
        throw error;
      }
    });
    const reply = await authorize(server, 'audio', audioBytes.length, audioHash);
    assert.equal(reply.statusCode, 503);
    assert.deepEqual(reply.json(), { code: 'STREAMING_PUBLICATION_NOT_ADMITTED', error: new PublicationAdmissionError().message });
    assert.ok(!reply.body.includes(privateMarker));
  });

  it('discards a late quota result if the artist changed or could not be checked', async () => {
    for (const failedRead of [true, false]) {
      let checked = false;
      const server = await buildApp({
        routeDeps: {
          checkArtistAuthority: async () =>
            !checked
              ? { allowed: true, runtime: RUNTIME }
              : failedRead
                ? { allowed: false, code: 'RPC_UNAVAILABLE', reason: privateMarker }
                : { allowed: true, runtime: ADDRESS }
        },
        previewPreparation: async () => {
          checked = true;
          throw new PublicationCapacityError({ kind: 'release-slots', scope: 'artist' });
        }
      });
      const reply = await authorize(server, 'audio', audioBytes.length, audioHash);
      assert.equal(reply.statusCode, failedRead ? 503 : 403);
      assert.equal(reply.json().code, failedRead ? 'STREAMING_CAPACITY_UNAVAILABLE' : 'ARTIST_IDENTITY_MISMATCH');
      assert.equal(reply.json().capacity, undefined);
      assert.ok(!reply.body.includes(privateMarker));
    }
  });

  it('respects sign-out during the last authority read before returning either a deficit or an upload capability', async () => {
    for (const deficit of [false, true]) {
      let valid = true,
        reads = 0;
      const server = await buildApp({
        authorizationOptions: { principalByteLimit: audioBytes.length, principalConcurrencyLimit: 1 },
        routeDeps: {
          verifySessionToken: () =>
            valid ? { valid: true, address: ADDRESS, chainId: CHAIN_ID, jti: 'same' } : { valid: false, code: 'SESSION_REVOKED', reason: 'Signed out' },
          checkArtistAuthority: async () => {
            if (++reads === 2) valid = false;
            return { allowed: true, runtime: RUNTIME };
          }
        },
        previewPreparation: async () => {
          if (reads === 1 && deficit) throw new PublicationCapacityError({ kind: 'release-slots' });
        }
      });
      const check = () => authorize(server, 'audio', audioBytes.length, audioHash);
      const stale = await check();
      assert.equal(stale.statusCode, 401);
      assert.equal(stale.json().code, 'SESSION_REVOKED');
      assert.equal(stale.json().capacity, undefined);
      assert.equal(stale.json().uploadAuthorization, undefined);
      valid = true;
      assert.equal((await check()).statusCode, 200);
    }
  });

  it('cancels the custody read through the public edge and leaves the only upload slot free', async () => {
    let entered!: () => void, release!: () => void;
    const ready = new Promise<void>(resolve => (entered = resolve));
    const gate = new Promise<void>(resolve => (release = resolve));
    let first: AbortSignal | undefined;
    let attempts = 0;
    const custody = await buildApp({
      authorizationOptions: { principalByteLimit: audioBytes.length, principalConcurrencyLimit: 1 },
      previewPreparation: async (_scope, _owner, signal) => {
        if (++attempts !== 1) return;
        first = signal;
        entered();
        await gate;
      }
    });
    const origin = await custody.listen({ host: '127.0.0.1', port: 0 });
    const edge = Fastify();
    try {
      await registerCustodyProxy(edge, { origin, production: false, token: 'test-edge' });
      const base = await edge.listen({ host: '127.0.0.1', port: 0 });
      const check = (signal?: AbortSignal) =>
        fetch(base + '/api/uploads/authorize', {
          method: 'POST',
          signal,
          headers: { authorization: `Bearer ${SESSION_TOKEN}`, 'content-type': 'application/json' },
          body: JSON.stringify({ purpose: 'audio', bytes: audioBytes.length, contentHash: audioHash })
        });
      const client = new AbortController();
      const pending = check(client.signal);
      await Promise.race([
        ready,
        pending.then(response => {
          throw new Error('Unexpected early response ' + response.status);
        })
      ]);
      client.abort();
      await assert.rejects(pending, { name: 'AbortError' });
      assert.ok(first);
      if (!first.aborted) await once(first, 'abort', { signal: AbortSignal.timeout(3000) }).catch(() => {});
      assert.ok(first.aborted, 'The artist left after sending JSON, but custody is still waiting for the writer');
      release();
      const fresh = await check();
      assert.equal(fresh.status, 200);
      assert.equal(fresh.headers.get('cache-control'), 'no-store');
      assert.ok(((await fresh.json()) as { uploadAuthorization?: string }).uploadAuthorization);
      assert.equal(attempts, 2);
    } finally {
      release();
      await edge.close();
    }
  });

  it('never treats a positive preview as admission when another track claims the last slot', async () => {
    let called = 0;
    const server = await buildApp({
      previewPreparation: async () => {
        called++;
      },
      jobs: {
        enqueue: async () => {
          throw new PublicationCapacityError({ kind: 'release-slots' });
        }
      } as unknown as StreamingJobs
    });
    const auth = await authorize(server, 'audio', audioBytes.length, audioHash);
    assert.equal(called, 1);
    const late = await server.inject({
      method: 'POST',
      url: '/api/uploads/audio',
      headers: multipartHeaders(auth.json().uploadAuthorization),
      payload: multipartAudio(audioBytes, audioHash)
    });
    assert.equal(late.statusCode, 409);
    assert.deepEqual(late.json().capacity, { kind: 'release-slots' });
  });

  it('rejects unauthenticated callers', async () => {
    const server = await buildApp();
    const response = await server.inject({ method: 'POST', url: '/api/uploads/authorize', payload: { purpose: 'audio', bytes: 8 } });
    assert.equal(response.statusCode, 401);
    assert.equal(response.json().code, 'SESSION_REQUIRED');
  });

  it('issues a purpose- and byte-bound capability to a verified artist', async () => {
    const server = await buildApp();
    const response = await authorize(server, 'audio', audioBytes.length);
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().purpose, 'audio');
    assert.equal(response.json().maxBytes, audioBytes.length);
    assert.equal(typeof response.json().uploadAuthorization, 'string');
  });

  it('rejects a signed-in address without an artist runtime', async () => {
    const server = await buildApp({
      routeDeps: {
        checkArtistAuthority: async () => ({
          allowed: false,
          code: 'ARTIST_RUNTIME_REQUIRED',
          reason: 'Create an artist runtime before uploading release assets.'
        })
      }
    });
    const response = await authorize(server, 'cover', pngBytes.length);
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().code, 'ARTIST_RUNTIME_REQUIRED');
  });

  it('rejects reservations that exhaust the principal byte quota', async () => {
    const server = await buildApp({ authorizationOptions: { principalByteLimit: 10, globalByteLimit: 100 } });
    assert.equal((await authorize(server, 'audio', 8)).statusCode, 200);
    const exhausted = await authorize(server, 'cover', 3);
    assert.equal(exhausted.statusCode, 429);
    assert.equal(exhausted.json().code, 'UPLOAD_PRINCIPAL_QUOTA_EXCEEDED');
  });
});

describe('authorized upload routes', () => {
  it('returns the same actionable admission error for a new upload and a saved-job retry', async () => {
    const denied = async () => {
      throw new StreamingJobError('STREAMING_PUBLICATION_NOT_ADMITTED');
    };
    const server = await buildApp({ jobs: { enqueue: denied, retry: denied } as unknown as StreamingJobs });
    const grant = (await authorize(server, 'audio', audioBytes.length)).json().uploadAuthorization;
    const upload = await server.inject({
      method: 'POST',
      url: '/api/uploads/audio',
      headers: multipartHeaders(grant),
      payload: multipartAudio(audioBytes, audioHash)
    });
    const retry = await server.inject({
      method: 'POST',
      url: '/api/uploads/audio/jobs/12345678-1234-4234-8234-123456789abc/retry',
      headers: { authorization: `Bearer ${SESSION_TOKEN}` }
    });
    for (const response of [upload, retry]) {
      assert.equal(response.statusCode, 503);
      assert.equal(response.json().code, 'STREAMING_PUBLICATION_NOT_ADMITTED');
      assert.match(response.json().error, /contact the Dotify operator before trying again/);
      assert(!response.body.includes('Try publishing again'));
      assert(!response.body.includes('contentKey'));
    }
  });
  it('accepts detected audio bytes even when the declared MIME is untrusted', async () => {
    const server = await buildApp();
    const grant = (await authorize(server, 'audio', audioBytes.length)).json().uploadAuthorization;
    const response = await server.inject({
      method: 'POST',
      url: '/api/uploads/audio',
      headers: multipartHeaders(grant),
      payload: multipartAudio(audioBytes, audioHash, 'application/octet-stream')
    });
    assert.equal(response.statusCode, 202);
  });

  it('derives backend audio keys from the artist runtime-bound key scope', async () => {
    let derivationScope: unknown = null;
    const server = await buildApp({
      routeDeps: {
        deriveContentKeyBytes: input => {
          derivationScope = input;
          return Buffer.alloc(32, 7);
        }
      }
    });
    const grant = (await authorize(server, 'audio', audioBytes.length)).json().uploadAuthorization;
    const response = await server.inject({
      method: 'POST',
      url: '/api/uploads/audio',
      headers: multipartHeaders(grant),
      payload: multipartAudio(audioBytes, audioHash)
    });

    assert.equal(response.statusCode, 202);
    assert.deepEqual(derivationScope, {
      contentHash: audioHash,
      keyVersion: RELEASE_BOUND_CONTENT_KEY_VERSION,
      chainId: CHAIN_ID,
      runtimeAddress: RUNTIME
    });
  });

  it('uses the active key version for new backend audio uploads', async () => {
    let derivationScope: unknown = null;
    const activeVersion = 'dotify-content-key-v3' as const;
    const server = await buildApp({
      routeDeps: {
        getActiveContentKeyVersion: () => activeVersion,
        deriveContentKeyBytes: input => {
          derivationScope = input;
          return Buffer.alloc(32, 7);
        }
      }
    });
    const grant = (await authorize(server, 'audio', audioBytes.length)).json().uploadAuthorization;
    const response = await server.inject({
      method: 'POST',
      url: '/api/uploads/audio',
      headers: multipartHeaders(grant),
      payload: multipartAudio(audioBytes, audioHash)
    });

    assert.equal(response.statusCode, 202);
    assert.deepEqual(derivationScope, {
      contentHash: audioHash,
      keyVersion: activeVersion,
      chainId: CHAIN_ID,
      runtimeAddress: RUNTIME
    });
  });

  it('rejects spoofed audio MIME when the received bytes are an image', async () => {
    const server = await buildApp();
    const grant = (await authorize(server, 'audio', pngBytes.length)).json().uploadAuthorization;
    const spoofedHash = `0x${Buffer.from(blake2b(pngBytes, { dkLen: 32 })).toString('hex')}`;
    const response = await server.inject({
      method: 'POST',
      url: '/api/uploads/audio',
      headers: multipartHeaders(grant),
      payload: multipartAudio(pngBytes, spoofedHash, 'audio/mpeg')
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().code, 'UPLOAD_MEDIA_INVALID');
  });

  it('rejects a lone MPEG frame header without a complete frame sequence', async () => {
    const server = await buildApp();
    const grant = (await authorize(server, 'audio', truncatedMpegBytes.length)).json().uploadAuthorization;
    const response = await server.inject({
      method: 'POST',
      url: '/api/uploads/audio',
      headers: multipartHeaders(grant),
      payload: multipartAudio(truncatedMpegBytes, truncatedMpegHash, 'audio/mpeg')
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().code, 'UPLOAD_MEDIA_INVALID');
  });

  it('rejects a content hash that does not match the received audio bytes', async () => {
    const server = await buildApp();
    const grant = (await authorize(server, 'audio', audioBytes.length)).json().uploadAuthorization;
    const response = await server.inject({
      method: 'POST',
      url: '/api/uploads/audio',
      headers: multipartHeaders(grant),
      payload: multipartAudio(audioBytes, `0x${'ab'.repeat(32)}`)
    });
    assert.equal(response.statusCode, 400);
    assert.match(response.json().error, /contentHash does not match/i);
  });

  it('pins only sanitized cover files, including the full-size rendition', async () => {
    assert.ok(pngBytes.includes(privateMarker));
    let pinnedPaths: string[] = [];
    let pinMetadata: Record<string, string> | undefined;
    const logs: string[] = [];
    const server = await buildApp({
      logs,
      routeDeps: {
        pinFiles: async (files, name, keyvalues) => {
          assert.equal(name, 'dotify-cover');
          assert.ok(files.every(file => !Buffer.from(file.bytes).includes(privateMarker)));
          pinnedPaths = files.map(file => file.path);
          pinMetadata = keyvalues;
          return 'responsive-cover-cid';
        }
      }
    });
    const grant = (await authorize(server, 'cover', pngBytes.length)).json().uploadAuthorization;
    const response = await server.inject({
      method: 'POST',
      url: '/api/uploads/cover',
      headers: multipartHeaders(grant),
      payload: multipartFile('cover', `${privateMarker}.jpg`, 'image/jpeg', pngBytes)
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json().ref, 'ipfs://responsive-cover-cid/cover/640.webp');
    assert.equal(response.json().responsive.placeholder, 'ipfs://responsive-cover-cid/cover/placeholder.webp');
    assert.deepEqual(pinnedPaths, ['cover/placeholder.webp', 'cover/64.webp', 'cover/160.webp', 'cover/320.webp', 'cover/640.webp', 'cover/original.png']);
    assert.deepEqual(pinMetadata, { app: 'dotify', type: 'responsive-cover', variants: '64,160,320,640', original: 'metadata-stripped' });
    assert.ok(!JSON.stringify(pinMetadata).includes(privateMarker));
    assert.ok(!logs.join('').includes(privateMarker) && !response.body.includes(privateMarker));
  });

  it('refuses invalid, animated and oversized processed covers without storage or quota use', async () => {
    const broken = Buffer.concat([pngBytes.subarray(0, 33), pngBytes.subarray(-12)]);
    const animated = await sharp(Buffer.from([255, 0, 0, 0, 0, 255]), { raw: { width: 1, height: 2, channels: 3, pageHeight: 1 } })
      .gif({ delay: [100, 100] })
      .toBuffer();
    // Filtering compresses this gradient below the input limit, but the
    // full-size canonical PNG exceeds the public original's byte limit.
    const pixels = Buffer.alloc(1800 * 1024 * 3);
    for (let i = 0; i < pixels.length / 3; i++) pixels.writeUIntBE((i * 0x1234ab) & 0xffffff, i * 3, 3);
    const smallInput = await sharp(pixels, { raw: { width: 1800, height: 1024, channels: 3 } })
      .png({ adaptiveFiltering: true })
      .toBuffer();
    assert.ok(smallInput.length < COVER_MAX_BYTES);
    let stores = 0;
    const store = async () => {
      stores++;
      return 'unexpected';
    };
    const server = await buildApp({
      authorizationOptions: { principalByteLimit: smallInput.length, principalConcurrencyLimit: 1 },
      routeDeps: { pinFiles: store },
      publicAssets: store
    });
    for (const [bytes, status, message] of [
      [broken, 400, /valid still/],
      [animated, 400, /Animated covers/],
      [smallInput, 413, /prepared cover exceeds 5 MiB/]
    ] as const) {
      const grant = (await authorize(server, 'cover', bytes.length)).json().uploadAuthorization;
      const response = await server.inject({
        method: 'POST',
        url: '/api/uploads/cover',
        headers: multipartHeaders(grant),
        payload: multipartFile('cover', 'album.png', 'image/png', bytes)
      });
      assert.equal(response.statusCode, status);
      assert.equal(response.json().code, status === 413 ? 'UPLOAD_TOO_LARGE' : 'UPLOAD_MEDIA_INVALID');
      assert.match(response.json().error, message);
      assert.equal(response.json().ref, undefined);
    }
    assert.equal(stores, 0);
    assert.equal((await authorize(server, 'cover', smallInput.length)).statusCode, 200);
  });

  it('discards a late cover after disconnect while a fresh request can finish', async () => {
    let disconnect!: () => void, entered!: () => void, release!: () => void;
    const ready = new Promise<void>(resolve => (entered = resolve));
    const gate = new Promise<void>(resolve => (release = resolve));
    let attempts = 0,
      stores = 0;
    const server = await buildApp({
      authorizationOptions: { principalByteLimit: pngBytes.length * 2 },
      routeDeps: {
        createCover: async (bytes, extension) => {
          const cover = await createResponsiveCover(bytes, extension);
          if (++attempts === 1) {
            entered();
            await gate;
          }
          return cover;
        },
        pinFiles: async () => `stored-${++stores}`
      }
    });
    server.addHook('onRequest', async request => {
      if (request.url === '/api/uploads/cover') disconnect = () => request.raw.emit('aborted');
    });
    const send = async () => {
      const grant = (await authorize(server, 'cover', pngBytes.length)).json().uploadAuthorization;
      return server.inject({
        method: 'POST',
        url: '/api/uploads/cover',
        headers: multipartHeaders(grant),
        payload: multipartFile('cover', 'cover.png', 'image/png', pngBytes)
      });
    };
    const stale = send();
    await ready;
    disconnect();
    const fresh = await send();
    release();
    assert.equal(fresh.statusCode, 200);
    assert.equal((await stale).statusCode, 499);
    assert.equal(stores, 1);
    assert.equal((await authorize(server, 'cover', pngBytes.length)).statusCode, 200);
  });

  it('stops a queued cover when the client closes after the entire request arrived', { timeout: 12_000 }, async () => {
    let entered!: () => void;
    let released!: () => void;
    let reservationAttempts = 0;
    const queued = new Promise<void>(resolve => (entered = resolve));
    const finished = new Promise<void>(resolve => (released = resolve));
    const server = await buildApp({
      authorizationOptions: { principalByteLimit: pngBytes.length },
      publicAssets: async (_, kind, _owner, signal) => {
        assert.equal(kind, 'cover');
        entered();
        try {
          // Model waiting behind the single Bulletin writer. A real connection
          // closes here, with a completed body and no incoming abort event.
          await once(signal, 'abort', { signal: AbortSignal.timeout(5000) }).catch(() => {});
          signal.throwIfAborted();
          reservationAttempts++;
          return 'unexpected';
        } finally {
          released();
        }
      }
    });
    const address = await server.listen({ host: '127.0.0.1', port: 0 });
    const grant = (await authorize(server, 'cover', pngBytes.length)).json().uploadAuthorization;
    const client = httpRequest(address + '/api/uploads/cover', { method: 'POST', headers: multipartHeaders(grant) });
    client.on('error', () => {});
    try {
      client.end(multipartFile('cover', 'cover.png', 'image/png', pngBytes, audioHash));
      await queued;
      client.destroy();
      await finished;
      await new Promise<void>(resolve => setImmediate(resolve));
      assert.equal(reservationAttempts, 0);
      assert.equal((await authorize(server, 'cover', pngBytes.length)).statusCode, 200);
    } finally {
      client.destroy();
    }
  });

  it('identifies an earlier public cover reservation without leaking the job or advising a new upload', async () => {
    const server = await buildApp({
      authorizationOptions: { principalByteLimit: pngBytes.length },
      publicAssets: async () => {
        throw new CoverReservationConflictError();
      }
    });
    const grant = (await authorize(server, 'cover', pngBytes.length)).json().uploadAuthorization;
    const result = await server.inject({
      method: 'POST',
      url: '/api/uploads/cover',
      headers: multipartHeaders(grant),
      payload: multipartFile('cover', 'cover.png', 'image/png', pngBytes, audioHash)
    });
    assert.equal(result.statusCode, 409);
    assert.equal(result.headers['cache-control'], 'no-store');
    assert.deepEqual(result.json(), {
      code: 'UPLOAD_COVER_RESERVATION_CONFLICT',
      error: 'This cover doesn’t match the one already reserved for this track. Keep your draft and contact Dotify before trying again.'
    });
    assert.equal((await authorize(server, 'cover', pngBytes.length)).statusCode, 200);
  });

  it('rejects replay after one successful upload', async () => {
    const server = await buildApp();
    const grant = (await authorize(server, 'cover', pngBytes.length)).json().uploadAuthorization;
    const first = await server.inject({
      method: 'POST',
      url: '/api/uploads/cover',
      headers: multipartHeaders(grant),
      payload: multipartFile('cover', 'cover.txt', 'text/plain', pngBytes)
    });
    assert.equal(first.statusCode, 200);
    assert.equal(first.json().ref, 'ipfs://cover-directory-cid/cover/640.webp');
    assert.deepEqual(first.json().responsive.widths, [64, 160, 320, 640]);

    const replay = await server.inject({
      method: 'POST',
      url: '/api/uploads/cover',
      headers: multipartHeaders(grant),
      payload: multipartFile('cover', 'cover.png', 'image/png', pngBytes)
    });
    assert.equal(replay.statusCode, 409);
    assert.equal(replay.json().code, 'UPLOAD_AUTH_REPLAYED');
  });

  it('rejects an expired upload authorization', async () => {
    let now = 1_000;
    const server = await buildApp({ authorizationOptions: { now: () => now, authorizationTtlMs: 10 } });
    const grant = (await authorize(server, 'cover', pngBytes.length)).json().uploadAuthorization;
    now = 1_011;
    const response = await server.inject({
      method: 'POST',
      url: '/api/uploads/cover',
      headers: multipartHeaders(grant),
      payload: multipartFile('cover', 'cover.png', 'image/png', pngBytes)
    });
    assert.equal(response.statusCode, 401);
    assert.equal(response.json().code, 'UPLOAD_AUTH_EXPIRED');
  });

  it('releases quota after an interrupted outbound upload', async () => {
    const interrupted = new Error('client aborted');
    interrupted.name = 'AbortError';
    const server = await buildApp({
      authorizationOptions: { principalByteLimit: pngBytes.length, globalByteLimit: pngBytes.length },
      routeDeps: { pinFiles: async () => Promise.reject(interrupted) }
    });
    const grant = (await authorize(server, 'cover', pngBytes.length)).json().uploadAuthorization;
    const response = await server.inject({
      method: 'POST',
      url: '/api/uploads/cover',
      headers: multipartHeaders(grant),
      payload: multipartFile('cover', 'cover.png', 'image/png', pngBytes)
    });
    assert.equal(response.statusCode, 499);
    assert.equal(response.json().code, 'UPLOAD_CANCELLED');
    assert.equal((await authorize(server, 'cover', pngBytes.length)).statusCode, 200);
  });

  it('identifies a blocked cover account without exposing provider errors or recommending blind retries', async () => {
    const logs: string[] = [];
    const server = await buildApp({
      logs,
      routeDeps: {
        pinFiles: async () => {
          throw new PinataError('do-not-log-provider-secret', 502, 403);
        }
      }
    });
    const grant = (await authorize(server, 'cover', pngBytes.length)).json().uploadAuthorization;
    const response = await server.inject({
      method: 'POST',
      url: '/api/uploads/cover',
      headers: multipartHeaders(grant),
      payload: multipartFile('cover', 'cover.png', 'image/png', pngBytes)
    });
    assert.equal(response.statusCode, 502);
    assert.equal(response.json().code, 'UPLOAD_STORAGE_FAILED');
    assert.deepEqual(response.json().failure, { stage: 'cover', storageStatus: 403 });
    assert.match(response.json().error, /cover.*storage account needs attention/i);
    const diagnostic = logs.map(line => JSON.parse(line)).find(line => line.code === 'UPLOAD_STORAGE_FAILED');
    assert.equal(diagnostic.storageStatus, 403);
    assert.equal(diagnostic.stage, 'cover');
    assert(!response.body.includes('do-not-log-provider-secret'));
    assert(!logs.join('').includes('do-not-log-provider-secret'));
    assert.equal((await authorize(server, 'cover', pngBytes.length)).statusCode, 200);
  });
});

const validManifest = {
  schema: 'dotify.track.v2',
  createdAt: new Date().toISOString(),
  assets: { audioCID: 'audiocid', coverCID: 'covercid', encrypted: true, previewCID: 'previewcid' },
  track: {
    contentHash: `0x${'ab'.repeat(32)}`,
    title: 'Signal',
    artistName: 'Nova',
    description: '',
    durationSeconds: 237.4,
    accessMode: 'classic',
    priceDot: '1',
    requiredPersonhood: 'DIM1',
    zone: 'Studio'
  },
  editorial: {
    releaseKind: 'single',
    projectTitle: '',
    version: '',
    releaseDate: '',
    genres: ['Soul'],
    languages: ['French'],
    credits: [{ name: 'Artist', role: 'performer' }],
    label: '',
    productionLocation: '',
    explicitContent: false,
    isrc: '',
    copyrightNotice: '',
    masterNotice: ''
  },
  royalties: [{ recipient: 'r', bps: 10000 }],
  settlement: { target: 'evm', royaltyBps: 700, pricePlanck: '1' }
};

describe('POST /api/uploads/metadata', () => {
  it('distinguishes throttled release details from cover failures and omits invalid provider status values', async () => {
    let status = 429;
    const server = await buildApp({
      routeDeps: {
        pinJson: async () => {
          throw new PinataError('do-not-echo-provider-body', 502, status);
        }
      }
    });
    for (const selected of [429, 123456]) {
      status = selected;
      const grant = (await authorize(server, 'metadata', Buffer.byteLength(JSON.stringify(validManifest)))).json().uploadAuthorization;
      const response = await server.inject({
        method: 'POST',
        url: '/api/uploads/metadata',
        headers: { authorization: `Bearer ${grant}` },
        payload: validManifest
      });
      assert.equal(response.statusCode, 502);
      assert.deepEqual(response.json().failure, selected === 429 ? { stage: 'metadata', storageStatus: 429 } : { stage: 'metadata' });
      assert.match(response.json().error, selected === 429 ? /release details.*storage is busy/i : /release details.*storage is unavailable/i);
      assert(!response.body.includes('do-not-echo-provider-body'));
    }
  });

  it('accepts a valid manifest with a metadata-scoped authorization', async () => {
    const server = await buildApp();
    const bytes = Buffer.byteLength(JSON.stringify(validManifest));
    const grant = (await authorize(server, 'metadata', bytes)).json().uploadAuthorization;
    const response = await server.inject({
      method: 'POST',
      url: '/api/uploads/metadata',
      headers: { authorization: `Bearer ${grant}` },
      payload: validManifest
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().ref, 'ipfs://json-cid');
  });

  it('rejects a manifest with a non-string previewCID', async () => {
    const server = await buildApp();
    const bad = { ...validManifest, assets: { ...validManifest.assets, previewCID: 123 } };
    const bytes = Buffer.byteLength(JSON.stringify(bad));
    const grant = (await authorize(server, 'metadata', bytes)).json().uploadAuthorization;
    const response = await server.inject({
      method: 'POST',
      url: '/api/uploads/metadata',
      headers: { authorization: `Bearer ${grant}` },
      payload: bad
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().code, 'UPLOAD_MANIFEST_INVALID');
  });

  it('rejects incomplete editorial metadata before pinning it', async () => {
    const server = await buildApp();
    const { editorial: _editorial, ...missingEditorial } = validManifest;
    const bytes = Buffer.byteLength(JSON.stringify(missingEditorial));
    const grant = (await authorize(server, 'metadata', bytes)).json().uploadAuthorization;
    const response = await server.inject({
      method: 'POST',
      url: '/api/uploads/metadata',
      headers: { authorization: `Bearer ${grant}` },
      payload: missingEditorial
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().code, 'UPLOAD_MANIFEST_INVALID');
    assert.match(JSON.stringify(response.json().issues), /editorial/);
  });

  it('rejects a manifest whose request body exceeds its signed byte budget', async () => {
    const server = await buildApp();
    const bytes = Buffer.byteLength(JSON.stringify(validManifest));
    const grant = (await authorize(server, 'metadata', bytes - 1)).json().uploadAuthorization;
    const response = await server.inject({
      method: 'POST',
      url: '/api/uploads/metadata',
      headers: { authorization: `Bearer ${grant}` },
      payload: validManifest
    });
    assert.equal(response.statusCode, 413);
    assert.equal(response.json().code, 'UPLOAD_BUDGET_EXCEEDED');
  });
});

describe('asynchronous streaming upload boundary', () => {
  for (const veto of [false, true])
    it(`scopes upload, progress, retry and the exact removal review to the artist (storage veto ${veto})`, async () => {
      const root = await mkdtemp(path.join(tmpdir(), 'dotify-stream-upload-'));
      const directory = path.join(root, 'state');
      await initializeStreamingJobs(directory);
      let removalAllowed = true;
      const jobs = new StreamingJobs({
        directory,
        canDiscard: async () => removalAllowed,
        deriveKey: () => Buffer.alloc(32, 7),
        authority: async () => true,
        transcode: async () => {
          throw new Error('not needed for admission');
        },
        pin: async () => {
          throw new Error('not needed');
        }
      });
      try {
        await jobs.start(false);
        const server = await buildApp({
          jobs,
          routeDeps: {
            verifySessionToken: token =>
              token === SESSION_TOKEN
                ? { valid: true, address: ADDRESS, chainId: CHAIN_ID, jti: 'artist' }
                : token === 'other-artist'
                  ? { valid: true, address: '0x9999999999999999999999999999999999999999', chainId: CHAIN_ID, jti: 'other' }
                  : { valid: false, code: 'SESSION_INVALID', reason: 'Invalid' }
          }
        });
        const rejected = await server.inject({
          method: 'POST',
          url: '/api/uploads/audio',
          headers: multipartHeaders(),
          payload: multipartAudio(audioBytes, audioHash)
        });
        assert.equal(rejected.statusCode, 401);
        const authorization = (await authorize(server, 'audio', audioBytes.length)).json().uploadAuthorization;
        const response = await server.inject({
          method: 'POST',
          url: '/api/uploads/audio',
          headers: multipartHeaders(authorization),
          payload: multipartAudio(audioBytes, audioHash)
        });
        assert.equal(response.statusCode, 202);
        assert.equal(response.headers['cache-control'], 'no-store');
        const job = response.json();
        assert.equal(job.state, 'queued');
        assert.equal(job.result, undefined);
        assert(!response.body.includes('contentKey'));
        assert.equal((await server.inject({ url: `/api/uploads/audio/jobs/${job.id}` })).statusCode, 401);
        assert.equal(
          (await server.inject({ url: `/api/uploads/audio/jobs/${job.id}`, headers: { authorization: `Bearer ${SESSION_TOKEN}` } })).statusCode,
          200
        );
        assert.equal((await server.inject({ url: `/api/uploads/audio/jobs/${job.id}`, headers: { authorization: 'Bearer other-artist' } })).statusCode, 404);
        assert.equal(
          (await server.inject({ method: 'POST', url: `/api/uploads/audio/jobs/${job.id}/retry`, headers: { authorization: 'Bearer other-artist' } }))
            .statusCode,
          404
        );
        assert.equal(
          (
            await server.inject({
              method: 'POST',
              url: '/api/uploads/audio',
              headers: multipartHeaders(authorization),
              payload: multipartAudio(audioBytes, audioHash)
            })
          ).statusCode,
          409
        );
        const endpoint = `/api/uploads/audio/jobs/${job.id}`;
        const headers = { authorization: `Bearer ${SESSION_TOKEN}` };
        const review = async () => {
          const response = await server.inject({ url: endpoint, headers });
          assert.equal(response.statusCode, 200);
          assert.equal(response.headers['cache-control'], 'no-store');
          return response.json();
        };
        const remove = (payload?: Record<string, unknown>, authorization = headers.authorization) =>
          server.inject({
            method: 'POST',
            url: endpoint + '/discard',
            headers: { authorization },
            payload
          });
        assert.equal((await remove()).json().code, 'STREAMING_JOB_ACTIVE');
        await jobs.runNext();
        for (let attempt = 1; attempt < 3; attempt++) {
          const failed = await review();
          assert.equal(failed.attempts, attempt);
          assert.equal(failed.removalReview, undefined);
          assert.equal((await remove()).json().code, 'STREAMING_REVIEW_CHANGED');
          assert.equal((await server.inject({ method: 'POST', url: endpoint + '/retry', headers })).statusCode, 200);
          await jobs.runNext();
        }
        const exhausted = await review();
        assert.equal(exhausted.state, 'failed');
        assert.equal(exhausted.attempts, 3);
        assert.match(exhausted.removalReview, /^[0-9a-f-]{36}$/);
        const payload = { removalReview: exhausted.removalReview, runtimeAddress: RUNTIME, contentHash: audioHash };
        assert.equal((await remove(payload, 'Bearer other-artist')).statusCode, 404);
        for (const stale of [
          undefined,
          { ...payload, runtimeAddress: ADDRESS },
          { ...payload, contentHash: '0x' + '91'.repeat(32) },
          { ...payload, removalReview: job.id }
        ]) {
          const denied = await remove(stale);
          assert.equal(denied.statusCode, 409);
          assert.equal(denied.json().code, 'STREAMING_REVIEW_CHANGED');
          assert(!denied.body.includes(exhausted.removalReview));
        }
        removalAllowed = !veto;
        const decision = await remove(payload);
        assert.equal(decision.headers['cache-control'], 'no-store');
        if (veto) {
          assert.equal(decision.statusCode, 409);
          assert.equal(decision.json().code, 'STREAMING_RECOVERY_REQUIRED');
          assert.match(decision.json().error, /music is saved/);
          assert.equal((await review()).removalReview, undefined);
          removalAllowed = true;
          assert.equal((await remove(payload)).json().code, 'STREAMING_REVIEW_CHANGED');
        } else {
          assert.equal(decision.statusCode, 204);
          assert.equal(jobs.get(job.id, ADDRESS, CHAIN_ID), null);
          assert.equal((await remove(payload)).statusCode, 404);
        }
      } finally {
        await jobs.stop();
        await rm(root, { recursive: true, force: true });
      }
    });
});

it('refuses audio publication without a streaming worker instead of producing an older format', async () => {
  const server = await buildApp({ jobs: null });
  const response = await server.inject({
    method: 'POST',
    url: '/api/uploads/audio',
    headers: multipartHeaders(),
    payload: multipartAudio(audioBytes, audioHash)
  });
  assert.equal(response.statusCode, 503);
  assert.equal(response.json().code, 'STREAMING_UNAVAILABLE');
  assert.equal(response.json().ref, undefined);
});

it('returns private refill details for an authorized cover and releases its upload reservation', async () => {
  const capacity = {
    kind: 'bulletin-quota' as const,
    account: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
    genesis: `0x${'ab'.repeat(32)}`,
    transactions: 1,
    storageBytes: '6',
    renewalBytes: '0'
  };
  const server = await buildApp({
    authorizationOptions: { principalByteLimit: pngBytes.length, principalConcurrencyLimit: 1 },
    publicAssets: async () => {
      throw new PublicationCapacityError(capacity);
    }
  });
  const grant = (await authorize(server, 'cover', pngBytes.length)).json().uploadAuthorization;
  const cover = await server.inject({
    method: 'POST',
    url: '/api/uploads/cover',
    headers: multipartHeaders(grant),
    payload: multipartFile('cover', 'cover.png', 'image/png', pngBytes, audioHash)
  });
  assert.equal(cover.statusCode, 409);
  assert.equal(cover.headers['cache-control'], 'no-store');
  assert.deepEqual(cover.json().capacity, capacity);
  assert.equal((await authorize(server, 'cover', pngBytes.length)).statusCode, 200);
});

it('routes authorized public assets to Bulletin without touching Pinata and returns usable immutable paths', async () => {
  const calls: Array<{ kind: string; owner: unknown; paths: string[] }> = [];
  const server = await buildApp({
    routeDeps: {
      pinFiles: async () => {
        throw new Error('Pinata must not be used');
      },
      pinJson: async () => {
        throw new Error('Pinata must not be used');
      }
    },
    publicAssets: async (files, kind, owner) => {
      if (kind === 'cover') {
        assert.equal(files.length, 6);
        assert.ok(files.every(file => !Buffer.from(file.bytes).includes(privateMarker)));
      }
      calls.push({ kind, owner, paths: files.map(file => file.path) });
      return 'bulletin-root';
    }
  });
  assert.equal((await server.inject({ method: 'POST', url: '/api/uploads/metadata', payload: validManifest })).statusCode, 401);
  assert.equal(calls.length, 0);
  let grant = (await authorize(server, 'cover', pngBytes.length)).json().uploadAuthorization;
  const image = await server.inject({
    method: 'POST',
    url: '/api/uploads/cover',
    headers: multipartHeaders(grant),
    payload: multipartFile('cover', 'cover.png', 'image/png', pngBytes, audioHash)
  });
  assert.equal(image.statusCode, 200);
  assert.equal(image.json().ref, 'ipfs://bulletin-root/cover/640.webp');
  assert.equal((calls[0].owner as { contentHash: string }).contentHash, audioHash);
  assert.equal((calls[0].owner as { keyVersion: string }).keyVersion, RELEASE_BOUND_CONTENT_KEY_VERSION);
  grant = (await authorize(server, 'metadata', Buffer.byteLength(JSON.stringify(validManifest)))).json().uploadAuthorization;
  const metadata = await server.inject({
    method: 'POST',
    url: '/api/uploads/metadata',
    headers: { authorization: `Bearer ${grant}` },
    payload: validManifest
  });
  assert.equal(metadata.statusCode, 200);
  assert.equal(metadata.json().ref, 'ipfs://bulletin-root/release.json');
  assert.deepEqual(
    calls.map(call => call.kind),
    ['cover', 'metadata']
  );
  assert.deepEqual(calls[1].paths, ['release.json']);
  const owner = calls[1].owner as { address: string; runtimeAddress: string; chainId: number };
  assert.equal(owner.address, ADDRESS);
  assert.equal(owner.runtimeAddress, RUNTIME);
  assert.equal(owner.chainId, CHAIN_ID);
});

it('returns a non-cacheable recovery offer only after metadata authorization and releases its lease', async () => {
  let calls = 0;
  const logs: string[] = [];
  const preparedRelease = { owner: ADDRESS, runtimeAddress: RUNTIME, chainId: CHAIN_ID, manifest: validManifest };
  const server = await buildApp({
    logs,
    publicAssets: async () => {
      calls++;
      throw new PreparedReleaseConflictError(preparedRelease as ConstructorParameters<typeof PreparedReleaseConflictError>[0], ['title', 'cover']);
    }
  });
  const request = (grant?: string) =>
    server.inject({
      method: 'POST',
      url: '/api/uploads/metadata',
      headers: grant ? { authorization: `Bearer ${grant}` } : {},
      payload: validManifest
    });
  const denied = await request();
  assert.equal(denied.statusCode, 401);
  assert.equal(calls, 0);
  assert.ok(!denied.body.includes('preparedRelease'));
  const grant = (await authorize(server, 'metadata', Buffer.byteLength(JSON.stringify(validManifest)))).json().uploadAuthorization;
  const conflict = await request(grant);
  assert.equal(conflict.statusCode, 409);
  assert.equal(conflict.headers['cache-control'], 'no-store');
  assert.deepEqual(conflict.json().preparedRelease, preparedRelease);
  assert.deepEqual(conflict.json().fields, ['title', 'cover']);
  assert.equal(conflict.json().code, 'UPLOAD_PREPARED_RELEASE_CONFLICT');
  assert.ok(logs.every(line => !line.includes('preparedRelease') && !line.includes('Soul')));
  const next = await authorize(server, 'metadata', Buffer.byteLength(JSON.stringify(validManifest)));
  assert.equal(next.statusCode, 200);
});

it('A03 denies mismatched artist identity before issuing any upload capacity and allows a later verified artist retry', async () => {
  let allowed = false,
    issued = 0;
  const authorizations = createUploadAuthorizationService({ epoch: 'A03', masterSecret: () => '11'.repeat(32) });
  const issue = authorizations.issue.bind(authorizations);
  authorizations.issue = input => {
    issued++;
    return issue(input);
  };
  const server = await buildApp({
    routeDeps: {
      authorizations,
      checkArtistAuthority: async () =>
        allowed ? { allowed: true, runtime: RUNTIME } : { allowed: false, code: 'ARTIST_IDENTITY_MISMATCH', reason: 'Select the artist account.' }
    }
  });
  const denied = await authorize(server, 'audio', audioBytes.length);
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.json().code, 'ARTIST_IDENTITY_MISMATCH');
  assert.equal(denied.json().uploadAuthorization, undefined);
  assert.equal(issued, 0);
  allowed = true;
  assert.equal((await authorize(server, 'audio', audioBytes.length)).statusCode, 200);
  assert.equal(issued, 1);
});
