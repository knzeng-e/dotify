import { act, useLayoutEffect, type ChangeEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useArtistCredit } from './artistCredit';
import { draftCoverSource, releaseScopeFor, useReleaseDraft } from './releaseDraft';
import { preparedReleaseFixture } from './preparedReleaseRecovery.fixture';
import { useDraftImports } from './useDraftImports';
import { usePublicationSession } from './usePublicationSession';
import { preparePublicationAssets } from '../uploads/preparePublicationAssets';
import { resolvePreparedUpload } from '../uploads/preparedUpload';
import { DEFAULT_TRACK_TITLE } from '../uploads/uploadModel';

const hash = `0x${'dd'.repeat(32)}` as const;
const artistA = `0x${'11'.repeat(20)}` as const;
const artistB = `0x${'22'.repeat(20)}` as const;
it('keeps the open editor on late confirmation and isolates a different account, wallet network or RPC network', () => {
  const connectedWallet = { method: 'extension', label: 'Ada', evmAddress: artistA, chainId: 42 } as const;
  const input = { connectedWallet, activeEvmAddress: artistA, ethRpcUrl: 'https://chain.example', currentChainId: null };
  const first = releaseScopeFor(input);
  expect(releaseScopeFor({ ...input, currentChainId: 42 })).toBe(first);
  expect(releaseScopeFor({ ...input, currentChainId: 43 })).not.toBe(first);
  expect(releaseScopeFor({ ...input, connectedWallet: { ...connectedWallet, chainId: 43 }, currentChainId: 42 })).not.toBe(first);
  expect(releaseScopeFor({ ...input, connectedWallet: { ...connectedWallet, evmAddress: artistB } })).not.toBe(first);
  expect(releaseScopeFor({ ...input, ethRpcUrl: 'https://other.example' })).not.toBe(first);
  expect(releaseScopeFor({ ...input, connectedWallet: null })).not.toBe(first);
});

const audio = new File(['file A'], 'Draft A.wav');
const cover = new File(['cover A'], 'A.png');
const ports = vi.hoisted(() => ({ hosted: vi.fn(), hash: vi.fn(), audio: vi.fn(), cover: vi.fn() }));
vi.mock('../../shared/utils/hash', () => ({ hashFileWithBytes: ports.hash }));
vi.mock('../../services/pinata', () => ({
  isBackendConfigured: ports.hosted,
  protectedAudioUploadToCID: (upload: string) => upload,
  uploadProtectedAudio: ports.audio,
  uploadFileToPinata: ports.cover
}));

function pick(file: File) {
  return { target: { files: [file], value: file.name } } as unknown as ChangeEvent<HTMLInputElement>;
}

function useEditor(scope: string, inRoom: boolean) {
  const draft = useReleaseDraft(scope);
  const credit = useArtistCredit(scope.startsWith('B') ? artistB : artistA, scope);
  const { setRightsStatus, rightsStatus } = usePublicationSession(scope);
  const handlers = useDraftImports(draft, setRightsStatus, inRoom);
  return { ...draft, ...credit, ...handlers, rightsStatus };
}

let editor: ReturnType<typeof useEditor>;
let root: ReturnType<typeof createRoot>;
function Probe({ scope, inRoom }: { scope: string; inRoom: boolean }) {
  const value = useEditor(scope, inRoom);
  useLayoutEffect(() => {
    editor = value;
  });
  return null;
}
async function visit(scope: string, inRoom = false) {
  await act(async () => root.render(<Probe scope={scope} inRoom={inRoom} />));
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = new EventTarget();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: ownerDocument, HTMLIFrameElement: class {}, setTimeout, clearTimeout }));
  vi.stubGlobal(
    'Audio',
    class {
      duration = 4;
      onloadedmetadata?: () => void;
      set src(_source: string) {
        this.onloadedmetadata?.();
      }
      removeAttribute() {}
      load() {}
    }
  );
  root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument }) as unknown as HTMLElement);
  ports.hosted.mockReturnValue(false);
  ports.hash.mockResolvedValue({ hash, bytes: new Uint8Array([1, 2, 3]) });
  ports.audio.mockResolvedValue('audio A');
  ports.cover.mockResolvedValue('cover A');
});
afterEach(() => {
  act(() => root.unmount());
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it('keeps private files, terms, credit, split and preparation handles apart for every account and network', async () => {
  await visit('A:1');
  await act(async () => editor.onHandleAudioFile(pick(audio)));
  await act(async () => editor.onHandleCoverFile(pick(cover)));
  const split = { id: 'a', recipient: artistB, bps: 3000, label: 'Private collaborator' };
  act(() => {
    editor.setArtistTab('new');
    editor.setReleaseStep('review');
    editor.setReleaseCredit('Credit A');
    editor.setDescription('Private draft');
    editor.setReleaseMetadata({ ...editor.releaseMetadata, credits: [{ name: 'Unannounced', role: 'writer' }] });
    editor.setAccessMode('classic');
    editor.setPriceDot('4.25');
    editor.setAdditionalRoyaltySplits([split]);
  });
  const first = editor;
  for (const scope of ['A:2', 'B:1']) {
    await visit(scope);
    expect(editor).toMatchObject({
      audio: null,
      coverFile: null,
      durationSeconds: null,
      coverCID: '',
      audioCID: '',
      releaseCredit: '',
      title: DEFAULT_TRACK_TITLE,
      description: '',
      releaseMetadata: { credits: [] },
      accessMode: null,
      priceDot: '0.5',
      additionalRoyaltySplits: [],
      artistTab: 'overview',
      releaseStep: 'assets'
    });
    expect(editor.audioUploadRef).not.toBe(first.audioUploadRef);
    expect(editor.coverUploadRef).not.toBe(first.coverUploadRef);
    expect(editor.audioUploadRef.current).toBeNull();
    expect(editor.coverUploadRef.current).toBeNull();
  }
  act(() => editor.setTitle('B’s draft'));
  act(() => first.setTitle('A’s draft'));
  expect(editor.title).toBe('B’s draft');
  await visit('A:1');
  expect(editor).toMatchObject({
    title: 'A’s draft',
    description: 'Private draft',
    releaseCredit: 'Credit A',
    accessMode: 'classic',
    priceDot: '4.25',
    artistTab: 'new',
    releaseStep: 'review',
    additionalRoyaltySplits: [split],
    audioCID: 'audio A',
    coverCID: 'cover A',
    releaseMetadata: { credits: [{ name: 'Unannounced', role: 'writer' }] }
  });
  expect(editor.audio?.file).toBe(audio);
  expect(editor.audio?.scope).toBe('A:1');
  expect(editor.coverFile).toBe(cover);
  expect(editor.audioUploadRef).toBe(first.audioUploadRef);
  expect(editor.coverUploadRef).toBe(first.coverUploadRef);
  act(() => editor.finishDraft(hash, false));
  expect(editor).toMatchObject({ title: DEFAULT_TRACK_TITLE, artistTab: 'new', audio: null, coverFile: null, releaseStep: 'assets' });
  await visit('B:1');
  expect(editor.title).toBe('B’s draft');
});

it.each(['room', 'account', 'network'])('cancels hashing across a %s change even after immediately coming back', async change => {
  await visit('A:1');
  let resolve!: (value: unknown) => void;
  ports.hash.mockReturnValueOnce(
    new Promise(done => {
      resolve = done;
    })
  );
  let importing!: Promise<void>;
  act(() => {
    importing = editor.onHandleAudioFile(pick(audio));
  });
  expect(editor.assetAction).toBe('audio');
  await visit(change === 'room' ? 'A:1' : change === 'network' ? 'A:2' : 'B:1', change === 'room');
  expect(editor.assetAction).toBe('idle');
  await visit('A:1');
  await act(async () => {
    resolve({ hash, bytes: new Uint8Array([1]) });
    await importing;
  });
  expect(ports.audio).not.toHaveBeenCalled();
  expect(editor.audio).toBeNull();
  expect(editor.title).toBe(DEFAULT_TRACK_TITLE);
  expect(editor.rightsStatus).toMatch(/interrupted/);
});

it('stops reading private metadata and revokes its URL as soon as a room takes over', async () => {
  const stopped = vi.fn();
  vi.stubGlobal(
    'Audio',
    class {
      removeAttribute() {}
      load() {
        stopped();
      }
    }
  );
  const revoked = vi.spyOn(URL, 'revokeObjectURL');
  try {
    await visit('A:1');
    let importing!: Promise<void>;
    await act(async () => {
      importing = editor.onHandleAudioFile(pick(audio));
    });
    expect(editor.assetAction).toBe('audio');
    await visit('A:1', true);
    expect(stopped).toHaveBeenCalledOnce();
    await importing;
    expect(revoked).toHaveBeenCalledOnce();
    expect(ports.audio).not.toHaveBeenCalled();
    expect(editor.audio).toBeNull();
  } finally {
    revoked.mockRestore();
  }
});

it('rejects a file picker that returns after another account took over the editor', async () => {
  await visit('A:1');
  const oldPicker = editor.onHandleCoverFile;
  await visit('B:1');
  await act(async () => oldPicker(pick(cover)));
  expect(ports.cover).not.toHaveBeenCalled();
  expect(editor.coverFile).toBeNull();
  await visit('A:1');
  expect(editor.coverFile).toBeNull();
});

it('previews a restored Bulletin cover by its public URI and leaves existing previews intact', () => {
  const { coverCID } = preparedReleaseFixture.manifest.assets;
  expect(draftCoverSource(null, coverCID)).toBe(`ipfs://${coverCID}`);
  expect(draftCoverSource('blob:new', coverCID)).toBe('blob:new');
  for (const source of ['', 'data:image/png;base64,abc', 'blob:local', `ipfs://${coverCID}`, `https://assets.example/ipfs/${coverCID}`]) {
    expect(draftCoverSource(null, source)).toBe(source);
  }
});

it('keeps the previous hosted cover when the replacement is empty or over 5 MiB', async () => {
  ports.hosted.mockReturnValue(true);
  await visit('A:1');
  const maximum = new File([new Uint8Array(5 * 1024 * 1024)], 'maximum.png');
  await act(async () => editor.onHandleCoverFile(pick(maximum)));
  expect(editor.coverFile).toBe(maximum);
  const selectedRef = editor.coverUploadRef;
  for (const invalid of [new File([], 'empty.png'), new File([maximum, 'x'], 'large.png')]) {
    await act(async () => editor.onHandleCoverFile(pick(invalid)));
    expect(editor.rightsStatus).toContain('Your draft is unchanged.');
    expect(editor.coverFile).toBe(maximum);
    expect(editor.coverUploadRef).toBe(selectedRef);
  }
  expect(ports.cover).not.toHaveBeenCalled();
});

it('reuses the prepared audio and keeps song details when replacing a rejected hosted cover', async () => {
  ports.hosted.mockReturnValue(true);
  await visit('A:1');
  await act(async () => editor.onHandleAudioFile(pick(audio)));
  const animated = new File(['animated'], 'animation.gif');
  await act(async () => editor.onHandleCoverFile(pick(animated)));
  act(() => {
    editor.setReleaseStep('review');
    editor.setTitle('Rivière');
    editor.setReleaseCredit('Ada');
    editor.setDescription('Notes');
    editor.setAccessMode('classic');
    editor.setPriceDot('4.25');
  });
  expect(ports.audio).not.toHaveBeenCalled();
  expect(ports.cover).not.toHaveBeenCalled();
  const prepare = () =>
    preparePublicationAssets({
      serial: true,
      audio: () => resolvePreparedUpload(editor.audioUploadRef, () => ports.audio(editor.audio?.file)),
      cover: () => resolvePreparedUpload(editor.coverUploadRef, () => ports.cover(editor.coverFile))
    });
  ports.cover.mockRejectedValueOnce(new Error('Animated covers are not supported. Save the frame you want to share as a still image.'));
  await expect(prepare()).rejects.toThrow('Animated covers');
  const prepared = editor.audioUploadRef.current;
  expect(editor.coverUploadRef.current).toBeNull();
  act(() => editor.setReleaseStep('assets'));
  await act(async () => editor.onHandleCoverFile(pick(cover)));
  expect(editor.rightsStatus).toBe('Cover added to your draft');
  expect(editor).toMatchObject({ title: 'Rivière', releaseCredit: 'Ada', description: 'Notes', accessMode: 'classic', priceDot: '4.25' });
  expect(editor.audio?.file).toBe(audio);
  expect(editor.audioUploadRef.current).toBe(prepared);
  await expect(prepare()).resolves.toEqual(['audio A', 'cover A']);
  expect(ports.audio).toHaveBeenCalledOnce();
  expect(ports.cover.mock.calls).toEqual([[animated], [cover]]);
});

it('does not let a late upload overwrite a replacement cover, status or prepared reference', async () => {
  await visit('A:1');
  let resolve!: (cid: string) => void;
  ports.cover.mockReturnValueOnce(
    new Promise<string>(done => {
      resolve = done;
    })
  );
  let importing!: Promise<void>;
  act(() => {
    importing = editor.onHandleCoverFile(pick(cover));
  });
  await visit('B:1');
  expect(editor.coverFile).toBeNull();
  await visit('A:1');
  const replacement = new File(['replacement'], 'new.png');
  ports.cover.mockResolvedValueOnce('new');
  await act(async () => editor.onHandleCoverFile(pick(replacement)));
  await act(async () => {
    resolve('late');
    await importing;
  });
  expect(editor.coverFile).toBe(replacement);
  expect(editor.coverCID).toBe('new');
  await expect(editor.coverUploadRef.current).resolves.toBe('new');
  await visit('B:1');
  expect(editor.coverCID).toBe('');
  expect(editor.rightsStatus).toBe('No audio file selected');
});
