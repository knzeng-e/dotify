import { useLayoutEffect, useMemo, useRef, type ChangeEvent } from 'react';
import { hashFileWithBytes } from '../../shared/utils/hash';
import { isBackendConfigured, protectedAudioUploadToCID, uploadFileToPinata, uploadProtectedAudio } from '../../services/pinata';
import { uploadStatusMessage, type UploadAssetKind } from '../uploads/uploadModel';
import type { useReleaseDraft } from './releaseDraft';

function measureAudioDuration(source: string, signal: AbortSignal): Promise<number | null> {
  return new Promise(resolve => {
    const audio = new Audio();
    let settled = false;
    const timeout = window.setTimeout(() => finish(null), 5_000);
    const cancel = () => finish(null);
    signal.addEventListener('abort', cancel, { once: true });
    function finish(value: number | null) {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.removeAttribute('src');
      audio.load();
      resolve(value);
    }
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => finish(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null);
    audio.onerror = () => finish(null);
    audio.src = source;
  });
}

// No listening or signaling port is available to an import. A discarded
// attempt cannot start the next upload or overwrite a later visit's status.
export function useDraftImports(draft: ReturnType<typeof useReleaseDraft>, setStatus: (message: string) => void, blocked: boolean) {
  const { scope, setAssetAction } = draft;
  const visit = useMemo(() => ({ scope, blocked }), [scope, blocked]);
  const currentVisit = useRef<typeof visit | null>(visit);
  const active = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    currentVisit.current = visit;
    return () => {
      currentVisit.current = null;
      if (!active.current) return;
      active.current.abort();
      active.current = null;
      setAssetAction('idle');
      setStatus('Import interrupted. Check your draft before continuing.');
    };
  }, [visit, setAssetAction, setStatus]);

  async function handleFile(kind: UploadAssetKind, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || active.current || blocked || currentVisit.current !== visit) return;
    const hosted = isBackendConfigured();
    const audio = kind === 'audio';
    if (hosted && !audio && !file.size) {
      setStatus('This file is empty. Choose another cover. Your draft is unchanged.');
      return;
    }
    if (hosted && file.size > (audio ? 50 : 5) * 1024 * 1024) {
      setStatus(audio ? 'Choose an audio file up to 50 MiB.' : 'Choose a cover image up to 5 MiB. Your draft is unchanged.');
      return;
    }

    const attempt = new AbortController();
    active.current = attempt;
    const current = () => active.current === attempt;
    setAssetAction(kind);
    setStatus(uploadStatusMessage(kind, 'preparing'));
    try {
      if (audio) {
        const { bytes, hash } = await hashFileWithBytes(file);
        if (!current()) return;
        const url = URL.createObjectURL(file);
        const duration = await measureAudioDuration(url, attempt.signal).finally(() => URL.revokeObjectURL(url));
        if (!current()) return;

        const upload = hosted ? null : uploadProtectedAudio({ bytes, name: file.name, mime: file.type }, hash).catch(() => '');
        draft.selectAudio(file, hash, duration, upload);
        if (!upload) {
          setStatus('Audio added to your draft');
          return;
        }
        setStatus(uploadStatusMessage(kind, 'uploading'));
        const saved = await upload;
        if (!current()) return;
        draft.setAudioCID(protectedAudioUploadToCID(saved));
        setStatus(uploadStatusMessage(kind, saved ? 'uploaded' : 'failed'));
      } else {
        const upload = hosted ? null : uploadFileToPinata(file, file.name, { app: 'dotify', type: 'cover' }).catch(() => '');
        draft.selectCover(file, upload);
        if (!upload) {
          setStatus('Cover added to your draft');
          return;
        }
        setStatus(uploadStatusMessage(kind, 'uploading'));
        const cid = await upload;
        if (!current()) return;
        draft.setCoverCID(cid);
        setStatus(uploadStatusMessage(kind, cid ? 'uploaded' : 'failed'));
      }
    } catch (error) {
      if (current()) setStatus(error instanceof Error ? error.message : audio ? 'Audio preparation failed' : 'Cover preparation failed');
    } finally {
      if (current()) {
        active.current = null;
        setAssetAction('idle');
      }
    }
  }
  return {
    onHandleAudioFile: (event: ChangeEvent<HTMLInputElement>) => handleFile('audio', event),
    onHandleCoverFile: (event: ChangeEvent<HTMLInputElement>) => handleFile('cover', event)
  };
}
