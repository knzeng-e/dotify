import { useLayoutEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import type { Address, Hex } from 'viem';
import type { ConnectedWallet } from '../../hooks/useWallet';
import { bulletinAssetLocation } from '../../services/bulletinPublicAssets';
import type { ProtectedAudioUpload } from '../../services/pinata';
import type { AccessMode, ArtistTab, AssetAction, PersonhoodLevel, ReleaseEditorialMetadata, ReleaseRoyaltySplitDraft, ReleaseStep } from '../../shared/types';
import { createEmptyReleaseMetadata } from '../catalog/releaseMetadata';
import type { PreparedUploadRef } from '../uploads/preparedUpload';
import { DEFAULT_TRACK_TITLE, nextTitleFromUpload } from '../uploads/uploadModel';

type ArtistScope = {
  activeEvmAddress: Address;
  connectedWallet: ConnectedWallet | null;
  currentChainId: number | null;
  directoryAddress?: Address;
  ethRpcUrl: string;
};

// Use the same account and network boundary for drafts, approvals and receipts.
// A connected address alone cannot distinguish two publishing networks.
export function releaseScopeFor({ activeEvmAddress, connectedWallet, currentChainId, directoryAddress, ethRpcUrl }: ArtistScope) {
  return JSON.stringify([
    activeEvmAddress.toLowerCase(),
    connectedWallet?.evmAddress.toLowerCase(),
    connectedWallet?.method,
    connectedWallet?.chainId,
    // A late confirmation of the wallet's own chain leaves the editor in
    // place. Keep both IDs for a mismatch. This key never authorizes writes.
    currentChainId ?? connectedWallet?.chainId,
    directoryAddress,
    ethRpcUrl
  ]);
}

// Only the Studio file picker creates this pair. Publication reads the exact
// File that was hashed, never a URL or hash from the listening transport.
export type DraftAudio = Readonly<{ scope: string; file: File; hash: Hex }>;

type Draft = {
  title: string;
  description: string;
  releaseMetadata: ReleaseEditorialMetadata;
  durationSeconds: number | null;
  priceDot: string;
  royaltyBps: number;
  additionalRoyaltySplits: ReleaseRoyaltySplitDraft[];
  accessMode: AccessMode | null;
  personhoodLevel: PersonhoodLevel;
  audio: DraftAudio | null;
  audioCID: string;
  audioUploadRef: PreparedUploadRef<ProtectedAudioUpload>;
  coverFile: File | null;
  coverCID: string;
  coverUploadRef: PreparedUploadRef;
  assetAction: AssetAction;
  artistTab: ArtistTab;
  releaseStep: ReleaseStep;
};

function emptyDraft(): Draft {
  return {
    title: DEFAULT_TRACK_TITLE,
    description: '',
    releaseMetadata: createEmptyReleaseMetadata(),
    durationSeconds: null,
    priceDot: '0.5',
    royaltyBps: 7000,
    additionalRoyaltySplits: [],
    accessMode: null,
    personhoodLevel: 'DIM1',
    audio: null,
    audioCID: '',
    audioUploadRef: { current: null },
    coverFile: null,
    coverCID: '',
    coverUploadRef: { current: null },
    assetAction: 'idle',
    artistTab: 'overview',
    releaseStep: 'assets'
  };
}

// Paused drafts stay in this mounted provider only. Every setter (including
// ones already captured by async work) can only change its original entry.
export function useReleaseDraft(scope: string) {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(() => new Map());
  const editor = useMemo(() => {
    const initial = emptyDraft();
    function update(change: (current: Draft) => Draft) {
      setDrafts(previous => {
        const current = previous.get(scope) ?? initial;
        const next = change(current);
        return current === next ? previous : new Map(previous).set(scope, next);
      });
    }
    function field<K extends keyof Draft>(key: K): Dispatch<SetStateAction<Draft[K]>> {
      return action =>
        update(current => {
          const value = typeof action === 'function' ? action(current[key]) : action;
          return Object.is(value, current[key]) ? current : { ...current, [key]: value };
        });
    }
    return {
      initial,
      setters: {
        setTitle: field('title'),
        setDescription: field('description'),
        setReleaseMetadata: field('releaseMetadata'),
        setDurationSeconds: field('durationSeconds'),
        setPriceDot: field('priceDot'),
        setRoyaltyBps: field('royaltyBps'),
        setAdditionalRoyaltySplits: field('additionalRoyaltySplits'),
        setAccessMode: field('accessMode'),
        setPersonhoodLevel: field('personhoodLevel'),
        setAssetAction: field('assetAction'),
        setArtistTab: field('artistTab'),
        setReleaseStep: field('releaseStep'),
        setAudioCID: field('audioCID'),
        setCoverCID: field('coverCID'),
        selectAudio(file: File, hash: DraftAudio['hash'], durationSeconds: number | null, upload: Promise<ProtectedAudioUpload> | null) {
          update(current => ({
            ...current,
            title: nextTitleFromUpload(current.title, file.name),
            audio: { scope, file, hash },
            durationSeconds,
            audioCID: '',
            audioUploadRef: { current: upload },
            // A hosted cover or a recovered reference can belong to a
            // specific audio graph. A local cover File is safe to re-prepare.
            ...(!upload && current.audio?.hash !== hash ? { coverCID: '', coverUploadRef: { current: null } } : {})
          }));
        },
        selectCover(file: File | null, upload: Promise<string> | null, coverCID = '') {
          update(current => ({ ...current, coverFile: file, coverUploadRef: { current: upload }, coverCID }));
        },
        finishDraft(hash: DraftAudio['hash'], canNavigate: boolean) {
          update(current =>
            current.audio?.hash === hash ? { ...emptyDraft(), artistTab: canNavigate && current.artistTab === 'new' ? 'releases' : current.artistTab } : current
          );
        }
      }
    };
  }, [scope]);
  return { scope, ...(drafts.get(scope) ?? editor.initial), ...editor.setters };
}

// Restored Bulletin drafts store the CID and path without a scheme. CoverImage
// needs the public asset URI to use the same gateway as the published track.
export function draftCoverSource(localUrl: string | null, saved: string) {
  if (localUrl) return localUrl;
  return bulletinAssetLocation(saved)?.path === 'cover/640.webp' ? `ipfs://${saved}` : saved;
}

// Keep blob URLs live only while the owner can see the editor. Even a render
// before layout effects run cannot return the previous artist's URL.
export function useDraftAssetUrl(file: File | null) {
  const [asset, setAsset] = useState<{ file: File; url: string } | null>(null);
  useLayoutEffect(() => {
    if (!file) {
      setAsset(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setAsset({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return asset && asset.file === file ? asset.url : null;
}
