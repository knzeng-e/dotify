import { afterEach, describe, expect, it, vi } from 'vitest';

const cidV0 = 'QmdnANHPMpTkmPCHEBg4QoM6gitX8FNTabSnLcdNBo1moH';
const cidV1 = 'bafybeihfnbn5rtueym6lnvuinguh6z7bsnt56j4zbklcnjwxvclbf6zibq';
const bulletinRoot = 'bafykbzaceairceirceirceirceirceirceirceirceirceirceirceirceirc';
const unconfirmed = { name: 'UploadUnconfirmed', message: 'Keep Dotify open. Resuming may send the file again.' };

const sessionMocks = vi.hoisted(() => ({
  existingDotifySession: vi.fn(),
  clearStoredSession: vi.fn(),
  ensureDotifySession: vi.fn(),
  ensureDotifySessionForSigner: vi.fn()
}));

vi.mock('./keyService', () => ({
  existingDotifySession: sessionMocks.existingDotifySession,
  clearStoredSession: sessionMocks.clearStoredSession,
  ensureDotifySession: sessionMocks.ensureDotifySession,
  ensureDotifySessionForSigner: sessionMocks.ensureDotifySessionForSigner
}));

async function loadPinataService(env: Record<string, string> = {}) {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.stubEnv('VITE_DOTIFY_API_URL', '');
  vi.stubEnv('VITE_PINATA_GATEWAY', '');
  vi.stubEnv('VITE_IPFS_READ_GATEWAYS', '');
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  return import('./pinata');
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  sessionMocks.existingDotifySession.mockReset();
  sessionMocks.clearStoredSession.mockReset();
  sessionMocks.ensureDotifySession.mockReset();
  sessionMocks.ensureDotifySessionForSigner.mockReset();
  vi.unstubAllEnvs();
});

describe('getGatewayUrlsForAssetRef', () => {
  it('expands ipfs refs into gateway fallback URLs', async () => {
    const { getGatewayUrlsForAssetRef } = await loadPinataService();
    expect(getGatewayUrlsForAssetRef('ipfs://QmCoverCid')).toEqual([
      'https://gateway.pinata.cloud/ipfs/QmCoverCid',
      'https://ipfs.io/ipfs/QmCoverCid',
      'https://dweb.link/ipfs/QmCoverCid',
      'https://devnet-ipfs.api.polkadotcommunity.foundation/ipfs/QmCoverCid'
    ]);
  });

  it('keeps an existing gateway URL first and appends other gateway fallbacks', async () => {
    const { getGatewayUrlsForAssetRef } = await loadPinataService();
    expect(getGatewayUrlsForAssetRef('https://custom.example/ipfs/QmCoverCid')).toEqual([
      'https://custom.example/ipfs/QmCoverCid',
      'https://gateway.pinata.cloud/ipfs/QmCoverCid',
      'https://ipfs.io/ipfs/QmCoverCid',
      'https://dweb.link/ipfs/QmCoverCid',
      'https://devnet-ipfs.api.polkadotcommunity.foundation/ipfs/QmCoverCid'
    ]);
  });

  it('recovers IPFS paths from retired gateway URLs without requesting their dead hosts', async () => {
    const { getGatewayUrlsForAssetRef } = await loadPinataService({
      VITE_PINATA_GATEWAY: 'https://paseo-ipfs.polkadot.io',
      VITE_IPFS_READ_GATEWAYS: 'https://bulletin-kubo.tservices.es:9443,https://ipfs.io'
    });
    expect(getGatewayUrlsForAssetRef('https://bulletin-kubo.tservices.es:9443/ipfs/QmCoverCid/cover/640.webp')).toEqual([
      'https://gateway.pinata.cloud/ipfs/QmCoverCid/cover/640.webp',
      'https://ipfs.io/ipfs/QmCoverCid/cover/640.webp',
      'https://dweb.link/ipfs/QmCoverCid/cover/640.webp',
      'https://devnet-ipfs.api.polkadotcommunity.foundation/ipfs/QmCoverCid/cover/640.webp'
    ]);
  });

  it('leaves non-IPFS image refs untouched', async () => {
    const { getGatewayUrlsForAssetRef } = await loadPinataService();
    expect(getGatewayUrlsForAssetRef('data:image/svg+xml,cover')).toEqual(['data:image/svg+xml,cover']);
  });

  it('tries the Pinata gateway immediately after a configured primary gateway', async () => {
    const { getGatewayUrlsForAssetRef } = await loadPinataService({
      VITE_PINATA_GATEWAY: 'https://ipfs.io',
      VITE_IPFS_READ_GATEWAYS: 'https://dweb.link'
    });

    expect(getGatewayUrlsForAssetRef('ipfs://QmCoverCid')).toEqual([
      'https://ipfs.io/ipfs/QmCoverCid',
      'https://gateway.pinata.cloud/ipfs/QmCoverCid',
      'https://dweb.link/ipfs/QmCoverCid',
      'https://devnet-ipfs.api.polkadotcommunity.foundation/ipfs/QmCoverCid'
    ]);
  });
});

describe('getAudioGatewayUrls', () => {
  it('uses the Pinata gateway for browser audio byte reads by default', async () => {
    const { getAudioGatewayUrls } = await loadPinataService();

    expect(getAudioGatewayUrls('QmAudioCid')).toEqual(['https://gateway.pinata.cloud/ipfs/QmAudioCid']);
  });

  it('keeps custom Pinata gateways and skips public generic fallbacks for audio', async () => {
    const { getAudioGatewayUrls } = await loadPinataService({
      VITE_PINATA_GATEWAY: 'https://artist-space.mypinata.cloud/',
      VITE_IPFS_READ_GATEWAYS: 'https://ipfs.io,https://gateway.pinata.cloud,https://dweb.link'
    });

    expect(getAudioGatewayUrls('QmAudioCid')).toEqual(['https://artist-space.mypinata.cloud/ipfs/QmAudioCid', 'https://gateway.pinata.cloud/ipfs/QmAudioCid']);
  });
});

describe('fetchAssetRef', () => {
  it('falls back to the next gateway when the first IPFS gateway fails', async () => {
    const { fetchAssetRef } = await loadPinataService();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(new Response('ok'));

    const response = await fetchAssetRef('https://custom.example/ipfs/QmAudioCid');

    expect(await response.text()).toBe('ok');
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['https://custom.example/ipfs/QmAudioCid', 'https://gateway.pinata.cloud/ipfs/QmAudioCid']);
  });

  it('stops IPFS fallback reads when the caller aborts', async () => {
    const { fetchIpfsCid } = await loadPinataService();
    const controller = new AbortController();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
        })
    );

    const responsePromise = fetchIpfsCid('QmAudioCid', { signal: controller.signal });
    controller.abort();

    await expect(responsePromise).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('fetchTrackManifest', () => {
  it('accepts the strict v2 editorial manifest used by release details', async () => {
    const { fetchTrackManifest } = await loadPinataService();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          schema: 'dotify.track.v2',
          createdAt: '2026-10-11T10:00:00.000Z',
          assets: { audioCID: 'audio', coverCID: 'cover', encrypted: true },
          track: {
            contentHash: `0x${'11'.repeat(32)}`,
            title: 'Signal',
            artistName: 'Artist',
            description: 'Story',
            durationSeconds: 237.4,
            accessMode: 'free',
            priceDot: '0',
            requiredPersonhood: 'None',
            zone: 'Studio'
          },
          editorial: {
            releaseKind: 'single',
            projectTitle: 'Night lines',
            version: '',
            releaseDate: '2026',
            genres: ['Soul'],
            languages: ['French'],
            credits: [{ name: 'Artist', role: 'performer' }],
            label: '',
            productionLocation: 'Paris',
            explicitContent: false,
            isrc: '',
            copyrightNotice: '',
            masterNotice: ''
          },
          royalties: [],
          settlement: { target: 'evm', royaltyBps: 10000, pricePlanck: '0' }
        }),
        { status: 200 }
      )
    );

    await expect(fetchTrackManifest('ipfs://manifest')).resolves.toMatchObject({
      schema: 'dotify.track.v2',
      editorial: { projectTitle: 'Night lines', credits: [{ name: 'Artist', role: 'performer' }] }
    });
  });

  it('refuses obsolete or malformed editorial metadata', async () => {
    const { fetchTrackManifest } = await loadPinataService();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ schema: 'dotify.track.v1' }), { status: 200 }));
    await expect(fetchTrackManifest('ipfs://legacy')).rejects.toThrow('current Dotify metadata format');
  });
});

describe('formatBackendUploadError', () => {
  it('keeps manifest validation issue details from the backend', async () => {
    const { formatBackendUploadError } = await loadPinataService();
    expect(
      formatBackendUploadError(
        {
          error: 'Invalid Dotify track manifest',
          issues: [{ path: 'assets.audioCID', message: 'String must contain at least 1 character(s)' }]
        },
        'Metadata upload failed (400)'
      )
    ).toBe('Invalid Dotify track manifest: assets.audioCID: String must contain at least 1 character(s)');
  });

  it('falls back when the backend error body is malformed', async () => {
    const { formatBackendUploadError } = await loadPinataService();
    expect(formatBackendUploadError({ error: 400, issues: [{ path: ['assets'], message: null }] }, 'Metadata upload failed (400)')).toBe(
      'Metadata upload failed (400)'
    );
  });
});

describe('protected audio upload metadata', () => {
  it('reports release-bound key versions from backend audio refs', async () => {
    const { protectedAudioUploadToKeyVersion } = await loadPinataService();

    expect(protectedAudioUploadToKeyVersion('dotify:enc:v3:key-v2:ipfs://QmEsos715F9xLtMdKNJ3thCD4skf5ZR4bKjS3RnhP3VNTf')).toBe('dotify-content-key-v2');
    expect(protectedAudioUploadToKeyVersion('dotify:enc:v3:key-v3:ipfs://QmEsos715F9xLtMdKNJ3thCD4skf5ZR4bKjS3RnhP3VNTf')).toBe('dotify-content-key-v3');
    expect(() => protectedAudioUploadToKeyVersion('dotify:enc:v1:ipfs://old')).toThrow();
  });

  it('retains backend runtime metadata on protected audio upload results', async () => {
    const { protectedAudioUploadToCID, protectedAudioUploadToKeyVersion, protectedAudioUploadToRef, protectedAudioUploadToRuntimeAddress } =
      await loadPinataService();
    const upload = {
      ref: 'dotify:enc:v3:key-v2:ipfs://QmEsos715F9xLtMdKNJ3thCD4skf5ZR4bKjS3RnhP3VNTf',
      runtimeAddress: '0x2222222222222222222222222222222222222222' as const,
      keyVersion: 'dotify-content-key-v2'
    };

    expect(protectedAudioUploadToRef(upload)).toBe(upload.ref);
    expect(protectedAudioUploadToCID(upload)).toBe(upload.ref.split('ipfs://')[1]);
    expect(protectedAudioUploadToKeyVersion(upload)).toBe('dotify-content-key-v2');
    expect(protectedAudioUploadToRuntimeAddress(upload)).toBe(upload.runtimeAddress);
    expect(protectedAudioUploadToRuntimeAddress(upload.ref)).toBeNull();
  });
});

describe('backend upload authorization', () => {
  it.each([
    { kind: 'release-slots', data: { code: 'STREAMING_PUBLICATION_CAPACITY', capacity: { kind: 'release-slots', scope: 'artist' } }, status: 409 },
    { kind: 'preflight-unavailable', data: { code: 'STREAMING_CAPACITY_UNAVAILABLE', error: 'private-status-details' }, status: 503 },
    {
      kind: 'preflight-unavailable',
      data: { code: 'STREAMING_PUBLICATION_CAPACITY', error: 'private-status-details', capacity: { kind: 'unknown' } },
      status: 409
    },
    { kind: 'preflight-unavailable', data: { error: 'private-status-details' }, status: 502 },
    { kind: 'preflight-unavailable', data: { code: 'CUSTODY_UNAVAILABLE', error: 'private-status-details' }, status: 503 },
    { kind: 'preflight-unavailable', data: { uploadAuthorization: ' ' }, status: 200 }
  ])('checks only the selected audio fingerprint before any bytes or transfer milestone on $kind', async ({ kind, data, status }) => {
    const { uploadAudioToBackend } = await loadPinataService({ VITE_DOTIFY_API_URL: 'https://api.test/' });
    const file = new File([new Uint8Array([5, 6, 7])], 'private-name.wav');
    const onAudioTransfer = vi.fn();
    const hash = '0x' + 'AB'.repeat(32);
    const signer = { address: '0x1111111111111111111111111111111111111111' as const, signMessage: vi.fn() };
    sessionMocks.ensureDotifySessionForSigner.mockResolvedValue('artist-session');
    const send = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(data, { status }));
    const pending = uploadAudioToBackend(file, hash, { signer, chainId: 420420417, contentHash: '0x' + 'cc'.repeat(32), onAudioTransfer });
    await expect(pending).rejects.toMatchObject({ name: 'PublicationCapacityError', capacity: { kind } });
    await expect(pending).rejects.not.toThrow('private-status-details');
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe('https://api.test/api/uploads/authorize');
    const init = send.mock.calls[0][1]!;
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer artist-session' } });
    expect(JSON.parse(String(init.body))).toEqual({ purpose: 'audio', bytes: 3, contentHash: hash.toLowerCase() });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(onAudioTransfer).not.toHaveBeenCalled();
    expect(signer.signMessage).not.toHaveBeenCalled();
  });

  it('rechecks the same audio once under a refreshed artist session without transferring after a refusal', async () => {
    const { uploadAudioToBackend } = await loadPinataService({ VITE_DOTIFY_API_URL: 'https://api.test/' });
    const signer = { address: '0x1111111111111111111111111111111111111111' as const, signMessage: vi.fn() };
    sessionMocks.ensureDotifySessionForSigner.mockResolvedValueOnce('expired').mockResolvedValueOnce('fresh');
    const send = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ code: 'SESSION_EXPIRED' }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ code: 'STREAMING_PUBLICATION_CAPACITY', capacity: { kind: 'release-slots' } }, { status: 409 }));
    const contentHash = '0x' + 'ab'.repeat(32);
    const onAudioTransfer = vi.fn();
    await expect(uploadAudioToBackend(new File(['x'], 'draft.wav'), contentHash, { chainId: 420420417, signer, onAudioTransfer })).rejects.toMatchObject({
      capacity: { kind: 'release-slots' }
    });
    expect(sessionMocks.clearStoredSession).toHaveBeenCalledWith(signer.address, 'expired');
    expect(send.mock.calls.map(([url, init]) => [url, new Headers(init?.headers).get('authorization'), init?.body])).toEqual(
      ['expired', 'fresh'].map(token => [
        'https://api.test/api/uploads/authorize',
        'Bearer ' + token,
        JSON.stringify({ purpose: 'audio', bytes: 1, contentHash })
      ])
    );
    expect(onAudioTransfer).not.toHaveBeenCalled();
  });

  it('keeps lost permission checks separate from a lost audio upload', async () => {
    const { uploadAudioToBackend } = await loadPinataService({ VITE_DOTIFY_API_URL: 'https://api.test/' });
    sessionMocks.ensureDotifySessionForSigner.mockResolvedValue('artist-session');
    const send = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new DOMException('status response unavailable', 'TimeoutError'));
    const onAudioTransfer = vi.fn();
    await expect(
      uploadAudioToBackend(new File(['x'], 'unused.wav'), '0x' + 'ab'.repeat(32), {
        chainId: 420420417,
        signer: { address: `0x${'11'.repeat(20)}`, signMessage: vi.fn() },
        onAudioTransfer
      })
    ).rejects.toMatchObject({ name: 'PublicationCapacityError', capacity: { kind: 'preflight-unavailable' } });
    expect(onAudioTransfer).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('aborts the storage check when its attempt ends even if the response still arrives', async () => {
    const { uploadAudioToBackend } = await loadPinataService({ VITE_DOTIFY_API_URL: 'https://api.test/' });
    sessionMocks.ensureDotifySessionForSigner.mockResolvedValue('artist-session');
    const attempt = new AbortController();
    const onAudioTransfer = vi.fn();
    const send = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => {
      attempt.abort();
      return Response.json({ uploadAuthorization: 'stale' });
    });
    await expect(
      uploadAudioToBackend(new File(['x'], 'unused.wav'), '0x' + 'ab'.repeat(32), {
        chainId: 420420417,
        signer: { address: `0x${'11'.repeat(20)}`, signMessage: vi.fn() },
        onAudioTransfer,
        preflightSignal: attempt.signal
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(send.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(onAudioTransfer).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('does not send audio if the Studio visit changes during a fresh capacity check', async () => {
    const { uploadAudioToBackend } = await loadPinataService({ VITE_DOTIFY_API_URL: 'https://api.test/' });
    sessionMocks.ensureDotifySessionForSigner.mockResolvedValue('artist-session');
    let active = true;
    const onAudioTransfer = vi.fn();
    const send = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => {
      active = false;
      return Response.json({ uploadAuthorization: 'old-visit-only' });
    });
    await expect(
      uploadAudioToBackend(new File(['x'], 'unused.wav'), '0x' + 'ab'.repeat(32), {
        chainId: 420420417,
        signer: { address: `0x${'11'.repeat(20)}`, signMessage: vi.fn() },
        onAudioTransfer,
        isCurrent: () => active
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(onAudioTransfer).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('obtains a purpose-scoped artist authorization before uploading', async () => {
    const { uploadCoverToBackend } = await loadPinataService({ VITE_DOTIFY_API_URL: 'https://api.test/' });
    const signer = {
      signatureScheme: 'product-sr25519-v1' as const,
      address: '0x1111111111111111111111111111111111111111' as const,
      productPublicKey: `0x${'22'.repeat(32)}` as const,
      signMessage: vi.fn()
    };
    sessionMocks.ensureDotifySessionForSigner.mockResolvedValue('artist-session');
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ uploadAuthorization: 'cover-capability' }), { status: 200 }))
      .mockResolvedValueOnce(Response.json({ ref: `ipfs://${cidV0}/cover/640.webp` }));
    const file = new File([new Uint8Array([1, 2, 3])], 'cover.png', { type: 'image/png' });

    const contentHash = `0x${'34'.repeat(32)}`;
    await expect(uploadCoverToBackend(file, { chainId: 420420417, signer, contentHash })).resolves.toBe(`${cidV0}/cover/640.webp`);
    const form = fetchMock.mock.calls[1][1]?.body as FormData;
    expect(form.get('contentHash')).toBe(contentHash);
    expect((form.get('cover') as File).name).toBe('cover.png');

    expect(sessionMocks.ensureDotifySessionForSigner).toHaveBeenCalledWith(signer, 420420417, expect.any(Function));
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://api.test/api/uploads/authorize',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer artist-session' }),
        body: JSON.stringify({ purpose: 'cover', bytes: 3 })
      })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://api.test/api/uploads/cover',
      expect.objectContaining({ method: 'POST', headers: { Authorization: 'Bearer cover-capability' } })
    );
  });

  it('fails closed when no signed artist identity is supplied', async () => {
    const { uploadCoverToBackend } = await loadPinataService({ VITE_DOTIFY_API_URL: 'https://api.test' });
    const file = new File([new Uint8Array([1])], 'cover.png', { type: 'image/png' });
    await expect(uploadCoverToBackend(file)).rejects.toThrow(/Connect the artist wallet/i);
  });

  it('returns backend runtime metadata for protected audio uploads', async () => {
    const { protectedAudioUploadToRuntimeAddress, uploadProtectedAudio } = await loadPinataService({ VITE_DOTIFY_API_URL: 'https://api.test/' });
    const signer = {
      signatureScheme: 'product-sr25519-v1' as const,
      address: '0x1111111111111111111111111111111111111111' as const,
      productPublicKey: `0x${'22'.repeat(32)}` as const,
      signMessage: vi.fn()
    };
    const runtimeAddress = '0x2222222222222222222222222222222222222222' as const;
    const contentHash = `0x${'ab'.repeat(32)}` as const;
    sessionMocks.ensureDotifySessionForSigner.mockResolvedValue('artist-session');
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ uploadAuthorization: 'audio-capability' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: '11111111-1111-4111-8111-111111111111',
            state: 'ready',
            result: {
              ref: 'dotify:enc:v3:key-v2:ipfs://QmdnANHPMpTkmPCHEBg4QoM6gitX8FNTabSnLcdNBo1moH',
              runtimeAddress,
              contentHash,
              keyVersion: 'dotify-content-key-v2'
            }
          }),
          { status: 202 }
        )
      );

    const onAudioTransfer = vi.fn();
    const upload = await uploadProtectedAudio({ bytes: new Uint8Array([1, 2, 3]), name: 'track.mp3', mime: 'audio/mpeg' }, contentHash, {
      chainId: 420420417,
      onAudioTransfer,
      signer
    });

    expect(onAudioTransfer.mock.calls).toEqual([['send'], ['accepted']]);
    expect(upload).toMatchObject({
      ref: 'dotify:enc:v3:key-v2:ipfs://QmdnANHPMpTkmPCHEBg4QoM6gitX8FNTabSnLcdNBo1moH',
      runtimeAddress,
      contentHash,
      keyVersion: 'dotify-content-key-v2'
    });
    expect(protectedAudioUploadToRuntimeAddress(upload)).toBe(runtimeAddress);
  });

  it('fails closed when the backend omits protected audio runtime metadata', async () => {
    const { uploadProtectedAudio } = await loadPinataService({ VITE_DOTIFY_API_URL: 'https://api.test/' });
    const signer = {
      signatureScheme: 'product-sr25519-v1' as const,
      address: '0x1111111111111111111111111111111111111111' as const,
      productPublicKey: `0x${'22'.repeat(32)}` as const,
      signMessage: vi.fn()
    };
    sessionMocks.ensureDotifySessionForSigner.mockResolvedValue('artist-session');
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ uploadAuthorization: 'audio-capability' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: '11111111-1111-4111-8111-111111111111',
            state: 'ready',
            result: { ref: 'dotify:enc:v3:key-v2:ipfs://QmdnANHPMpTkmPCHEBg4QoM6gitX8FNTabSnLcdNBo1moH' }
          }),
          { status: 202 }
        )
      );

    await expect(
      uploadProtectedAudio({ bytes: new Uint8Array([1, 2, 3]), name: 'track.mp3', mime: 'audio/mpeg' }, `0x${'ab'.repeat(32)}`, {
        chainId: 420420417,
        signer
      })
    ).rejects.toMatchObject(unconfirmed);
  });

  it('opens a fresh session once when a restart invalidates the stored token', async () => {
    const { uploadCoverToBackend } = await loadPinataService({ VITE_DOTIFY_API_URL: 'https://api.test' });
    const signer = {
      address: '0x1111111111111111111111111111111111111111' as const,
      signMessage: vi.fn()
    };
    sessionMocks.ensureDotifySessionForSigner.mockResolvedValueOnce('old-session').mockResolvedValueOnce('fresh-session');
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 'SESSION_RESTARTED' }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ uploadAuthorization: 'fresh-capability' }), { status: 200 }))
      .mockResolvedValueOnce(Response.json({ ref: `ipfs://${cidV1}/cover/640.webp` }));
    const file = new File([new Uint8Array([1, 2])], 'cover.png', { type: 'image/png' });

    await expect(uploadCoverToBackend(file, { chainId: 420420417, signer })).resolves.toBe(`${cidV1}/cover/640.webp`);

    expect(sessionMocks.clearStoredSession).toHaveBeenCalledWith(signer.address, 'old-session');
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://api.test/api/uploads/authorize',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer fresh-session' }) })
    );
  });
});

it.each(['response', 'body', 'connection lost', 'unreadable reply', 'accounting failed'])(
  'handles an interrupted upload (%s) without claiming a saved job or resending the file',
  async stage => {
    const { uploadProtectedAudio } = await loadPinataService({ VITE_DOTIFY_API_URL: 'https://api.test/' });
    sessionMocks.ensureDotifySessionForSigner.mockResolvedValue('artist-session');
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    const transfer = vi.fn();
    const send = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ uploadAuthorization: 'audio-capability' }))
      .mockImplementationOnce(async (_url, init) => {
        expect(init?.signal).toBe(deadline.signal);
        const stall = () =>
          new Promise<never>((_resolve, reject) => {
            init!.signal!.addEventListener('abort', () => reject(deadline.signal.reason), { once: true });
            queueMicrotask(() => deadline.abort(new DOMException('synthetic stalled connection', 'TimeoutError')));
          });
        if (stage === 'connection lost') throw new TypeError('fetch lost private transport details');
        if (stage === 'unreadable reply') return new Response('{"job":', { status: 202 });
        if (stage === 'accounting failed') return Response.json({ code: 'UPLOAD_ACCOUNTING_FAILED' }, { status: 500 });
        if (stage === 'response') return stall();
        const response = new Response(null, { status: 202 });
        vi.spyOn(response, 'json').mockImplementation(stall);
        return response;
      });
    await expect(
      uploadProtectedAudio({ bytes: new Uint8Array([1, 2, 3]), name: 'track.mp3', mime: 'audio/mpeg' }, `0x${'ab'.repeat(32)}`, {
        chainId: 420420417,
        onAudioTransfer: transfer,
        signer: { address: `0x${'11'.repeat(20)}`, signMessage: vi.fn() }
      })
    ).rejects.toMatchObject(unconfirmed);
    expect(transfer).toHaveBeenCalledExactlyOnceWith('send');
    expect(timeout).toHaveBeenCalledWith(5 * 60_000);
    expect(send).toHaveBeenCalledTimes(2);
  }
);

describe.each(['cover', 'metadata'] as const)('%s upload acknowledgement', purpose => {
  const path = purpose === 'cover' ? 'cover/640.webp' : 'release.json';
  const otherPath = purpose === 'cover' ? 'release.json' : 'cover/640.webp';
  async function upload(data: unknown, status = 200) {
    const { preparedReleaseFixture: fixture } = await import('../features/artist-studio/preparedReleaseRecovery.fixture');
    const service = await loadPinataService({ VITE_DOTIFY_API_URL: 'https://api.test' });
    const identity = { chainId: fixture.chainId, signer: { address: fixture.owner as `0x${string}`, signMessage: vi.fn() } };
    sessionMocks.ensureDotifySessionForSigner.mockResolvedValue('artist-session');
    vi.spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Unexpected request'))
      .mockResolvedValueOnce(Response.json({ uploadAuthorization: 'grant' }))
      .mockResolvedValueOnce(Response.json(data, { status }));
    return purpose === 'cover'
      ? service.uploadCoverToBackend(new File(['cover'], 'cover.png'), identity)
      : service.uploadMetadataToBackend(fixture.manifest, identity);
  }

  it.each([
    { data: null },
    { data: {} },
    { data: { ref: 42 } },
    { data: { ref: '' } },
    { data: { ref: 'ipfs://' } },
    { data: { ref: 'ipfs://   ' } },
    { data: { ref: 'ipfs://private-provider-detail' } },
    { data: { ref: `https://provider.test/ipfs/${cidV1}` } },
    { data: { ref: `ipfs://${bulletinRoot}` } },
    { data: { ref: `ipfs://${bulletinRoot}/${otherPath}` } },
    { data: { ref: `ipfs://${cidV0}/${otherPath}` } },
    { data: { ref: `ipfs://${bulletinRoot}/${path}?provider=private` } },
    { data: { ref: `ipfs://${bulletinRoot}/${path}`, error: 'private-provider-detail' } },
    { data: { ref: `ipfs://${bulletinRoot}/${path}` }, status: 202 }
  ])('stops without replay on an unconfirmed response %#', async ({ data, status }) => {
    await expect(upload(data, status)).rejects.toMatchObject(unconfirmed);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([`ipfs://${bulletinRoot}/${path}`, `ipfs://${cidV0}`, cidV1])('preserves the confirmed asset %s', async ref => {
    await expect(upload({ ref })).resolves.toBe(ref.replace(/^ipfs:\/\//, ''));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('treats missing accounting after storage as unconfirmed', async () => {
    await expect(upload({ code: 'UPLOAD_ACCOUNTING_FAILED' }, 500)).rejects.toMatchObject(unconfirmed);
  });

  it('keeps a genuine storage denial separate from an unconfirmed upload', async () => {
    await expect(upload({ code: 'UPLOAD_PRINCIPAL_QUOTA_EXCEEDED' }, 429)).rejects.toMatchObject({
      name: 'PublicationCapacityError',
      capacity: { kind: 'upload-window' }
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

it('routes Bulletin artwork and metadata through the API without Pinata or gateway fallback', async () => {
  const { CID } = await import('multiformats/cid');
  const { create } = await import('multiformats/hashes/digest');
  const root = CID.createV1(0x70, create(0xb220, new Uint8Array(32))).toString();
  const service = await loadPinataService({ VITE_DOTIFY_API_URL: 'https://api.example' });
  expect(service.getGatewayUrlsForAssetRef(`ipfs://${root}/cover/640.webp`)).toEqual([`https://api.example/api/assets/ipfs/${root}/cover/640.webp`]);
  expect(service.getGatewayUrlsForAssetRef(`https://arbitrary.example/ipfs/${root}/release.json`)).toEqual([
    `https://api.example/api/assets/ipfs/${root}/release.json`
  ]);
  expect(service.getGatewayUrlsForAssetRef(`ipfs://${root}/archive/master.bin`)).toEqual([]);
});

it('exposes a typed prepared-release offer on 409 without retrying or accepting a mismatched audio snapshot', async () => {
  const { preparedReleaseFixture: fixture } = await import('../features/artist-studio/preparedReleaseRecovery.fixture');
  const { uploadMetadataToBackend } = await loadPinataService({ VITE_DOTIFY_API_URL: 'https://api.test' });
  sessionMocks.ensureDotifySessionForSigner.mockResolvedValue('artist-session');
  const owner = fixture.owner as `0x${string}`;
  const fetchMock = vi.spyOn(globalThis, 'fetch');
  for (const valid of [true, false]) {
    const candidate = structuredClone(fixture);
    if (!valid) candidate.manifest.assets.audioCID = 'another-audio';
    fetchMock
      .mockResolvedValueOnce(Response.json({ uploadAuthorization: 'metadata-capability' }))
      .mockResolvedValueOnce(
        Response.json({ code: 'UPLOAD_PREPARED_RELEASE_CONFLICT', error: 'Review saved title and cover', preparedRelease: candidate }, { status: 409 })
      );
    await expect(
      uploadMetadataToBackend(fixture.manifest, { chainId: fixture.chainId, signer: { address: owner, signMessage: vi.fn() } })
    ).rejects.toMatchObject({ name: valid ? 'PreparedReleaseRecoveryError' : 'Error', message: 'Review saved title and cover' });
  }
  expect(fetchMock).toHaveBeenCalledTimes(4);
  expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/metadata'))).toHaveLength(2);
});

describe('saved audio preparation and the Studio visit', () => {
  const url = 'https://api.test';
  const id = '11111111-1111-4111-8111-111111111111';
  const other = '22222222-2222-4222-8222-222222222222';
  const signer = { address: '0x1111111111111111111111111111111111111111' as const, signMessage: vi.fn() };
  const chainId = 420420417;
  const contentHash = '0x' + 'ab'.repeat(32);
  const key = `dotify.audio-preparation.v1:${url}:${chainId}:${signer.address}:${contentHash}`;
  const statusUrl = `${url}/api/uploads/audio/jobs/${id}`;
  const removalReview = '033153f8-ae41-485a-8be2-b29c89eb17e9';
  const failed = { id, state: 'failed', attempts: 1, reason: 'PUBLICATION_NOT_ADMITTED', retryableAdmission: true };
  const ready = {
    id,
    state: 'ready',
    result: {
      contentHash,
      ref: 'dotify:enc:v3:key-v2:ipfs://QmdnANHPMpTkmPCHEBg4QoM6gitX8FNTabSnLcdNBo1moH',
      runtimeAddress: signer.address,
      keyVersion: 'dotify-content-key-v2'
    }
  };

  afterEach(() => vi.unstubAllGlobals());

  async function visit(preparationRuntime = signer.address as string) {
    const { uploadAudioToBackend } = await loadPinataService({ VITE_DOTIFY_API_URL: url });
    const data = new Map([[key, id]]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k)
    });
    let current = true;
    const controller = new AbortController();
    const onAudioTransfer = vi.fn();
    const onAudioPreparation = vi.fn();
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected request'));
    sessionMocks.existingDotifySession.mockReturnValue('first');
    const session = sessionMocks.ensureDotifySessionForSigner.mockResolvedValue('first');
    const start = () =>
      uploadAudioToBackend(new File(['track'], 'draft.mp3'), contentHash, {
        signer,
        chainId,
        preparationRuntime,
        isCurrent: () => current,
        preflightSignal: controller.signal,
        onAudioTransfer,
        onAudioPreparation
      });
    return {
      start,
      fetch,
      session,
      data,
      onAudioTransfer,
      onAudioPreparation,
      leave: () => {
        current = false;
      },
      abort: () => controller.abort()
    };
  }

  it.each([
    { job: null },
    { job: {} },
    { job: { error: 'private-provider-detail' } },
    { job: { id: 'a'.repeat(36), state: 'ready', result: ready.result } },
    { job: { id, state: 'failed', attempts: '1' } },
    { job: { id, state: 'unknown' } },
    { job: { id, state: 'queued', result: ready.result } },
    { job: { id, state: 'publishing', progress: { storedBlocks: 4, totalBlocks: 3 } } },
    { job: { id, state: 'ready' } },
    { job: { ...ready, error: 'private-provider-detail' } },
    { job: { ...ready, failure: { stage: 'storage' } } },
    { job: { ...ready, result: { ...ready.result, ref: 'private-provider-detail' } } },
    { job: ready, status: 200 }
  ])('does not acknowledge or replay malformed audio reply %#', async ({ job, status }) => {
    const v = await visit();
    v.data.delete(key);
    v.fetch.mockResolvedValueOnce(Response.json({ uploadAuthorization: 'grant' })).mockResolvedValueOnce(Response.json(job, { status: status ?? 202 }));
    await expect(v.start()).rejects.toMatchObject(unconfirmed);
    expect(v.onAudioTransfer).toHaveBeenCalledExactlyOnceWith('send');
    expect(v.onAudioPreparation).not.toHaveBeenCalled();
    expect(v.fetch).toHaveBeenCalledTimes(2);
  });

  it.each(['leave', 'abort'] as const)('does not send bytes when the transfer callback ends the visit by %s', async end => {
    const v = await visit();
    v.data.delete(key);
    v.fetch.mockResolvedValueOnce(Response.json({ uploadAuthorization: 'grant' })).mockResolvedValueOnce(Response.json(ready, { status: 202 }));
    v.onAudioTransfer.mockImplementationOnce(v[end]);
    await expect(v.start()).rejects.toMatchObject({ name: 'AbortError' });
    expect(v.onAudioPreparation).not.toHaveBeenCalled();
    expect(v.fetch).toHaveBeenCalledTimes(1);
    expect(v.data.has(key)).toBe(false);
  });

  it('respects a visit change during acceptance without updating progress or deleting the saved handle', async () => {
    const v = await visit();
    v.data.delete(key);
    v.fetch.mockResolvedValueOnce(Response.json({ uploadAuthorization: 'grant' })).mockResolvedValueOnce(Response.json(ready, { status: 202 }));
    v.onAudioTransfer.mockImplementation(stage => {
      if (stage === 'accepted') v.leave();
    });
    await expect(v.start()).rejects.toMatchObject({ name: 'AbortError' });
    expect(v.onAudioPreparation).not.toHaveBeenCalled();
    expect(v.fetch).toHaveBeenCalledTimes(2);
    expect(v.data.get(key)).toMatch(new RegExp('^' + id + ':'));
  });

  it('keeps an acknowledged job recoverable after a malformed poll without sending the file again', async () => {
    const v = await visit();
    v.data.delete(key);
    vi.useFakeTimers();
    v.fetch
      .mockResolvedValueOnce(Response.json({ uploadAuthorization: 'grant' }))
      // The service can requeue an interrupted encoding with the previous reason.
      .mockResolvedValueOnce(Response.json({ id, state: 'queued', reason: 'PREPARATION_FAILED' }, { status: 202 }))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json(ready));
    await Promise.all([expect(v.start()).rejects.toThrow('Invalid audio preparation response.'), vi.advanceTimersByTimeAsync(2500)]);
    expect(v.data.get(key)).toMatch(new RegExp('^' + id + ':'));
    expect(v.onAudioTransfer.mock.calls).toEqual([['send'], ['accepted']]);
    expect(v.onAudioPreparation).toHaveBeenCalledExactlyOnceWith('queued', undefined);
    await expect(v.start()).resolves.toEqual(ready.result);
    expect(v.fetch.mock.calls.map(([u, o]) => [u, o?.method])).toEqual([
      [url + '/api/uploads/authorize', 'POST'],
      [url + '/api/uploads/audio', 'POST'],
      [statusUrl, 'GET'],
      [statusUrl, 'GET']
    ]);
    expect(v.onAudioTransfer).toHaveBeenCalledTimes(2);
    expect(v.data.has(key)).toBe(false);
  });

  it.each(['pending', 'failed', 'missing', 'changed visit', 'changed tab', 'wrong runtime'])(
    'checks only the accepted recording after local saving failed (%s)',
    async outcome => {
      const v = await visit();
      v.data.delete(key);
      vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new Error('Storage unavailable');
      });
      vi.useFakeTimers();
      v.fetch
        .mockResolvedValueOnce(Response.json({ uploadAuthorization: 'grant' }))
        .mockResolvedValueOnce(Response.json({ id, state: 'queued' }, { status: 202 }))
        .mockRejectedValueOnce(new TypeError('network'))
        .mockRejectedValueOnce(new TypeError('network'))
        .mockRejectedValueOnce(new TypeError('network'));
      const task = v.start().catch(error => error);
      await vi.advanceTimersByTimeAsync(5600);
      const paused = await task;
      expect(paused).toMatchObject({ name: 'AudioPreparationPending', check: expect.any(Function) });
      expect(v.data.size).toBe(0);
      v.fetch.mockClear();
      if (outcome === 'changed visit') v.leave();
      if (outcome === 'changed tab') v.data.set(key, id + ':' + other);
      if (outcome.startsWith('changed')) {
        await expect(paused.check()).rejects.toMatchObject({ name: 'AbortError' });
        expect(v.fetch).not.toHaveBeenCalled();
        return;
      }
      const result =
        outcome === 'missing'
          ? Response.json({ code: 'STREAMING_JOB_NOT_FOUND' }, { status: 404 })
          : Response.json(
              outcome === 'failed'
                ? failed
                : outcome === 'wrong runtime'
                  ? { ...ready, result: { ...ready.result, runtimeAddress: '0x' + '22'.repeat(20) } }
                  : { id, state: 'encoding' }
            );
      v.fetch.mockResolvedValueOnce(result);
      if (outcome === 'pending') {
        const next = await paused.check().catch((error: unknown) => error);
        expect(next).toMatchObject({ name: 'AudioPreparationPending', check: expect.any(Function) });
        v.fetch.mockResolvedValueOnce(Response.json(ready));
        await expect(next.check()).resolves.toEqual(ready.result);
      } else {
        await expect(paused.check()).rejects.toThrow();
      }
      expect(v.fetch.mock.calls.map(([url, opts]) => [url, opts?.method])).toEqual(Array(outcome === 'pending' ? 2 : 1).fill([statusUrl, 'GET']));
      expect(v.data.size).toBe(0);
    }
  );

  it.each(['error', 'code', 'failure', 'reason', 'marker removed', 'stored 401', 'stored expired', 'volatile 401', 'volatile expired'])(
    'keeps a paused job separate from identity changes and unconfirmed results (%s)',
    async outcome => {
      const v = await visit();
      vi.useFakeTimers();
      if (outcome.startsWith('volatile')) {
        v.data.delete(key);
        vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
          throw new Error('No storage');
        });
        v.fetch.mockResolvedValueOnce(Response.json({ uploadAuthorization: 'grant' }));
      }
      v.fetch
        .mockResolvedValueOnce(Response.json({ id, state: 'queued' }, { status: 202 }))
        .mockRejectedValueOnce(new TypeError('network'))
        .mockRejectedValueOnce(new TypeError('network'))
        .mockRejectedValueOnce(new TypeError('network'));
      const task = v.start().catch(error => error);
      await vi.advanceTimersByTimeAsync(5600);
      const paused = await task;
      expect(paused).toMatchObject({ name: 'AudioPreparationPending', check: expect.any(Function) });
      v.session.mockClear();
      v.fetch.mockClear();
      const expired = outcome.endsWith('expired');
      const denied = outcome.endsWith('401');
      if (expired) sessionMocks.existingDotifySession.mockReturnValueOnce(null);
      if (outcome === 'marker removed') v.data.delete(key);
      if (denied) v.fetch.mockResolvedValueOnce(Response.json({}, { status: 401 }));
      if (!expired && !denied) v.fetch.mockResolvedValueOnce(Response.json({ ...ready, [outcome]: 'unexpected' }));
      const failure = await paused.check().catch((error: unknown) => error);
      expect(v.session).not.toHaveBeenCalled();
      expect(v.fetch.mock.calls.map(([url, opts]) => [url, opts?.method])).toEqual(expired || outcome === 'marker removed' ? [] : [[statusUrl, 'GET']]);
      if (outcome === 'marker removed') expect(failure).toMatchObject({ name: 'AbortError' });
      else if (denied || expired) {
        expect(failure).toMatchObject({ name: 'AudioPreparationPending', needsSignIn: true, check: expect.any(Function) });
        v.fetch.mockResolvedValueOnce(Response.json(ready));
        await expect(failure.check()).resolves.toEqual(ready.result);
        expect(v.session).toHaveBeenCalledExactlyOnceWith(signer, chainId, expect.any(Function));
        expect(v.fetch.mock.calls[v.fetch.mock.calls.length - 1]?.[0]).toBe(statusUrl);
        expect(v.fetch.mock.calls[v.fetch.mock.calls.length - 1]?.[1]?.method).toBe('GET');
      } else {
        expect(failure).toBeInstanceOf(Error);
        expect(v.data.get(key)).toBe(id);
      }
    }
  );

  it.each(['allowed', 'malformed', 'stale'] as const)('checks a stopped preparation without submitting a retry or deletion (%s)', async kind => {
    const v = await visit();
    vi.useFakeTimers();
    v.fetch
      .mockResolvedValueOnce(Response.json({ id, state: 'queued' }))
      .mockRejectedValueOnce(new TypeError('network'))
      .mockRejectedValueOnce(new TypeError('network'))
      .mockRejectedValueOnce(new TypeError('network'));
    const task = v.start().catch(error => error);
    await vi.advanceTimersByTimeAsync(5600);
    const paused = await task;
    expect(paused).toMatchObject({ name: 'AudioPreparationPending', check: expect.any(Function) });
    v.fetch.mockClear();
    v.fetch.mockResolvedValueOnce(
      Response.json({ id, state: 'failed', attempts: 3, reason: 'RETRY_LIMIT', removalReview: kind === 'malformed' ? 'unknown' : removalReview })
    );
    const stopped = await paused.check().catch((error: unknown) => error);
    expect(stopped).toMatchObject({ canRetry: false, discard: kind === 'malformed' ? undefined : expect.any(Function) });
    if (kind === 'stale') {
      v.leave();
      await expect(stopped.discard()).rejects.toMatchObject({ name: 'AbortError' });
    }
    expect(v.fetch.mock.calls.map(([url, opts]) => [url, opts?.method])).toEqual([[statusUrl, 'GET']]);
    expect(v.data.get(key)).toBe(id);
  });

  it('resumes the exact preparation once without an upload on a current visit', async () => {
    const v = await visit();
    v.fetch.mockResolvedValueOnce(Response.json(failed)).mockResolvedValueOnce(Response.json(ready));
    await expect(v.start()).resolves.toEqual(ready.result);
    expect(v.fetch.mock.calls.map(([u, o]) => [u, o?.method])).toEqual([
      [statusUrl, 'GET'],
      [statusUrl + '/retry', 'POST']
    ]);
    expect(v.onAudioTransfer).not.toHaveBeenCalled();
    expect(v.data.has(key)).toBe(false);
  });

  it.each(['leave', 'abort'] as const)('does not requeue after a delayed failure on %s', async end => {
    const v = await visit();
    const response = Response.json(failed);
    vi.spyOn(response, 'json').mockImplementation(async () => {
      v[end]();
      return failed;
    });
    v.fetch.mockResolvedValueOnce(response).mockResolvedValueOnce(Response.json(ready));
    await expect(v.start()).rejects.toMatchObject({ name: 'AbortError' });
    expect(v.fetch).toHaveBeenCalledTimes(1);
    expect(v.session).toHaveBeenCalledTimes(1);
    expect(v.onAudioTransfer).not.toHaveBeenCalled();
    expect(v.onAudioPreparation).not.toHaveBeenCalled();
    expect(v.data.get(key)).toBe(id);
  });

  it('rechecks the visit before using a refreshed session on a retry', async () => {
    const v = await visit();
    v.session
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('first')
      .mockImplementationOnce(async () => {
        v.leave();
        return 'fresh';
      });
    v.fetch
      .mockResolvedValueOnce(Response.json(failed))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json(ready));
    await expect(v.start()).rejects.toThrow(/paused/);
    expect(v.fetch).toHaveBeenCalledTimes(2);
    expect(v.session).toHaveBeenCalledTimes(3);
    expect(v.data.get(key)).toBe(id);
  });

  it.each([401, 404, 200])('ignores a late %i job response without renewing a session or clearing its saved ID', async status => {
    const v = await visit();
    v.fetch
      .mockImplementationOnce(async () => {
        v.leave();
        return Response.json(ready, { status });
      })
      .mockResolvedValueOnce(Response.json(ready));
    await expect(v.start()).rejects.toMatchObject({ name: 'AbortError' });
    expect(sessionMocks.clearStoredSession).not.toHaveBeenCalled();
    expect(v.session).toHaveBeenCalledTimes(1);
    expect(v.fetch).toHaveBeenCalledTimes(1);
    expect(v.data.get(key)).toBe(id);
  });

  it('declines a response for a different preparation before any retry or state change', async () => {
    const v = await visit();
    v.fetch.mockResolvedValueOnce(Response.json({ ...failed, id: other })).mockResolvedValueOnce(Response.json({ ...ready, id: other }));
    await expect(v.start()).rejects.toThrow(/preparation response/i);
    expect(v.fetch).toHaveBeenCalledTimes(1);
    expect(v.data.get(key)).toBe(id);
  });

  it.each([200, 202, 204])('forgets the preparation only after the agreed deletion response (%s)', async status => {
    const v = await visit();
    v.fetch
      .mockResolvedValueOnce(Response.json({ id, state: 'failed', attempts: 3, removalReview }))
      .mockResolvedValueOnce(status === 204 ? new Response(null, { status }) : Response.json({ state: 'queued' }, { status }));
    const failure = (await v.start().catch((e: unknown) => e)) as { discard: () => Promise<void> };
    if (status === 204) await expect(failure.discard()).resolves.toBeUndefined();
    else await expect(failure.discard()).rejects.toThrow();
    expect(v.data.get(key)).toBe(status === 204 ? undefined : id);
    expect(JSON.parse(String(v.fetch.mock.calls[1][1]?.body))).toEqual({ removalReview, runtimeAddress: signer.address, contentHash });
    expect(v.data.get(key) ?? '').not.toContain(removalReview);
    expect(v.fetch).toHaveBeenCalledTimes(2);
  });

  it('withholds removal when this draft has no runtime to compare', async () => {
    const v = await visit('');
    v.fetch.mockResolvedValueOnce(Response.json({ id, state: 'failed', attempts: 3, removalReview }));
    await expect(v.start()).rejects.toMatchObject({ canRetry: false, discard: undefined });
    expect(v.data.get(key)).toBe(id);
  });
  it('does not erase a fresh local revision when an older deletion completes with the same server ID', async () => {
    const v = await visit();
    const next = id + ':' + crypto.randomUUID();
    v.fetch.mockResolvedValueOnce(Response.json({ id, state: 'failed', attempts: 3, removalReview })).mockImplementationOnce(async () => {
      v.data.set(key, next);
      return new Response(null, { status: 204 });
    });
    const error = (await v.start().catch((e: unknown) => e)) as { discard: () => Promise<void> };
    await expect(error.discard()).rejects.toMatchObject({ name: 'AbortError' });
    expect(v.data.get(key)).toBe(next);
  });

  it.each(['before', 'during', 'unchanged'])('never clears a marker after a failed local write (second tab: %s)', async timing => {
    const v = await visit();
    v.data.delete(key);
    const next = id + ':' + other;
    vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('Storage temporarily full', 'QuotaExceededError');
    });
    const remove = vi.spyOn(localStorage, 'removeItem');
    v.fetch
      .mockResolvedValueOnce(Response.json({ uploadAuthorization: 'grant' }))
      .mockResolvedValueOnce(Response.json({ id, state: 'failed', attempts: 3, removalReview }, { status: 202 }))
      .mockImplementationOnce(async () => {
        if (timing === 'during') v.data.set(key, next);
        return new Response(null, { status: 204 });
      });
    const failure = (await v.start().catch((e: unknown) => e)) as { discard: () => Promise<void> };
    expect(v.data.has(key)).toBe(false);
    if (timing === 'before') v.data.set(key, next);
    if (timing === 'unchanged') await expect(failure.discard()).resolves.toBeUndefined();
    else await expect(failure.discard()).rejects.toMatchObject({ name: 'AbortError' });
    expect(v.data.get(key)).toBe(timing === 'unchanged' ? undefined : next);
    expect(remove).not.toHaveBeenCalled();
    expect(v.fetch).toHaveBeenCalledTimes(timing === 'before' ? 2 : 3);
    expect(v.session).toHaveBeenCalledTimes(timing === 'before' ? 1 : 2);
  });

  it.each(['missing', 'throws'])('resumes the same failed preparation with a local fallback revision (randomUUID: %s)', async mode => {
    const v = await visit();
    v.data.delete(key);
    const getRandomValues = vi.fn((bytes: Uint8Array) => bytes.fill(42));
    vi.stubGlobal('crypto', {
      getRandomValues,
      randomUUID:
        mode === 'missing'
          ? undefined
          : () => {
              throw new Error('randomUUID unavailable');
            }
    });
    const exhausted = { id, state: 'failed', attempts: 3, reason: 'RETRY_LIMIT' };
    v.fetch
      .mockResolvedValueOnce(Response.json({ uploadAuthorization: 'grant' }))
      .mockResolvedValueOnce(Response.json(exhausted, { status: 202 }))
      .mockResolvedValueOnce(Response.json(exhausted));
    await expect(v.start()).rejects.toMatchObject({ canRetry: false, discard: undefined });
    const marker = v.data.get(key);
    expect(marker).toMatch(new RegExp('^' + id + ':[a-f0-9-]{36}$'));
    await expect(v.start()).rejects.toMatchObject({ canRetry: false, discard: undefined });
    expect(getRandomValues).toHaveBeenCalledOnce();
    expect(v.data.get(key)).toBe(marker);
    expect(v.fetch.mock.calls.map(([u, o]) => [u, o?.method])).toEqual([
      [url + '/api/uploads/authorize', 'POST'],
      [url + '/api/uploads/audio', 'POST'],
      [statusUrl, 'GET']
    ]);
  });

  it('keeps the handle when a ready result also asks for removal', async () => {
    const v = await visit();
    v.fetch.mockResolvedValueOnce(Response.json({ ...ready, removalReview }));
    await expect(v.start()).rejects.toThrow('Invalid audio preparation');
    expect(v.data.get(key)).toBe(id);
    expect(v.fetch).toHaveBeenCalledTimes(1);
  });

  it('does not ask for a new session to discard after the artist changes drafts', async () => {
    const v = await visit();
    v.fetch
      .mockResolvedValueOnce(Response.json({ id, state: 'failed', attempts: 3, removalReview }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const error = (await v.start().catch((e: unknown) => e)) as { discard: () => Promise<void> };
    expect(error.discard).toBeTypeOf('function');
    v.leave();
    await expect(error.discard()).rejects.toMatchObject({ name: 'AbortError' });
    expect(v.session).toHaveBeenCalledTimes(1);
    expect(v.fetch).toHaveBeenCalledTimes(1);
    expect(v.data.get(key)).toBe(id);
  });

  it.each([undefined, other])('keeps the accepted job handle after leaving, respecting a newer handle %s', async replacement => {
    const v = await visit();
    v.data.delete(key);
    v.fetch.mockResolvedValueOnce(Response.json({ uploadAuthorization: 'grant' })).mockImplementationOnce(async () => {
      v.leave();
      if (replacement) v.data.set(key, replacement);
      return Response.json(ready, { status: 202 });
    });
    await expect(v.start()).rejects.toMatchObject({ name: 'AbortError' });
    if (replacement) expect(v.data.get(key)).toBe(replacement);
    else expect(v.data.get(key)).toMatch(new RegExp('^' + id + ':[a-f0-9-]{36}$'));
    expect(v.onAudioTransfer).toHaveBeenCalledExactlyOnceWith('send');
    expect(v.onAudioPreparation).not.toHaveBeenCalled();
    expect(v.fetch).toHaveBeenCalledTimes(2);
  });

  it.each(['replace', 'remove'])('ignores a late response if another tab can %s this job', async action => {
    const v = await visit();
    v.fetch.mockImplementationOnce(async () => {
      if (action === 'replace') v.data.set(key, other);
      else v.data.delete(key);
      return Response.json(failed);
    });
    await expect(v.start()).rejects.toMatchObject({ name: 'AbortError' });
    expect(v.data.get(key)).toBe(action === 'replace' ? other : undefined);
    expect(v.fetch).toHaveBeenCalledTimes(1);
  });

  it('retains the saved ID after leaving while a retry is already accepted', async () => {
    const v = await visit();
    v.fetch.mockResolvedValueOnce(Response.json(failed)).mockImplementationOnce(async () => {
      v.leave();
      return Response.json(ready);
    });
    await expect(v.start()).rejects.toMatchObject({ name: 'AbortError' });
    expect(v.data.get(key)).toBe(id);
    expect(v.fetch).toHaveBeenCalledTimes(2);
    v.fetch.mockResolvedValueOnce(Response.json(ready));
    await expect(v.start()).rejects.toMatchObject({ name: 'AbortError' });
    expect(v.fetch).toHaveBeenCalledTimes(2);
    expect(v.session).toHaveBeenCalledTimes(2);
  });

  it('refreshes one expired session on the same saved job and preserves its owner', async () => {
    const v = await visit();
    v.session.mockResolvedValueOnce('first').mockResolvedValueOnce('first').mockResolvedValueOnce('second');
    v.fetch
      .mockResolvedValueOnce(Response.json(failed))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json(ready));
    await expect(v.start()).resolves.toEqual(ready.result);
    expect(v.fetch.mock.calls.map(([u, o]) => [u, o?.method, new Headers(o?.headers).get('Authorization')])).toEqual([
      [statusUrl, 'GET', 'Bearer first'],
      [statusUrl + '/retry', 'POST', 'Bearer first'],
      [statusUrl + '/retry', 'POST', 'Bearer second']
    ]);
    expect(sessionMocks.clearStoredSession).toHaveBeenCalledExactlyOnceWith(signer.address, 'first');
    expect(v.onAudioTransfer).not.toHaveBeenCalled();
    expect(v.data.has(key)).toBe(false);
  });

  it('keeps the saved ID after a generic proxy 404 without sending the audio', async () => {
    const v = await visit();
    v.fetch.mockResolvedValueOnce(new Response('temporarily unavailable', { status: 404 }));
    await expect(v.start()).rejects.toMatchObject({ status: 404 });
    expect(v.data.get(key)).toBe(id);
    expect(v.fetch).toHaveBeenCalledTimes(1);
    expect(v.onAudioTransfer).not.toHaveBeenCalled();
  });

  it('starts fresh only for a confirmed expired job on the current visit', async () => {
    const v = await visit();
    v.fetch
      .mockResolvedValueOnce(Response.json({ code: 'STREAMING_JOB_NOT_FOUND' }, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ uploadAuthorization: 'grant' }))
      .mockResolvedValueOnce(Response.json({ ...ready, id: other }, { status: 202 }));
    await expect(v.start()).resolves.toEqual(ready.result);
    expect(v.fetch.mock.calls.map(([u]) => u)).toEqual([statusUrl, url + '/api/uploads/authorize', url + '/api/uploads/audio']);
    expect(v.onAudioTransfer.mock.calls).toEqual([['send'], ['accepted']]);
    expect(v.data.has(key)).toBe(false);
  });

  it.each([true, false])('rejects a ready result for different audio without losing its handle (saved=%s)', async resumed => {
    const v = await visit();
    if (!resumed) {
      v.data.delete(key);
      v.fetch.mockResolvedValueOnce(Response.json({ uploadAuthorization: 'grant' }));
    }
    v.fetch.mockResolvedValueOnce(
      Response.json({ ...ready, result: { ...ready.result, contentHash: '0x' + 'ef'.repeat(32) } }, { status: resumed ? 200 : 202 })
    );
    if (resumed) await expect(v.start()).rejects.toThrow('Prepared audio does not match this release.');
    else await expect(v.start()).rejects.toMatchObject(unconfirmed);
    if (resumed) expect(v.data.get(key)).toBe(id);
    else expect(v.data.get(key)).toMatch(new RegExp('^' + id + ':[a-f0-9-]{36}$'));
    expect(v.fetch).toHaveBeenCalledTimes(resumed ? 1 : 2);
  });

  it.each([
    { ref: 'dotify:enc:v3:key-v2:ipfs://fixture' },
    { ref: 'dotify:enc:v3:key-v2:ipfs://Qm9pe721AGhy1HnzTKFfRSF6ojKtWutEC5MEkeYWAhQh1Y' },
    { ref: 'dotify:enc:v3:key-v2:bulletin-pack-v1://bafybeihfnbn5rtueym6lnvuinguh6z7bsnt56j4zbklcnjwxvclbf6zibq' },
    { keyVersion: 'dotify-content-key-v3' }
  ])('keeps the handle for an inconsistent streaming reference %o', async error => {
    const v = await visit();
    v.fetch.mockResolvedValueOnce(Response.json({ ...ready, result: { ...ready.result, ...error } }));
    await expect(v.start()).rejects.toThrow('Prepared audio does not match this release.');
    expect(v.data.get(key)).toBe(id);
    expect(v.fetch).toHaveBeenCalledTimes(1);
  });

  it('accepts a compact job and its matching rotated key version', async () => {
    const v = await visit();
    const result = {
      ...ready.result,
      ref: 'dotify:enc:v3:key-v3:bulletin-pack-v1://bafykbzaceairceirceirceirceirceirceirceirceirceirceirceirceirc',
      keyVersion: 'dotify-content-key-v3'
    };
    v.fetch.mockResolvedValueOnce(Response.json({ ...ready, result }));
    await expect(v.start()).resolves.toEqual(result);
    expect(v.data.has(key)).toBe(false);
  });
});
