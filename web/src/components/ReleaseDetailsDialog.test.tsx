import { act, useLayoutEffect, type ComponentProps, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { preparedReleaseFixture } from '../features/artist-studio/preparedReleaseRecovery.fixture';
import { setLanguage } from '../i18n/language';
import { fetchTrackManifest, type DotifyTrackManifest } from '../services/pinata';
import type { CatalogTrack, TrackInfo } from '../shared/types';
import type { ListeningSheet } from './ListeningSheet';
import { ReleaseDetailsDialog } from './ReleaseDetailsDialog';

// Keep the dialog and its asynchronous effects mounted. Only the sheet's
// presentation and the separate playback owner sit outside this test.
const frames: Array<() => ReactNode> = [];
vi.mock('./ListeningSheet', () => ({
  ListeningSheet({ children }: ComponentProps<typeof ListeningSheet>) {
    useLayoutEffect(() => {
      frames.push(() => children(vi.fn(), false, vi.fn()));
    });
    return null;
  }
}));
vi.mock('./ListeningNowPlaying', () => ({ ListeningNowPlaying: () => null }));
vi.mock('./CoverImage', () => ({ CoverImage: () => null }));
vi.mock('../services/pinata', () => ({ fetchTrackManifest: vi.fn() }));

const original = preparedReleaseFixture.manifest;
const shared = {
  hash: original.track.contentHash as `0x${string}`,
  title: 'Shared title',
  artist: 'Lou',
  description: 'From the host',
  metadataRef: 'ipfs://unconfirmed',
  duration: 100,
  updatedAt: 0,
  bulletinRef: ''
} satisfies TrackInfo;
const a: CatalogTrack = {
  ...shared,
  id: `0xA:${shared.hash}`,
  title: 'First',
  description: '',
  metadataRef: 'ipfs://first',
  source: 'artist',
  zone: 'Registry',
  audioRef: 'dotify:local:public',
  imageRef: '',
  durationLabel: '',
  priceDot: '0',
  accessMode: 'free',
  personhoodLevel: 'DIM1',
  encrypted: false,
  royaltyBps: 0,
  royaltySplits: []
};
const b = { ...a, id: `0xB:${shared.hash}`, title: 'Second', metadataRef: 'ipfs://second' };

function manifest(name: string, audioCID?: string): DotifyTrackManifest {
  return {
    ...original,
    track: { ...original.track, description: name + ' story' },
    assets: audioCID ? { ...original.assets, audioCID } : { audioCID: 'public', coverCID: '' },
    editorial: { ...original.editorial, projectTitle: name + ' album', credits: [{ name, role: 'producer' }] }
  };
}

let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = new EventTarget();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: ownerDocument, HTMLIFrameElement: class {} }));
  root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument }) as unknown as HTMLElement);
});
afterEach(() => {
  act(() => root.unmount());
  setLanguage('en');
  vi.unstubAllGlobals();
  vi.mocked(fetchTrackManifest).mockReset();
});

function sheet() {
  return renderToStaticMarkup(frames[frames.length - 1]());
}

async function render(track: TrackInfo | CatalogTrack) {
  frames.length = 0;
  await act(async () => {
    root.render(<ReleaseDetailsDialog track={track} roomContext termsKnown={false} nativePaymentSymbol='PAS' onClose={vi.fn()} onOpenArtist={vi.fn()} />);
  });
  return sheet();
}

it('keeps an open room sheet on the current credits through unresolved, late and failed metadata', async () => {
  let settleFirst!: (manifest: DotifyTrackManifest) => void;
  vi.mocked(fetchTrackManifest)
    .mockReturnValueOnce(
      new Promise(resolve => {
        settleFirst = resolve;
      })
    )
    .mockResolvedValueOnce(manifest('Nora'))
    .mockRejectedValueOnce(new Error('Unavailable'));
  const snapshot = await render(shared);
  expect(snapshot).toContain('From the host');
  expect(snapshot).toContain('The host shared these details.');
  expect(snapshot).not.toMatch(/Explore this artist|ipfs:|Provided by the artist/);
  expect(fetchTrackManifest).not.toHaveBeenCalled();

  expect(await render(a)).toContain('Loading the artist’s track details');
  await render(shared);
  expect(vi.mocked(fetchTrackManifest).mock.calls[0][1]?.signal?.aborted).toBe(true);
  const resolved = await render(b);
  expect(resolved).toContain('Nora album');
  expect(resolved).toContain('Provided by the artist');
  expect(resolved).toContain('Explore this artist');
  expect(resolved).toContain('Listening terms not confirmed');
  await act(async () => settleFirst(manifest('Maya')));
  expect(sheet()).not.toContain('Maya');
  act(() => setLanguage('fr'));
  expect(sheet()).toContain('Fournis par l’artiste');
  const unresolved = await render(shared);
  expect(unresolved).toContain('Les crédits de l’artiste restent à confirmer.');
  expect(unresolved).not.toMatch(/Découvrir l’artiste|Nora|Maya/);
  expect(await render(a)).toContain('Impossible de charger les informations complémentaires.');
});

const audioRoot = original.assets.audioCID;
const compactRef = `dotify:enc:v3:key-v2:bulletin-pack-v1://${audioRoot}`;
it.each([
  { layout: 'standard', audioRef: `dotify:enc:v3:key-v2:ipfs://${audioRoot}`, audioCID: audioRoot },
  { layout: 'compact', audioRef: compactRef, audioCID: compactRef }
])('never shows the previous $layout release’s details when the hash and metadata reference are reused', async ({ audioRef, audioCID }) => {
  const first = { ...a, encrypted: true, audioRef };
  const otherRoot = 'bafykbzacec2bpys6cfd23kbnvg4p7fidf6laimhd5afshs32sgilt74gkybhw';
  const second = { ...b, encrypted: true, audioRef: audioRef.replace(audioRoot, otherRoot), metadataRef: first.metadataRef };
  vi.mocked(fetchTrackManifest).mockResolvedValue(manifest('Maya', audioCID));
  expect(await render(first)).toContain('Maya story');
  expect(sheet()).toContain('Provided by the artist');
  const mismatch = await render(second);
  // Inspect the first commit too. A passive effect would clear the wrong credit too late.
  for (const frame of frames) expect(renderToStaticMarkup(frame())).not.toMatch(/Maya|Provided by the artist|0:08/);
  expect(mismatch).toContain('Additional track details could not load.');
  expect(mismatch).toContain('1:40');
  expect(await render(first)).toContain('Maya album');
});

it.each([undefined, `0x${'a'.repeat(64)}`])('requires a matching recording hash even for public releases (received %s)', async contentHash => {
  const details = manifest('Maya');
  Object.assign(details.track, { contentHash });
  vi.mocked(fetchTrackManifest).mockResolvedValue(details);
  const result = await render(a);
  expect(result).not.toMatch(/Maya|Provided by the artist/);
  expect(result).toContain('Additional track details could not load.');
});

it('rejects a bare root for a compact release and declines an invalid protected reference without crashing', async () => {
  vi.mocked(fetchTrackManifest).mockResolvedValue(manifest('Maya', audioRoot));
  for (const audioRef of [compactRef, 'dotify:enc:v3:key-v2:ipfs://invalid']) {
    const result = await render({ ...a, encrypted: true, audioRef });
    expect(result).not.toContain('Maya');
    expect(result).toContain('Additional track details could not load.');
  }
});

it('allows older standard manifests without a key version but rejects conflicting protection details', async () => {
  const cid = 'Qm' + 'a'.repeat(44);
  const release = { ...a, encrypted: true, audioRef: `dotify:enc:v3:key-v6:ipfs://${cid}` };
  const legacy = manifest('Nora', cid);
  delete legacy.assets.keyVersion;
  vi.mocked(fetchTrackManifest).mockResolvedValueOnce(legacy).mockResolvedValueOnce(manifest('Maya', cid));

  expect(await render(release)).toContain('Nora album');
  expect(await render(a)).not.toContain('Nora');
  const conflict = await render({ ...release, metadataRef: b.metadataRef });
  expect(conflict).not.toContain('Maya');
  expect(conflict).toContain('Additional track details could not load.');
});
