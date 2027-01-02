import { CoverReservationConflictError } from '../services/bulletinReleaseAdmission.js';
import { PreparedReleaseConflictError } from '../services/bulletinMetadataRepair.js';
import { dotifyManifestSchema } from '../services/releaseManifest.js';
import { PublicAssetStorageError, type PublicAssetKind, type PublicAssetOwner } from '../services/bulletinPublicAssets.js';
import { requestAbortController } from '../services/requestAbortController.js';
import type { StreamingScope } from '../services/streamingFormat.js';
import { StreamingJobError, type StreamingJobs } from '../services/streamingJobs.js';
import { PublicationAdmissionError, PublicationCapacityError } from '../services/publicationAdmission.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { blake2b } from '@noble/hashes/blake2';
import { z } from 'zod';
import { checkArtistAuthority as defaultCheckArtistAuthority, type ArtistAuthorityResult } from '../services/chainAccess.js';
import {
  deriveContentKeyBytes as defaultDeriveContentKeyBytes,
  getActiveContentKeyVersion,
  type ContentKeyDerivationInput,
  type ContentKeyVersion
} from '../services/keyVault.js';
import { detectAudioMedia, detectImageMedia } from '../services/mediaValidation.js';
import { AnimatedCoverError, COVER_MAX_BYTES, CoverSizeError, createResponsiveCover, type ResponsiveCover } from '../services/coverVariants.js';
import { PinataError, PinataUnconfiguredError, pinFilesToPinata, pinJsonToPinata, type PinataFile } from '../services/pinata.js';
import { verifySessionToken as defaultVerifySessionToken, type SessionVerification } from '../services/sessionTokens.js';
import {
  uploadAuthorizationService,
  type UploadAuthorizationErrorCode,
  type UploadAuthorizationService,
  type UploadLease,
  type UploadPurpose
} from '../services/uploadAuthorizations.js';

export const AUDIO_MAX_BYTES = 50 * 1024 * 1024;
export { COVER_MAX_BYTES };
export const META_MAX_BYTES = 50 * 1024;

const PURPOSE_LIMITS: Record<UploadPurpose, number> = {
  audio: AUDIO_MAX_BYTES,
  cover: COVER_MAX_BYTES,
  metadata: META_MAX_BYTES
};

const contentHashSchema = z.string().regex(/^0x[0-9a-fA-F]{64}$/, 'contentHash must be 0x-prefixed 32-byte hex');
const authorizationRequestSchema = z.object({
  purpose: z.enum(['audio', 'cover', 'metadata']),
  bytes: z.number().int().positive(),
  contentHash: contentHashSchema.optional()
});

type PinFiles = (files: PinataFile[], name: string, keyvalues?: Record<string, string>, signal?: AbortSignal) => Promise<string>;
type PinJson = (json: unknown, name: string, keyvalues?: Record<string, string>, signal?: AbortSignal) => Promise<string>;

export type UploadRouteDeps = {
  verifySessionToken: (token: string) => SessionVerification | Promise<SessionVerification>;
  checkArtistAuthority: (requester: string) => Promise<ArtistAuthorityResult>;
  authorizations: UploadAuthorizationService;
  getActiveContentKeyVersion: () => ContentKeyVersion;
  deriveContentKeyBytes: (input: ContentKeyDerivationInput) => Buffer | null;
  createCover: (bytes: Uint8Array, originalExtension: string) => Promise<ResponsiveCover>;
  pinFiles: PinFiles;
  pinJson: PinJson;
};

const defaultDeps: UploadRouteDeps = {
  verifySessionToken: defaultVerifySessionToken,
  checkArtistAuthority: defaultCheckArtistAuthority,
  authorizations: uploadAuthorizationService,
  getActiveContentKeyVersion,
  deriveContentKeyBytes: defaultDeriveContentKeyBytes,
  createCover: createResponsiveCover,
  pinFiles: pinFilesToPinata,
  pinJson: pinJsonToPinata
};

function badRequest(reply: FastifyReply, error: string, code = 'UPLOAD_INVALID') {
  return reply.status(400).send({ error, code });
}

function bearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header) return null;
  const match = /^Bearer\s+([^\s]+)$/i.exec(header);
  return match?.[1] ?? null;
}

function authorizationError(reply: FastifyReply, code: UploadAuthorizationErrorCode, reason: string) {
  const status =
    code === 'UPLOAD_AUTH_NOT_CONFIGURED'
      ? 503
      : code.includes('QUOTA') || code.includes('CONCURRENCY')
        ? 429
        : code === 'UPLOAD_PURPOSE_MISMATCH'
          ? 403
          : code === 'UPLOAD_AUTH_REPLAYED'
            ? 409
            : 401;
  return reply.status(status).send({ error: reason, code });
}

function replyWithPublicationCapacity(reply: FastifyReply, error: PublicationCapacityError) {
  return reply.header('Cache-Control', 'no-store').status(409).send({ code: error.code, error: error.message, capacity: error.capacity });
}

function handleUploadError(error: unknown, request: FastifyRequest, reply: FastifyReply, stage: 'cover' | 'metadata') {
  if (error instanceof PublicationCapacityError) return replyWithPublicationCapacity(reply, error);
  if (stage === 'cover' && error instanceof CoverReservationConflictError) {
    return reply.header('Cache-Control', 'no-store').status(409).send({ code: 'UPLOAD_COVER_RESERVATION_CONFLICT', error: error.message });
  }
  if (error instanceof PreparedReleaseConflictError && stage === 'metadata') {
    request.log.info({ code: 'UPLOAD_PREPARED_RELEASE_CONFLICT', fields: error.fields }, 'Prepared release differs from draft');
    return reply.header('Cache-Control', 'no-store').status(409).send({
      code: 'UPLOAD_PREPARED_RELEASE_CONFLICT',
      error: error.message,
      fields: error.fields,
      preparedRelease: error.preparedRelease
    });
  }
  if (error instanceof PublicAssetStorageError) {
    request.log.warn({ code: 'UPLOAD_STORAGE_FAILED', failure: { stage } }, 'Public asset storage needs attention');
    return reply.status(503).send({
      code: 'UPLOAD_STORAGE_FAILED',
      failure: { stage },
      error: 'Storage could not confirm this asset. Your draft is safe. Please contact the Dotify operator before retrying.'
    });
  }
  if (error instanceof PinataUnconfiguredError) {
    return reply.status(503).send({ error: 'Upload service is not configured. Contact the operator.', code: 'UPLOAD_STORAGE_NOT_CONFIGURED' });
  }
  if (error instanceof PinataError) {
    const providerStatus = error.providerStatus;
    const storageStatus =
      typeof providerStatus === 'number' && Number.isInteger(providerStatus) && providerStatus >= 400 && providerStatus <= 599 ? providerStatus : undefined;
    const failure = { stage, ...(storageStatus === undefined ? {} : { storageStatus }) };
    // Provider messages/bodies can contain submitted data or credentials.
    request.log.warn({ code: 'UPLOAD_STORAGE_FAILED', ...failure }, 'Release asset storage failed');
    const asset = stage === 'cover' ? 'The cover' : 'The release details';
    const message =
      storageStatus === 401 || storageStatus === 403
        ? `${asset} could not be saved. The storage account needs attention before you retry. Your draft is safe.`
        : storageStatus === 429
          ? `${asset} could not be saved because storage is busy. Your draft is safe; wait a moment before retrying.`
          : `${asset} could not be saved because storage is unavailable. Your draft is safe; try again later.`;
    return reply.status(502).send({ error: message, code: 'UPLOAD_STORAGE_FAILED', failure });
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return reply.status(499).send({ error: 'Upload was cancelled before storage completed.', code: 'UPLOAD_CANCELLED' });
  }
  throw error;
}

async function beginAuthorizedUpload(
  request: FastifyRequest,
  reply: FastifyReply,
  purpose: UploadPurpose,
  authorizations: UploadAuthorizationService
): Promise<UploadLease | null> {
  const token = bearerToken(request);
  if (!token) {
    reply.status(401).send({ error: 'A scoped upload authorization is required.', code: 'UPLOAD_AUTH_REQUIRED' });
    return null;
  }
  const result = await authorizations.begin(token, purpose);
  if (!result.ok) {
    authorizationError(reply, result.code, result.reason);
    return null;
  }
  return result.lease;
}

function multipartLimitError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : '';
  return message.toLowerCase().includes('file size limit') || message.includes('FST_MULTIPART');
}

type PreviewPreparation = (scope: StreamingScope, owner: string, signal?: AbortSignal) => Promise<void>;

function unavailablePreview(reply: FastifyReply) {
  return reply
    .status(503)
    .send({ code: 'STREAMING_CAPACITY_UNAVAILABLE', error: 'Storage capacity could not be checked. Keep this draft open and try again.' });
}

// The finalized read can outlive a session or its artist binding. Recheck
// before returning a budget decision as well as before issuing a capability.
async function previewAudio(
  deps: UploadRouteDeps,
  preview: PreviewPreparation,
  input: { session: Extract<SessionVerification, { valid: true }>; token: string; runtime: string; contentHash: string },
  reply: FastifyReply
): Promise<true | void> {
  const { session, token, runtime, contentHash } = input;
  const abort = requestAbortController(reply.request, reply);
  try {
    const scope: StreamingScope = {
      chainId: session.chainId,
      runtimeAddress: runtime.toLowerCase(),
      contentHash: contentHash.toLowerCase(),
      keyVersion: deps.getActiveContentKeyVersion()
    };
    abort.signal.throwIfAborted();
    const result = await preview(scope, session.address.toLowerCase(), abort.signal).then(
      () => null,
      (error: unknown) => ({ error })
    );
    abort.signal.throwIfAborted();
    const artist = await deps.checkArtistAuthority(session.address);
    const current = await deps.verifySessionToken(token);
    abort.signal.throwIfAborted();
    if (!current.valid) return reply.status(401).send({ error: current.reason, code: current.code });
    if (current.jti !== session.jti || current.chainId !== session.chainId || current.address.toLowerCase() !== session.address.toLowerCase()) {
      return reply.status(401).send({ error: 'Sign in again before uploading.', code: 'SESSION_INVALID' });
    }
    if (!artist.allowed) {
      if (artist.code === 'RPC_UNAVAILABLE') return unavailablePreview(reply);
      return reply.status(403).send({ error: artist.reason, code: artist.code });
    }
    if (artist.runtime.toLowerCase() !== scope.runtimeAddress) {
      return reply.status(403).send({ error: 'The artist space changed. Review the draft before trying again.', code: 'ARTIST_IDENTITY_MISMATCH' });
    }
    if (deps.getActiveContentKeyVersion() !== scope.keyVersion) return unavailablePreview(reply);
    if (result === null) return true;
    if (result.error instanceof PublicationCapacityError) return replyWithPublicationCapacity(reply, result.error);
    if (result.error instanceof PublicationAdmissionError)
      return reply.status(503).send({ code: result.error.code, error: new PublicationAdmissionError().message });
    return unavailablePreview(reply);
  } catch {
    if (abort.signal.aborted) return reply.status(499).send({ error: 'The storage check was cancelled.', code: 'UPLOAD_CANCELLED' });
    return unavailablePreview(reply);
  } finally {
    abort.detach();
  }
}

export function createUploadRoutes(
  deps: UploadRouteDeps = defaultDeps,
  jobs?: StreamingJobs,
  publicAssets?: (files: PinataFile[], kind: PublicAssetKind, owner: PublicAssetOwner, signal: AbortSignal) => Promise<string>,
  previewPreparation?: PreviewPreparation
) {
  return async function uploadRoutes(app: FastifyInstance): Promise<void> {
    const sessionForJob = async (request: FastifyRequest, reply: FastifyReply) => {
      reply.header('Cache-Control', 'no-store');
      const token = bearerToken(request);
      const session = token ? await deps.verifySessionToken(token) : null;
      if (!session?.valid) {
        reply.status(401).send({ error: 'Sign in to continue preparing your music.', code: 'SESSION_REQUIRED' });
        return null;
      }
      if (!jobs) {
        reply.status(503).send({ error: 'Audio preparation is not configured.', code: 'STREAMING_NOT_CONFIGURED' });
        return null;
      }
      return session;
    };
    app.get<{ Params: { id: string } }>('/audio/jobs/:id', async (request, reply) => {
      const session = await sessionForJob(request, reply);
      if (!session) return;
      try {
        const job = jobs!.get(request.params.id, session.address, session.chainId);
        if (!job) return reply.status(404).send({ error: 'Audio preparation was not found for this account.', code: 'STREAMING_JOB_NOT_FOUND' });
        return reply.send(job);
      } catch (error) {
        if (error instanceof StreamingJobError)
          return reply.status(error.status).send({ error: 'Audio preparation is temporarily unavailable.', code: error.code });
        throw error;
      }
    });
    app.post<{ Params: { id: string } }>('/audio/jobs/:id/discard', async (request, reply) => {
      const session = await sessionForJob(request, reply);
      if (!session) return;
      try {
        await jobs!.discard(request.params.id, session.address, session.chainId, request.body);
        return reply.status(204).send();
      } catch (error) {
        if (error instanceof StreamingJobError)
          return reply.status(error.status).send({
            error:
              error.code === 'STREAMING_RECOVERY_REQUIRED'
                ? 'Your music is saved. A previous storage operation needs to be checked before this preparation can be removed. Please contact the Dotify operator.'
                : error.code === 'STREAMING_REVIEW_CHANGED'
                  ? 'Check this preparation again before confirming removal.'
                  : 'Only a failed preparation can be removed by its artist.',
            code: error.code
          });
        throw error;
      }
    });
    app.post<{ Params: { id: string } }>('/audio/jobs/:id/retry', async (request, reply) => {
      const session = await sessionForJob(request, reply);
      if (!session) return;
      try {
        return reply.send(await jobs!.retry(request.params.id, session.address, session.chainId));
      } catch (error) {
        if (error instanceof PublicationCapacityError) return replyWithPublicationCapacity(reply, error);
        if (error instanceof StreamingJobError)
          return reply.status(error.status).send({
            error:
              error.code === 'STREAMING_PUBLICATION_NOT_ADMITTED'
                ? new PublicationAdmissionError().message
                : error.code === 'STREAMING_RETRY_LIMIT'
                  ? 'This preparation has reached its retry limit. Your draft is safe. Please contact the Dotify operator to recover it.'
                  : 'Audio preparation could not be restarted. Your upload is still saved.',
            code: error.code
          });
        throw error;
      }
    });
    app.post('/authorize', async (request: FastifyRequest, reply: FastifyReply) => {
      reply.header('Cache-Control', 'no-store');
      const token = bearerToken(request);
      if (!token) return reply.status(401).send({ error: 'Sign in before requesting upload capacity.', code: 'SESSION_REQUIRED' });

      const session = await deps.verifySessionToken(token);
      if (!session.valid) return reply.status(401).send({ error: session.reason, code: session.code });

      const parsed = authorizationRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: 'Invalid upload authorization request',
          code: 'UPLOAD_AUTH_REQUEST_INVALID',
          issues: parsed.error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message }))
        });
      }
      const purposeLimit = PURPOSE_LIMITS[parsed.data.purpose];
      if (parsed.data.bytes > purposeLimit) {
        return reply.status(413).send({
          error: `${parsed.data.purpose} upload exceeds the ${purposeLimit} byte limit.`,
          code: 'UPLOAD_TOO_LARGE'
        });
      }

      const authority = await deps.checkArtistAuthority(session.address);
      if (!authority.allowed) {
        const status = authority.code === 'RPC_UNAVAILABLE' ? 503 : 403;
        return reply.status(status).send({ error: authority.reason, code: authority.code });
      }

      // Only a new audio submission can ask for this early estimate. The
      // fingerprint is a hint, never a proof, ticket, or reservation. /audio
      // hashes the actual source and still performs authoritative admission.
      if (previewPreparation && parsed.data.purpose === 'audio' && parsed.data.contentHash) {
        const audio = { session, token, runtime: authority.runtime, contentHash: parsed.data.contentHash };
        if ((await previewAudio(deps, previewPreparation, audio, reply)) !== true) return reply;
      }

      const issued = await deps.authorizations.issue({
        address: session.address,
        runtimeAddress: authority.runtime,
        chainId: session.chainId,
        purpose: parsed.data.purpose,
        maxBytes: parsed.data.bytes
      });
      if (!issued.ok) return authorizationError(reply, issued.code, issued.reason);
      return reply.status(200).send({
        uploadAuthorization: issued.token,
        expiresAt: issued.expiresAt,
        purpose: issued.purpose,
        maxBytes: issued.maxBytes
      });
    });

    app.post('/audio', async (request: FastifyRequest, reply: FastifyReply) => {
      if (!jobs) return reply.code(503).send({ code: 'STREAMING_UNAVAILABLE', error: 'Audio preparation is unavailable. Please try again later.' });
      const lease = await beginAuthorizedUpload(request, reply, 'audio', deps.authorizations);
      if (!lease) return;
      const abort = requestAbortController(request, reply);
      let completed = false;

      try {
        let fileBuffer: Buffer | undefined;
        let contentHash = '';
        try {
          for await (const part of request.parts({ limits: { fileSize: Math.min(AUDIO_MAX_BYTES, lease.payload.maxBytes), files: 1 } })) {
            if (part.type === 'file' && part.fieldname === 'audio') {
              fileBuffer = await part.toBuffer();
            } else if (part.type === 'file') {
              part.file.resume();
            } else if (part.type === 'field' && part.fieldname === 'contentHash') {
              contentHash = typeof part.value === 'string' ? part.value.trim() : '';
            }
          }
        } catch (error) {
          if (multipartLimitError(error)) {
            return reply.status(413).send({ error: 'Audio file exceeds its authorized byte budget.', code: 'UPLOAD_BUDGET_EXCEEDED' });
          }
          throw error;
        }

        if (!fileBuffer || fileBuffer.length === 0) return badRequest(reply, 'No audio file received. Include the file as field "audio".');
        if (fileBuffer.length > lease.payload.maxBytes) {
          return reply.status(413).send({ error: 'Audio file exceeds its authorized byte budget.', code: 'UPLOAD_BUDGET_EXCEEDED' });
        }
        const media = detectAudioMedia(fileBuffer);
        if (!media) return badRequest(reply, 'Received bytes are not a supported audio file.', 'UPLOAD_MEDIA_INVALID');

        const hashCheck = contentHashSchema.safeParse(contentHash);
        if (!hashCheck.success) return badRequest(reply, 'contentHash field is required and must be a 0x-prefixed 32-byte hex string.');
        const normalizedHash = hashCheck.data.toLowerCase();
        const uploadedContentHash = `0x${Buffer.from(blake2b(fileBuffer, { dkLen: 32 })).toString('hex')}`;
        if (uploadedContentHash !== normalizedHash) {
          return badRequest(reply, 'contentHash does not match the uploaded audio file. Select the file again and retry.');
        }

        const keyVersion = deps.getActiveContentKeyVersion();
        const contentKey = deps.deriveContentKeyBytes({
          contentHash: normalizedHash,
          keyVersion,
          chainId: lease.payload.chainId,
          runtimeAddress: lease.payload.runtimeAddress
        });
        if (!contentKey) {
          return reply.status(503).send({
            error: `Server-side encryption is not configured for content-key version ${keyVersion}. Retain that version secret or configure a new active version.`,
            code: 'CONTENT_KEY_NOT_CONFIGURED'
          });
        }

        try {
          abort.signal.throwIfAborted();
          const job = await jobs.enqueue({
            owner: lease.payload.address,
            scope: {
              chainId: lease.payload.chainId,
              runtimeAddress: lease.payload.runtimeAddress.toLowerCase(),
              contentHash: normalizedHash,
              keyVersion
            },
            master: fileBuffer
          });
          completed = await lease.complete(fileBuffer.length);
          if (!completed) return reply.status(500).send({ error: 'Upload quota accounting failed.', code: 'UPLOAD_ACCOUNTING_FAILED' });
          return reply.header('Cache-Control', 'no-store').status(202).send(job);
        } catch (error) {
          if (error instanceof PublicationCapacityError) return replyWithPublicationCapacity(reply, error);
          if (error instanceof StreamingJobError)
            return reply.status(error.status).send({
              error:
                error.code === 'STREAMING_PUBLICATION_NOT_ADMITTED'
                  ? new PublicationAdmissionError().message
                  : 'Audio preparation is busy or unavailable. Please try again.',
              code: error.code
            });
          throw error;
        } finally {
          contentKey.fill(0);
          fileBuffer.fill(0);
        }
      } finally {
        abort.detach();
        if (!completed) await lease.abort();
      }
    });

    app.post('/cover', async (request: FastifyRequest, reply: FastifyReply) => {
      const lease = await beginAuthorizedUpload(request, reply, 'cover', deps.authorizations);
      if (!lease) return;
      const abort = requestAbortController(request, reply);
      let completed = false;
      let fileBuffer: Buffer | undefined;

      try {
        let contentHash: string | undefined;
        try {
          for await (const part of request.parts({ limits: { fileSize: Math.min(COVER_MAX_BYTES, lease.payload.maxBytes), files: 1 } })) {
            if (part.type === 'file' && part.fieldname === 'cover') fileBuffer = await part.toBuffer();
            else if (part.type === 'file') part.file.resume();
            else if (part.type === 'field' && part.fieldname === 'contentHash') contentHash = String(part.value).trim().toLowerCase();
          }
        } catch (error) {
          if (multipartLimitError(error)) {
            return reply.status(413).send({ error: 'Cover image exceeds its authorized byte budget.', code: 'UPLOAD_BUDGET_EXCEEDED' });
          }
          throw error;
        }

        if (!fileBuffer || fileBuffer.length === 0) return badRequest(reply, 'No cover image received. Include the file as field "cover".');
        if (contentHash !== undefined && !contentHashSchema.safeParse(contentHash).success) return badRequest(reply, 'Invalid cover release identity.');
        if (fileBuffer.length > lease.payload.maxBytes) {
          return reply.status(413).send({ error: 'Cover image exceeds its authorized byte budget.', code: 'UPLOAD_BUDGET_EXCEEDED' });
        }
        const media = detectImageMedia(fileBuffer);
        if (!media) return badRequest(reply, 'Received bytes are not a supported cover image.', 'UPLOAD_MEDIA_INVALID');

        const uploadedBytes = fileBuffer.length;
        let cover: ResponsiveCover;
        try {
          cover = await deps.createCover(fileBuffer, media.extension);
        } catch (error) {
          if (error instanceof CoverSizeError) return reply.status(413).send({ error: error.message, code: 'UPLOAD_TOO_LARGE' });
          if (error instanceof AnimatedCoverError) {
            return badRequest(reply, 'Animated covers are not supported. Save the frame you want to share as a still image.', 'UPLOAD_MEDIA_INVALID');
          }
          request.log.info('Cover image processing rejected the uploaded bytes');
          return badRequest(reply, 'Choose a valid still JPEG or PNG up to 40 megapixels, or a still WebP or GIF up to 6 megapixels.', 'UPLOAD_MEDIA_INVALID');
        }
        fileBuffer.fill(0);
        fileBuffer = undefined;

        let cid: string;
        try {
          abort.signal.throwIfAborted();
          if (reply.raw.destroyed) return reply;
          cid = publicAssets
            ? await publicAssets(cover.files, 'cover', { ...lease.payload, contentHash, keyVersion: deps.getActiveContentKeyVersion() }, abort.signal)
            : await deps.pinFiles(
                cover.files,
                'dotify-cover',
                {
                  app: 'dotify',
                  type: 'responsive-cover',
                  variants: '64,160,320,640',
                  original: 'metadata-stripped'
                },
                abort.signal
              );
        } catch (error) {
          return handleUploadError(error, request, reply, 'cover');
        }

        completed = await lease.complete(uploadedBytes);
        if (!completed) return reply.status(500).send({ error: 'Upload quota accounting failed.', code: 'UPLOAD_ACCOUNTING_FAILED' });
        return reply.status(200).send({
          ref: `ipfs://${cid}/${cover.primaryPath}`,
          responsive: {
            placeholder: `ipfs://${cid}/${cover.placeholderPath}`,
            widths: [64, 160, 320, 640],
            width: cover.width,
            height: cover.height,
            format: 'webp'
          }
        });
      } finally {
        fileBuffer?.fill(0);
        abort.detach();
        if (!completed) await lease.abort();
      }
    });

    app.post('/metadata', { bodyLimit: META_MAX_BYTES }, async (request: FastifyRequest, reply: FastifyReply) => {
      const lease = await beginAuthorizedUpload(request, reply, 'metadata', deps.authorizations);
      if (!lease) return;
      const abort = requestAbortController(request, reply);
      let completed = false;

      try {
        const contentLength = Number(request.headers['content-length']);
        if (!Number.isSafeInteger(contentLength) || contentLength <= 0 || contentLength > lease.payload.maxBytes) {
          return reply.status(413).send({ error: 'Track manifest exceeds its authorized byte budget.', code: 'UPLOAD_BUDGET_EXCEEDED' });
        }
        const parsed = dotifyManifestSchema.safeParse(request.body);
        if (!parsed.success) {
          return reply.status(400).send({
            error: 'Invalid Dotify track manifest',
            code: 'UPLOAD_MANIFEST_INVALID',
            issues: parsed.error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message }))
          });
        }
        const manifest = parsed.data;
        const actualBytes = Buffer.byteLength(JSON.stringify(manifest));
        if (actualBytes > lease.payload.maxBytes) {
          return reply.status(413).send({ error: 'Track manifest exceeds its authorized byte budget.', code: 'UPLOAD_BUDGET_EXCEEDED' });
        }

        let cid: string;
        try {
          cid = publicAssets
            ? await publicAssets([{ path: 'release.json', bytes: Buffer.from(JSON.stringify(manifest)) }], 'metadata', lease.payload, abort.signal)
            : await deps.pinJson(
                manifest,
                `${manifest.track.contentHash.slice(2, 10)}.json`,
                {
                  app: 'dotify',
                  type: 'track-metadata',
                  contentHash: manifest.track.contentHash
                },
                abort.signal
              );
        } catch (error) {
          return handleUploadError(error, request, reply, 'metadata');
        }

        completed = await lease.complete(actualBytes);
        if (!completed) return reply.status(500).send({ error: 'Upload quota accounting failed.', code: 'UPLOAD_ACCOUNTING_FAILED' });
        return reply.status(200).send({ ref: `ipfs://${cid}${publicAssets ? '/release.json' : ''}` });
      } finally {
        abort.detach();
        if (!completed) await lease.abort();
      }
    });
  };
}

export const uploadRoutes = createUploadRoutes();
