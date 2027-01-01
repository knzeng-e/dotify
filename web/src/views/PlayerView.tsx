import { useCatalogCopy } from '../i18n/catalog';
import { usePlayerCopy, localizedPlayback } from '../i18n/player';
import { TrackOffer } from '../features/artist-month/ArtistMonth';
import { TrackCoverage } from '../features/artist-month/SubscriptionCoverage';
import { pilotEnabled, pilotAccessLabel } from '../features/artist-month/pilot';
import { lagonEnabled } from '../app/lagon';
import { useTrackSwipe } from '../features/player/useTrackSwipe';
import { useListeningCoverTransition } from '../features/player/useListeningCoverTransition';
import { animatePlayerNavigation } from '../features/player/playerMotion';
import { PlayerTransport } from '../components/PlayerTransport';
import { RoomOrbit } from '../components/RoomOrbit';
import { RoomViewSwitcher } from '../components/RoomViewSwitcher';
import { RoomQueueDialog } from '../components/RoomQueueDialog';
import { PlayerQueueDialog } from '../components/PlayerQueueDialog';
import { RoomShareDialog } from '../components/RoomShareDialog';
import { RoomProfileDialog, useHostedRoomProfile } from '../components/RoomProfileDialog';
import { NearbyControls } from '../components/NearbyControls';
import { ReleaseDetailsDialog } from '../components/ReleaseDetailsDialog';
import { RoomHeaderActions } from '../components/RoomHeaderActions';
import { RoomJoinFeedback } from '../components/RoomJoinFeedback';
import { PlayerAccountButton } from '../components/PlayerAccountButton';
import { ArtistPresenceBadge } from '../components/ArtistPresenceBadge';
import { ArtistDonationButton } from '../components/ArtistDonationButton';
import { RoomProgramme } from '../components/RoomProgramme';
import { HostContributions } from '../components/HostContributions';
import {
  ArrowLeft,
  Pencil,
  AudioLines,
  ChevronDown,
  ChevronRight,
  Coins,
  Check,
  ExternalLink,
  Headphones,
  Info,
  ArrowUpRight,
  Library,
  Music2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  X
} from 'lucide-react';
import { PanelTitle } from '../shared/ui/PanelTitle';
import { EndpointRow } from '../shared/ui/EndpointRow';
import { PlayerSleeves } from '../components/PlayerSleeves';
import { TrackRestartCue } from '../components/TrackRestartCue';
import { Avatar, AvatarStack } from '../components/Presence';
import { AccessGateOverlay, RecordedAccessCheck } from '../components/AccessGateOverlay';
import { RoomChat } from '../components/RoomChat';
import { RoomReactions } from '../components/RoomReactions';
import { RoomQrCode } from '../components/RoomQrCode';
import { Dialog } from '../components/Dialog';
import { isPolicyManagedTrack, trackHasAccess } from '../features/access/accessPolicy';
import { isChosenDisplayName } from '../features/identity/walletIdentity';
import { roomHostDisplayName, roomListenerSyncLabel, roomPresenceCount, roomPresencePreview } from '../features/rooms/roomState';
import { FavoriteButton } from '../features/catalog/Favorites';
import { withRoomCredit, announcedOnTrack, listeningRelease, playbackTrack, playbackTrackDetails } from '../features/player/playbackPresentation';
import { playbackStatusLabel } from '../features/player/playbackStatus';
import { nativeRuntimeAmountLabel } from '../features/payments/paymentModel';
import { protectedPlaybackFailureCopy } from '../features/catalog/protectedPlaybackFailure';
import { AudioFailureDiagnostics } from '../components/AudioFailureDiagnostics';
import { resolvePlaybackContributionTrack, resolveRoomContributionTrack } from '../features/donations/roomContributionTrack';
import { useCatalogContext, useSessionContext, usePlaybackContext, useUiFeedback, useNavigation } from '../app/providers';
import type { CatalogTerms } from '../features/catalog/listeningTerms';
import { sameReleasePolicy } from '../features/catalog/releasePolicy';
import type { CatalogTrack } from '../shared/types';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

// The player and discovery show the same terms. Neither can grant access.
type PlayerViewProps = {
  terms: CatalogTerms;
  onShowCreateModal: () => void;
  onShowJoinModal: () => void;
};

function SoundBars() {
  return (
    <span className='sound-bars' aria-hidden='true'>
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

export function PlayerView({ terms, onShowCreateModal, onShowJoinModal }: PlayerViewProps) {
  const t = usePlayerCopy();
  const catalogCopy = useCatalogCopy();
  const catalog = useCatalogContext();
  const session = useSessionContext();
  const { requestRoomExit, playback, openTrack } = usePlaybackContext();
  const { openWalletModal } = useUiFeedback();
  const { navigateToView, openArtistProfile } = useNavigation();

  const trackInfo = catalog.trackInfo;
  const {
    selectedTrack,
    roomDetailsTrack: roomSnapshot,
    favoriteTrack
  } = useMemo(() => {
    const selectedTrack = catalog.allCatalogTracks.find(track => track.id === catalog.selectedTrackId);
    return { selectedTrack, ...listeningRelease(session.mode, session.roomId, trackInfo, selectedTrack, catalog.catalogTracks) };
  }, [session.mode, session.roomId, trackInfo, catalog.allCatalogTracks, catalog.selectedTrackId, catalog.catalogTracks]);
  const roomDetailsTrack = withRoomCredit(roomSnapshot, session.roomArtist);
  const coverSource = catalog.coverSource;
  const accessGate = catalog.accessGate;
  const {
    mode,
    hostName,
    roomId,
    sessionLink,
    sessionAction,
    sessionStatus,
    listenerCount,
    listeners,
    displayName,
    remoteReady,
    localStreamReady,
    roomPlaybackMode,
    productHostWebRtcUnavailable,
    error
  } = session;
  const roomContribution = useMemo(
    () => resolveRoomContributionTrack(catalog.catalogTracks, trackInfo, catalog.catalogIsAuthoritative),
    [catalog.catalogIsAuthoritative, catalog.catalogTracks, trackInfo]
  );
  const playbackContribution = useMemo(
    () => resolvePlaybackContributionTrack(catalog.catalogTracks, catalog.selectedTrackId, trackInfo, catalog.catalogIsAuthoritative),
    [catalog.catalogIsAuthoritative, catalog.catalogTracks, catalog.selectedTrackId, trackInfo]
  );
  const contribution = roomId ? roomContribution : playbackContribution;
  const contributionTrack = contribution.state === 'ready' ? contribution.track : null;
  const tipStatus =
    contribution.state === 'recoverable'
      ? mode === 'host'
        ? t('Verifying this track for room tips...')
        : t('The host needs to refresh this track before a tip can be routed safely.')
      : contribution.state === 'unavailable' && contribution.reason === 'ambiguous-release'
        ? roomId
          ? t('This track matches more than one catalog entry. Tips stay unavailable until the host refreshes it.')
          : t('This track matches more than one catalog entry. Tips stay unavailable until the catalog is refreshed.')
        : contribution.state === 'unavailable' && contribution.reason === 'catalog-unverified'
          ? t('Checking the complete catalog before this track can receive tips.')
          : contribution.state === 'unavailable' && contribution.reason === 'runtime-mismatch'
            ? t('This playback does not match the verified track. Tips stay unavailable.')
            : t('This track has no verified contribution route.');
  const currentTrack = playbackTrack(mode, trackInfo, selectedTrack);
  const roomLight = useRef<HTMLCanvasElement>(null);
  const swipe = useTrackSwipe(playback, roomId, currentTrack);
  useListeningCoverTransition(swipe.bind.ref, roomId, currentTrack?.hash ?? '');
  const announcedArtist = roomId ? announcedOnTrack(currentTrack, session.roomArtist) : null;
  const streamTitle = announcedArtist?.title || currentTrack?.title || (mode === 'listener' ? t('Waiting for the host’s track') : 'Dotify');
  const streamArtist = announcedArtist?.name || currentTrack?.artist || '';
  const selectedTrackHasAccess = selectedTrack ? trackHasAccess(selectedTrack, catalog.catalogAccessByTrackId) : false;

  const onSetDisplayName = session.setDisplayName;
  const onUpdateDisplayName = session.updateDisplayName;
  const onRetryRoomAudio = session.requestRoomAudio;
  const onCopySessionLink = session.copySessionLink;
  const onSetAccessGate = catalog.setAccessGate;
  const onPayForTrackAccess = (track: CatalogTrack) => {
    void catalog.payForTrackAccess(track, session.socketEmit, session.setLocalStreamReady, session.closeHostPeers, false, {
      forRoomCapture: Boolean(roomId),
      current: () => session.modeRef.current === 'host' && session.roomIdRef.current === roomId
    });
  };
  const onShowSupportWalletModal = () => openWalletModal('support');
  const onNavigateToListen = () => {
    // Cancelling an uncompleted join/create stays immediate; presentation must
    // not give a late room acknowledgement time to win that navigation.
    if (!roomId && sessionAction !== 'idle') navigateToView('listen', sessionAction === 'joining' ? { replace: true, clearRoomLink: true } : undefined);
    else animatePlayerNavigation('close', () => navigateToView('listen'));
  };
  const onOpenArtist = (name: string, id?: string) => {
    openArtistProfile(name, id);
  };

  const trackDetails = playbackTrackDetails(mode, trackInfo, selectedTrack);
  const effectiveAccessMode = trackDetails.accessMode;
  const effectivePriceDot = trackDetails.priceDot;
  const nativePaymentAsset = catalog.nativeRuntimePaymentAsset;
  const priceKnown = selectedTrack && terms[selectedTrack.id]?.status === 'known';
  const effectivePaymentAmount = priceKnown ? nativeRuntimeAmountLabel(t.decimal(effectivePriceDot), nativePaymentAsset) : t('Listening terms not confirmed');
  const releaseDescription = trackDetails.description;
  const [isQrProjectorOpen, setIsQrProjectorOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [editingRoom, editRoom] = useState<string | null>(null);
  const hostedRoomId = mode === 'host' && roomId ? roomId : null;
  const hostPort = hostedRoomId && session.socketStatus === 'online' ? session.socketRef.current : null;
  const hostedProfile = useHostedRoomProfile(hostedRoomId, hostPort);
  const RoomEditIcon = hostedProfile.saved ? Check : Pencil;
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const detailsTrack = detailsId ? catalog.catalogTracks.find(track => track.id === detailsId) : undefined;
  if (detailsId !== null && !detailsTrack) setDetailsId(null);
  const [roomDetailsOpen, setRoomDetailsOpen] = useState(false);
  const roomDetailsId = favoriteTrack?.id;
  const [queueOpen, setQueueOpen] = useState(false);
  const accessGateOpen = Boolean(catalog.accessGate);
  useEffect(() => {
    if (!accessGateOpen) return;
    setQueueOpen(false);
    setDetailsId(null);
    setRoomDetailsOpen(false);
    setShareOpen(false);
    setIsQrProjectorOpen(false);
    editRoom(null);
  }, [accessGateOpen]);
  const [roomPanel, setRoomPanel] = useState<'chat' | 'people'>('chat');
  const [chatUnread, setChatUnread] = useState(0);
  const [chatMentions, setChatMentions] = useState(0);
  useEffect(() => {
    setRoomPanel('chat');
    editRoom(null);
    setQueueOpen(false);
    setShareOpen(false);
    setRoomDetailsOpen(false);
    setChatUnread(0);
    setChatMentions(0);
  }, [roomId]);
  useEffect(() => {
    if (lagonEnabled) return;
    const desktop = window.matchMedia('(min-width: 769px)');
    const resetPeople = () => {
      if (desktop.matches) setRoomPanel(current => (current === 'people' ? 'chat' : current));
    };
    desktop.addEventListener('change', resetPeople);
    return () => desktop.removeEventListener('change', resetPeople);
  }, []);

  const { transport, status } = playback;
  const transportDuration = transport.duration || currentTrack?.duration || 0;
  const audioStartupDetail = mode === 'host' && (status === 'idle' || status === 'preparing') ? (catalog.audioStartupStatus ?? undefined) : undefined;
  const isBusy = status === 'preparing' || status === 'joining' || status === 'buffering' || status === 'recovering' || Boolean(audioStartupDetail);
  const isOnAir = !isBusy && transport.playing;
  const showSoloPulse = lagonEnabled && !roomId && isOnAir;
  const statusLabel = isOnAir
    ? roomId
      ? t('ON AIR')
      : t('Playing')
    : !roomId && status === 'ready'
      ? t('Ready to listen')
      : localizedPlayback(t, playbackStatusLabel(status, mode, audioStartupDetail));
  const isRoomGuest = mode === 'listener' && Boolean(roomId);
  const isManagedTrack = Boolean(selectedTrack && isPolicyManagedTrack(selectedTrack));
  const selectedTrackInactive = selectedTrack?.active === false;
  const needsTrackAccess = Boolean(!isRoomGuest && selectedTrack && isManagedTrack && !selectedTrackHasAccess);
  const creditedTrack = isRoomGuest ? favoriteTrack : selectedTrack;
  const ownRelease = Boolean(creditedTrack && catalog.artistReleaseIds.has(creditedTrack.id));
  const showUnlockAction = Boolean(!ownRelease && needsTrackAccess && selectedTrack && !selectedTrackInactive);
  const checkingFreeAccess = !pilotEnabled && needsTrackAccess && effectiveAccessMode === 'free';
  const recordedPayment = selectedTrack && terms[selectedTrack.id]?.paymentRecorded;
  const accessStatusLabel = isRoomGuest
    ? remoteReady
      ? t('Listening with the host')
      : t('Waiting for the host')
    : selectedTrackInactive
      ? t('Track unavailable')
      : needsTrackAccess
        ? checkingFreeAccess
          ? t('Checking listening access')
          : t('Access needed to play')
        : effectiveAccessMode === 'classic'
          ? t('Full track opened')
          : t('Ready to listen');
  const pilotPriceLabel = pilotEnabled && selectedTrack && !isRoomGuest ? pilotAccessLabel(selectedTrack, selectedTrackHasAccess) : undefined;
  const accessPriceLabel =
    (pilotPriceLabel ? catalogCopy(pilotPriceLabel) : undefined) ??
    (isRoomGuest
      ? t('Live room stream · Solo replay needs your own access')
      : selectedTrackInactive
        ? t('Inactive track')
        : effectiveAccessMode === 'classic'
          ? needsTrackAccess
            ? pilotEnabled
              ? t('Single purchase')
              : effectivePaymentAmount
            : t('Full track opened')
          : effectiveAccessMode === 'subscription'
            ? t('Artist subscription')
            : effectiveAccessMode === 'free'
              ? checkingFreeAccess
                ? t('Waiting for confirmation')
                : t('Free for everyone')
              : t('Polkadot verification'));
  const unlockCtaLabel = effectiveAccessMode === 'classic' ? t('Unlock listening') : t('Check access');
  const accessPrompt =
    showUnlockAction &&
    selectedTrack &&
    (pilotEnabled ? (
      <TrackOffer track={selectedTrack} key={selectedTrack.id} />
    ) : recordedPayment ? (
      <RecordedAccessCheck key={selectedTrack.id} pending={catalog.trackSelectionPending} onRetry={() => openTrack(selectedTrack)} />
    ) : (
      <div className='listening-choice'>
        <div>
          <span className='choice-caption' data-testid='locked-player-state'>
            {accessStatusLabel}
          </span>
          <strong data-testid='player-access-price'>{accessPriceLabel}</strong>
        </div>
        {checkingFreeAccess ? (
          !catalog.audioSourcePending &&
          !catalog.playbackFailure && (
            <button type='button' className='choice-action' onClick={() => openTrack(selectedTrack)}>
              {t('Try again')}
            </button>
          )
        ) : (
          <button className='choice-action' type='button' aria-haspopup='dialog' onClick={() => onSetAccessGate(catalog.buildAccessGateInfo(selectedTrack))}>
            {unlockCtaLabel}
            <ArrowUpRight size={17} aria-hidden='true' />
          </button>
        )}
      </div>
    ));
  const ownerCredit = ownRelease && (
    <span className='player-artist-credit'>
      <Music2 size={15} aria-hidden='true' />
      {t('Your track')}
    </span>
  );
  const startSelected =
    !isRoomGuest &&
    !selectedTrackInactive &&
    selectedTrack &&
    (selectedTrackHasAccess || ownRelease) &&
    !catalog.audioSource &&
    !catalog.trackSelectionPending &&
    !catalog.audioSourcePending &&
    catalog.playbackFailure?.trackId !== selectedTrack.id
      ? () => openTrack(selectedTrack)
      : undefined;
  const canHostSelectedTrack = Boolean(selectedTrack && !selectedTrackInactive && !needsTrackAccess && catalog.audioSource);
  const presenceCount = roomPresenceCount(listenerCount, Boolean(roomId));
  const activeListeners = listeners.filter(listener => listener.status !== 'disconnected');
  const disconnectedListeners = listeners.filter(listener => listener.status === 'disconnected');
  const visibleHostName = roomHostDisplayName(mode === 'host' ? hostName || displayName : hostName);
  const presence = roomPresencePreview(visibleHostName || '', listeners, listenerCount);
  const hostIsAlone = mode === 'host' && activeListeners.length === 0;
  const ownSocketId = session.socketRef.current?.id;
  const showManualAudioStart = Boolean(
    mode === 'listener' && roomId && remoteReady && (status === 'autoplay-blocked' || /manual|tap play/i.test(sessionStatus))
  );
  const showHostOutputInterruption = mode === 'host' && (status === 'output-interrupted' || status === 'autoplay-blocked');
  const showAudioRetry = Boolean(mode === 'listener' && roomId && !productHostWebRtcUnavailable && (!remoteReady || status === 'no-audio'));
  // Authorized, but no sound: name the cause and retry in place. Guests never
  // request a key, so this only concerns the solo listener or the room host.
  const playbackFailure =
    !isRoomGuest && selectedTrack && catalog.playbackFailure?.trackId === selectedTrack.id
      ? { kind: catalog.playbackFailure.kind, ...protectedPlaybackFailureCopy(catalog.playbackFailure.kind) }
      : null;
  const onRetryPlayback = () => {
    if (!selectedTrack) return;
    if (playbackFailure?.kind === 'account-required' || playbackFailure?.kind === 'session-interrupted') onShowSupportWalletModal();
    else openTrack(selectedTrack);
  };
  // In classic desktop mode the list is already on screen, so bring it into view instead of hiding the chat.
  const onShowPeople = () => {
    const tab = document.getElementById('room-tab-people');
    if (tab && tab.getClientRects().length > 0) setRoomPanel('people');
    else document.getElementById('room-panel-people')?.scrollIntoView({ block: 'nearest' });
  };
  const passiveSignalFailure = !roomId && sessionAction === 'idle' && sessionStatus === 'Ready' && session.socketStatus !== 'online';
  const soloRoomRecoveryIsJoin = /room closed|expired|host left/i.test(`${sessionStatus} ${error ?? ''}`);

  // Unlock ritual (Constellation phase C): when THIS track's real access flips
  // from needed to granted, a ring of light travels the cover once. Keyed off
  // the access map transition, never off status strings.
  const [ritualKey, setRitualKey] = useState(0);
  const previousAccessRef = useRef<{ trackId: string; needed: boolean } | null>(null);
  useEffect(() => {
    const trackId = selectedTrack?.id ?? null;
    const previous = previousAccessRef.current;
    if (trackId && !ownRelease && !isRoomGuest && previous && previous.trackId === trackId && previous.needed && !needsTrackAccess) {
      setRitualKey(Date.now());
      const timer = window.setTimeout(() => setRitualKey(0), 1400);
      previousAccessRef.current = { trackId, needed: needsTrackAccess };
      return () => window.clearTimeout(timer);
    }
    previousAccessRef.current = trackId ? { trackId, needed: needsTrackAccess } : null;
  }, [isRoomGuest, ownRelease, selectedTrack?.id, needsTrackAccess]);

  const playerGrid = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    // Settle the new view before its first paint. A smooth scroll here can
    // move a transport or tip button between pointerdown and pointerup.
    playerGrid.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, []);

  // The catalogue can select its first release before anyone chooses to listen.
  // Keep the stage only for an actual solo source, its preparation or its retry.
  const hasSoloPlayback = playback.canUseTransport || catalog.audioSourcePending || catalog.trackSelectionPending || Boolean(playbackFailure);
  const joinError = !roomId && sessionAction === 'idle' && sessionStatus === 'Join failed' ? error : null;
  const joinFeedback = !roomId && (sessionAction === 'joining' || joinError) && (
    <RoomJoinFeedback
      error={joinError}
      standalone={!hasSoloPlayback}
      onTryAnother={onShowJoinModal}
      onBack={onNavigateToListen}
      onOpenBrowser={productHostWebRtcUnavailable ? session.openRoomInBrowser : undefined}
    />
  );
  if (joinFeedback && !hasSoloPlayback) return joinFeedback;
  const roomError = !roomId && sessionAction === 'idle' && !joinFeedback && !passiveSignalFailure ? error : null;

  const qrProjectorDialog =
    mode === 'host' && roomId && sessionLink && isQrProjectorOpen ? (
      <Dialog
        historyDismiss
        backdropClassName='room-qr-projector'
        className='room-qr-projector-card'
        labelledBy='room-qr-projector-title'
        onClose={() => setIsQrProjectorOpen(false)}
      >
        <button className='room-qr-projector-close' type='button' onClick={() => setIsQrProjectorOpen(false)} aria-label={t('Close projected QR')}>
          <X size={20} />
        </button>
        <div className='room-qr-projector-content'>
          <p className='modal-eyebrow'>
            {t('Room')} {roomId}
          </p>
          <h2 id='room-qr-projector-title'>{t('Scan to join')}</h2>
          <RoomQrCode value={sessionLink} label={t('Large QR code for room {room}', { room: roomId })} asLink={false} />
          <code>{sessionLink}</code>
        </div>
      </Dialog>
    ) : null;

  const story = !roomId && releaseDescription && (
    <div className='solo-story-preview'>
      <p className='solo-release-note'>{pilotEnabled ? t('Demo audio · No real funds are used.') : releaseDescription}</p>
      {selectedTrack && (
        <button type='button' className='text-action' onClick={() => setDetailsId(selectedTrack.id)}>
          {t('Behind this track')} <Info size={16} />
        </button>
      )}
    </div>
  );

  return (
    <section
      ref={playerGrid}
      className={'content-grid player-view-grid' + (roomId ? ' player-room-mode' : '')}
      data-access-required={showUnlockAction || undefined}
      data-room-preparing={(!roomId && sessionAction === 'creating') || undefined}
      data-room-panel={roomPanel}
      aria-label={roomId ? t('Shared listening room') : t('Player')}
    >
      {joinFeedback}
      {!roomId && !joinFeedback && (
        <header className='solo-player-header'>
          <button type='button' className='icon-action' onClick={onNavigateToListen} aria-label={t('Back to Music')} title={t('Back to Music')}>
            <ChevronDown size={24} />
          </button>
          <span className='solo-player-caption'>
            {showSoloPulse && !showUnlockAction && <SoundBars />}
            {showUnlockAction ? t('Listening access') : t('Now playing')}
          </span>
          <PlayerAccountButton />
        </header>
      )}
      {!roomId && sessionAction === 'creating' && (
        <div className='room-preparation-note' role='status' aria-live='polite'>
          <Radio size={20} aria-hidden='true' />
          <div>
            <strong>{t('Making space to listen together')}</strong>
            <span>
              {localizedPlayback(t, catalog.audioStartupStatus) ||
                (catalog.trackSelectionPending ? t('Preparing this track for your room…') : t('Opening your room…'))}
            </span>
          </div>
          <button
            className='text-action'
            type='button'
            onClick={() => {
              session.cancelRoomCreation();
              catalog.cancelPlaybackPreparation();
            }}
          >
            {t('Cancel')}
          </button>
        </div>
      )}
      {roomError && (
        <div className='solo-session-feedback'>
          <p className='error-box' data-testid='session-error' role='alert'>
            {t.known(roomError)}
          </p>
          {productHostWebRtcUnavailable ? (
            <button className='primary-action' type='button' onClick={() => void session.openRoomInBrowser()}>
              <ExternalLink size={16} />
              {t('Open Dotify in browser')}
            </button>
          ) : (
            <button className='secondary-action' type='button' onClick={soloRoomRecoveryIsJoin ? onShowJoinModal : onShowCreateModal}>
              {soloRoomRecoveryIsJoin ? t('Try another room') : t('Try opening a room again')}
            </button>
          )}
        </div>
      )}
      {roomId && (
        <div
          className='room-header'
          onBlur={({ target, currentTarget, relatedTarget }) => {
            // A rotation can finish after a dialog has returned focus. If
            // layout hides that button, keep the keyboard on the toolbar.
            if (relatedTarget || target.parentElement !== currentTarget || target.getClientRects().length) return;
            currentTarget.querySelector<HTMLButtonElement>('[data-dialog-fallback]')?.focus({ preventScroll: true });
          }}
        >
          {/* Minimizes the room: the music keeps playing in the dock. The chevron
              reads as "collapse" on a phone; a wide screen gets an arrow and a word. */}
          <button
            type='button'
            className='icon-action room-back'
            onClick={onNavigateToListen}
            aria-label={t('Keep listening and browse')}
            title={t('Keep listening and browse')}
          >
            <ChevronDown className='room-back-compact' size={24} />
            <ArrowLeft className='room-back-wide' size={20} />
            <span className='room-back-label'>{t('Browse')}</span>
          </button>
          {lagonEnabled ? (
            <button
              className='room-social-context room-header-meta'
              type='button'
              onClick={onShowPeople}
              aria-controls='room-panel-people'
              title={t('See who is here')}
            >
              {session.socketStatus === 'online' && <AvatarStack {...presence} max={2} size={26} />}
              <span className='room-presence-copy'>
                <span className='room-live-chip' data-online={session.socketStatus === 'online'}>
                  <span className='live-dot' data-online={session.socketStatus === 'online'} aria-hidden='true'>
                    <span className='arrival-light' />
                  </span>
                  <span className='room-presence-label'>
                    {session.socketStatus !== 'online' ? (
                      t('Reconnecting')
                    ) : mode === 'host' ? (
                      hostedProfile.profile?.name ? (
                        <>
                          <span className='sr-only'>{t('Hosting ·')} </span>
                          <bdi title={hostedProfile.profile.name}>{hostedProfile.profile.name}</bdi>
                        </>
                      ) : (
                        t('Hosting')
                      )
                    ) : visibleHostName ? (
                      <>
                        <span className='sr-only'>{t('Together ·')} </span>
                        {t('With')} {visibleHostName}
                      </>
                    ) : (
                      t('Together')
                    )}
                  </span>
                </span>
                {session.socketStatus === 'online' && (
                  <span>
                    {presenceCount} {t('here')}
                  </span>
                )}
              </span>
              <span className='sr-only'>{t('Show people')}</span>
            </button>
          ) : (
            <div className='room-social-context'>
              <span className='room-live-chip' data-online={session.socketStatus === 'online'}>
                <span className='live-dot' data-online={session.socketStatus === 'online'} aria-hidden='true' />
                {session.socketStatus === 'online' ? (mode === 'host' ? t('Hosting') : t('Together')) : t('Reconnecting')}
              </span>
              <button className='room-header-meta' type='button' onClick={onShowPeople} title={t('See who is here')}>
                {session.socketStatus === 'online' && <AvatarStack {...presence} max={3} size={22} />}
                {session.socketStatus === 'online' ? t('{count} here', { count: presenceCount }) + ' · ' : ''}
                {mode === 'host' ? t('you host') : visibleHostName ? t('with {name}', { name: visibleHostName }) : t('listening together')}
              </button>
            </div>
          )}
          {/* Room playback mode metadata hook (always 'full' since access model
              v2 retired the preview; kept for wire compatibility); the visible cue lives
              in the rooms list and session status. */}
          <span
            data-testid='room-playback-mode'
            data-mode={roomPlaybackMode}
            style={{
              position: 'absolute',
              width: 1,
              height: 1,
              padding: 0,
              margin: -1,
              overflow: 'hidden',
              clip: 'rect(0,0,0,0)',
              whiteSpace: 'nowrap',
              border: 0
            }}
          >
            {roomPlaybackMode}
          </span>
          <button
            className='room-composer-done'
            type='button'
            aria-label={t('Finish typing')}
            onPointerDown={event => event.preventDefault()}
            onClick={() => {
              if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            }}
          >
            {t('Done')}
          </button>
          <span className='sr-only' data-testid='room-code'>
            {roomId}
          </span>
          <RoomHeaderActions
            key={roomId}
            onEdit={hostedRoomId ? () => editRoom(hostedRoomId) : undefined}
            saved={hostedProfile.saved}
            alone={hostIsAlone}
            onShare={() => setShareOpen(true)}
            onExit={() => requestRoomExit()}
            accessGateOpen={accessGateOpen}
          />
        </div>
      )}
      {hostedRoomId && editingRoom === hostedRoomId && (
        <RoomProfileDialog key={`profile-${hostedRoomId}`} room={hostedProfile} port={hostPort} onClose={() => editRoom(null)} />
      )}
      {roomId &&
        (session.socketStatus !== 'online' ||
          showManualAudioStart ||
          showHostOutputInterruption ||
          showAudioRetry ||
          productHostWebRtcUnavailable ||
          error ||
          playbackFailure ||
          /reconnecting/i.test(sessionStatus)) && (
          <div
            className={'room-connection-note' + (playbackFailure && !error ? ' has-support-report' : '')}
            role='status'
            data-testid={playbackFailure && !error ? 'playback-failure' : undefined}
          >
            <span>
              {(error && t.known(error)) ||
                (playbackFailure ? `${t.known(playbackFailure.title)}. ${t.known(playbackFailure.message)}` : '') ||
                (showHostOutputInterruption ? localizedPlayback(t, playbackStatusLabel(status, mode)) : '') ||
                (/reconnecting/i.test(sessionStatus) ? t('Reconnecting to the listening moment.') : '') ||
                (session.socketStatus !== 'online'
                  ? t('Reconnecting to the room. Your draft stays here.')
                  : productHostWebRtcUnavailable
                    ? t('Continue in your browser to hear this room.')
                    : showManualAudioStart
                      ? t('Tap to hear everyone’s listening moment.')
                      : t('The host’s audio hasn’t arrived yet.'))}
            </span>
            {productHostWebRtcUnavailable ? (
              <button type='button' onClick={() => void session.openRoomInBrowser()}>
                {t('Continue in browser')}
              </button>
            ) : playbackFailure && !error ? (
              <button type='button' onClick={onRetryPlayback}>
                {t.known(playbackFailure.action)}
              </button>
            ) : showHostOutputInterruption ? (
              <button type='button' onClick={() => playback.setPlaying(true)}>
                {t('Resume audio')}
              </button>
            ) : (
              (showManualAudioStart || showAudioRetry) && (
                <button type='button' onClick={() => (showManualAudioStart ? void playback.togglePlay() : onRetryRoomAudio())}>
                  {showManualAudioStart ? t('Start audio') : t('Retry audio')}
                </button>
              )
            )}
            {playbackFailure && !error && <AudioFailureDiagnostics />}
          </div>
        )}
      {roomId && (
        <RoomViewSwitcher
          active={roomPanel}
          onSelect={setRoomPanel}
          onOpenQueue={() => setQueueOpen(true)}
          unread={chatUnread}
          mentions={chatMentions}
          requests={session.requestQueue.length}
          online={session.socketStatus === 'online'}
          people={presenceCount}
        />
      )}
      <div className='player-stage'>
        {roomId && lagonEnabled && <canvas className='room-light' key={currentTrack?.hash} ref={roomLight} width={16} height={16} aria-hidden='true' />}
        <div className='player-cover-column'>
          <div className={'room-cover-glow' + (transport.playing ? ' on' : '')} aria-hidden='true' />
          <div className='cover-card'>
            <div className='audio-stack'>
              {/* The room recovery banner already announces the interruption and offers Resume. */}
              {!(lagonEnabled && roomId && showHostOutputInterruption && !error && !playbackFailure) && (
                <div
                  data-room-playing={(lagonEnabled && roomId && isOnAir) || undefined}
                  className='remote-state'
                  role='status'
                  aria-label={t('Playback status')}
                  data-active={transport.playing}
                  data-quiet={showSoloPulse || (!isBusy && !transport.playing && (status === 'idle' || status === 'ready'))}
                >
                  {audioStartupDetail === t('Checking your access…') ? (
                    <ShieldCheck size={16} aria-hidden='true' />
                  ) : isBusy ? (
                    <span className='remote-state-dots' aria-hidden='true'>
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : lagonEnabled && roomId ? (
                    <AudioLines size={22} aria-hidden='true' />
                  ) : transport.playing ? (
                    <span className='on-air-pulse' aria-hidden='true' />
                  ) : (
                    <Headphones size={16} />
                  )}
                  <span>{statusLabel}</span>
                </div>
              )}
            </div>
            <div className='cover' {...swipe.bind} data-live={localStreamReady || remoteReady} data-playing={transport.playing}>
              <PlayerSleeves
                current={{
                  id: mode === 'host' && selectedTrack ? selectedTrack.id : (currentTrack?.hash ?? ''),
                  imageRef: currentTrack?.imageRef ?? (mode === 'host' ? coverSource : undefined),
                  title: streamTitle || 'Dotify'
                }}
                scene={swipe.scene}
                surface={swipe.bind.ref}
                canSkip={playback.canSkip}
                light={roomId && lagonEnabled ? roomLight : undefined}
              />
              {swipe.restarted && <TrackRestartCue />}
              {roomId && lagonEnabled && session.socketStatus === 'online' && <RoomOrbit {...presence} />}
              {announcedArtist && (
                <span className='on-stage-artist'>
                  <ArtistPresenceBadge />
                </span>
              )}
              {(!lagonEnabled || roomId) && <SoundBars />}
              {ritualKey !== 0 && <span className='unlock-ritual' key={ritualKey} aria-hidden='true' />}
            </div>
          </div>
        </div>

        <div className='player-main-column'>
          <div className='track-copy'>
            {!roomId && (
              <span className='solo-kicker'>
                {showSoloPulse ? <SoundBars /> : <AudioLines size={17} aria-hidden='true' />} {pilotEnabled ? t('Listening rehearsal') : t('Solo listening')}
              </span>
            )}
            <div className='player-track-heading'>
              <h2 title={streamTitle}>{streamTitle}</h2>
              {roomId && roomDetailsTrack && (
                <button
                  className='room-release-details-trigger'
                  type='button'
                  aria-label={t('Track info')}
                  title={t('Track info')}
                  onClick={() => {
                    // Auto-joined invitations can retain the Rooms history entry.
                    // Closing the sheet must return to the visible room player.
                    navigateToView('player', { replace: true });
                    setRoomDetailsOpen(true);
                  }}
                >
                  <Info size={18} aria-hidden='true' />
                </button>
              )}
              {lagonEnabled && favoriteTrack && <FavoriteButton track={favoriteTrack} />}
            </div>
            <div className='track-attribution'>
              {streamArtist && (
                <button
                  className='player-artist-link'
                  type='button'
                  onClick={() => onOpenArtist(streamArtist, roomId ? roomDetailsId : selectedTrack?.id)}
                  title={t('View {name}', { name: streamArtist })}
                >
                  {streamArtist}
                </button>
              )}
              {(roomId || !lagonEnabled) && ownerCredit}
              {contributionTrack && <ArtistDonationButton key={contributionTrack.id} track={contributionTrack} kind='tip' />}
              {trackInfo && contribution.state !== 'ready' && (
                <button
                  className='secondary-action contribution-action contribution-action-unavailable'
                  data-kind='tip'
                  type='button'
                  disabled
                  aria-label={t('Tip this track unavailable')}
                  aria-describedby='tip-status'
                  title={tipStatus}
                >
                  <Coins size={18} aria-hidden='true' />
                  <span className='contribution-action-label'>{t('Tip this track')}</span>
                  <span className='contribution-action-short' aria-hidden='true'>
                    {t('Tip')}
                  </span>
                </button>
              )}
            </div>
            {trackInfo && contribution.state !== 'ready' && (
              <p className='room-tip-status' id='tip-status' role='status'>
                {tipStatus}
              </p>
            )}
            <span className='track-room-label'>
              {mode === 'host' ? t('Now playing') : visibleHostName ? t('With {name}', { name: visibleHostName }) : t('Listening together')}
            </span>

            {(!roomId || !lagonEnabled) && accessPrompt}
            {!roomId && lagonEnabled && ownerCredit}
            {!roomId && !ownRelease && !showUnlockAction && (
              <div className='access-badges' data-needs-access={needsTrackAccess}>
                {(selectedTrackInactive || needsTrackAccess) && (
                  <span
                    className='access-chip'
                    data-tone={needsTrackAccess ? 'locked' : 'ready'}
                    data-testid={needsTrackAccess ? 'locked-player-state' : undefined}
                  >
                    {accessStatusLabel}
                  </span>
                )}
                <span
                  className='access-chip'
                  data-testid={!needsTrackAccess && !selectedTrackInactive && effectiveAccessMode === 'classic' ? 'full-playback-state' : 'player-access-price'}
                >
                  {accessPriceLabel}
                </span>
              </div>
            )}

            {pilotEnabled && mode !== 'listener' && selectedTrack && selectedTrackHasAccess && <TrackCoverage track={selectedTrack} />}
            {roomId && mode === 'listener' && !remoteReady && (
              <p className='room-sync-note'>
                <span className='live-dot' data-online={session.socketStatus === 'online'} aria-hidden='true' />
                {t.known(roomListenerSyncLabel(remoteReady, sessionStatus))}
              </p>
            )}
          </div>

          {accessGate && !isRoomGuest && (
            <AccessGateOverlay
              gate={accessGate}
              termsKnown={Boolean(priceKnown && selectedTrack && sameReleasePolicy(selectedTrack, accessGate.track))}
              onCheck={() => catalog.inspectTerms(accessGate.track)}
              nativePaymentAsset={nativePaymentAsset}
              onDismiss={() => onSetAccessGate(null)}
              onPay={
                accessGate.actionType === 'payment'
                  ? () => {
                      void onPayForTrackAccess(accessGate.track);
                    }
                  : undefined
              }
              onSignIn={
                accessGate.actionType === 'signin'
                  ? () => {
                      onSetAccessGate(null);
                      onShowSupportWalletModal();
                    }
                  : undefined
              }
            />
          )}
        </div>
        {roomId && (
          <button
            type='button'
            className='room-composer-play'
            disabled={!startSelected && !playback.canUseTransport}
            onClick={startSelected ?? (() => void playback.togglePlay())}
            aria-label={isRoomGuest ? (transport.playing ? t('Pause for me') : t('Resume room audio')) : transport.playing ? t('Pause') : t('Play')}
          >
            {transport.playing ? <Pause size={22} /> : <Play size={22} />}
          </button>
        )}
        <PlayerTransport
          playback={playback}
          onStart={startSelected}
          duration={transportDuration}
          listener={isRoomGuest}
          onOpenQueue={!roomId ? () => setQueueOpen(true) : undefined}
          onOpenDetails={!roomId && selectedTrack ? () => setDetailsId(selectedTrack.id) : undefined}
        />
        {roomId && lagonEnabled && accessPrompt}
        {roomId && !lagonEnabled && <RoomReactions key={roomId} selfId={ownSocketId} />}
        {roomId && !ownRelease && !showUnlockAction && (
          <div className='access-badges' data-needs-access={needsTrackAccess}>
            <span className='access-chip' data-tone={needsTrackAccess ? 'locked' : 'ready'} data-testid={needsTrackAccess ? 'locked-player-state' : undefined}>
              {accessStatusLabel}
            </span>
            <span className='access-chip' data-testid='player-access-price'>
              {accessPriceLabel}
            </span>
          </div>
        )}
      </div>

      {!lagonEnabled && story}

      {!roomId && canHostSelectedTrack && sessionAction === 'idle' && !joinFeedback && !roomError && (
        <div className='solo-room-invite'>
          <div>
            <strong>{t('Make this track a shared room.')}</strong>
            <p>{t('Invite someone into what you’re hearing. All they need is the link.')}</p>
          </div>
          <button className='primary-action compact-action' type='button' onClick={onShowCreateModal}>
            <Radio size={16} />
            <span>
              {t('Open a room')}
              {lagonEnabled && <span aria-hidden='true'> {t('with this track')}</span>}
            </span>
          </button>
        </div>
      )}

      {lagonEnabled && story}

      {!roomId && playbackFailure && (
        <div className='solo-session-feedback playback-failure' role='alert' data-testid='playback-failure' data-kind={playbackFailure.kind}>
          <strong>{t.known(playbackFailure.title)}</strong>
          <p>{t.known(playbackFailure.message)}</p>
          <button className='primary-action' type='button' onClick={onRetryPlayback}>
            <RefreshCw size={16} />
            {t.known(playbackFailure.action)}
          </button>
          <AudioFailureDiagnostics />
        </div>
      )}

      <div className='player-lower-grid'>
        <div className='doc-panel session-panel' id='room-panel-people' role='group' aria-label={t('People and room controls')}>
          <PanelTitle
            icon={Radio}
            title={roomId ? t('In the room') : t('Listening room')}
            meta={roomId ? (session.socketStatus === 'online' ? t('{count} here', { count: presenceCount }) : t('Reconnecting')) : t('offline')}
          />
          {roomId && mode === 'host' && (
            <>
              <div className='host-room-settings'>
                <button
                  type='button'
                  className='discovery-host-trigger'
                  aria-haspopup='dialog'
                  aria-describedby={hostedProfile.saved ? 'room-update-status' : undefined}
                  onClick={() => editRoom(roomId)}
                >
                  <RoomEditIcon size={19} color={hostedProfile.saved ? 'var(--success)' : undefined} aria-hidden='true' />
                  <span>
                    <small>{t('Room name and description')}</small>
                    <strong dir='auto'>{hostedProfile.profile?.name || t('Edit invitation')}</strong>
                  </span>
                  <ChevronRight size={19} aria-hidden='true' />
                </button>
                <NearbyControls key={roomId} nearby={session.nearbyHost} />
              </div>
              <HostContributions key={roomId} />
              <RoomProgramme track={roomContribution.state === 'ready' ? roomContribution.track : null} />
            </>
          )}

          {/* State 1: not in any room */}
          {!roomId && (
            <button className='secondary-action' type='button' onClick={onShowJoinModal} disabled={sessionAction !== 'idle'}>
              <Headphones size={16} />
              {t('Join a room')}
            </button>
          )}

          {/* State 2: hosting a room */}
          {roomId && mode === 'host' && (
            <>
              {sessionLink && hostIsAlone && (
                <p className='room-track-search-hint'>{t('Invite someone using the button above. They can join without an account.')}</p>
              )}

              <div className='listener-list'>
                <div className='list-row'>
                  <div className='room-person-main'>
                    <Avatar name={visibleHostName ?? ''} size={34} host />
                    <div>
                      <strong>
                        {visibleHostName ?? t('This listening room')}
                        <span className='room-person-tag'>{t('host')}</span>
                      </strong>
                      <span>{t('sharing the music')}</span>
                    </div>
                  </div>
                  {transport.playing ? (
                    <span className='room-eq' aria-hidden='true'>
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : (
                    <i data-status={localStreamReady ? 'connected' : 'waiting'} />
                  )}
                </div>
                {activeListeners.length > 0 ? (
                  activeListeners.map(listener => (
                    <div className='list-row' key={listener.id}>
                      <div className='room-person-main'>
                        <Avatar name={listener.displayName} size={34} />
                        <div>
                          <strong>{listener.displayName}</strong>
                          <span>{listener.status === 'connected' ? t('In the room') : t('Connecting...')}</span>
                        </div>
                      </div>
                      {listener.status === 'connected' ? (
                        <span className='room-eq' aria-hidden='true'>
                          <i />
                          <i />
                          <i />
                        </span>
                      ) : (
                        <i data-status='connecting' />
                      )}
                    </div>
                  ))
                ) : (
                  <div className='list-row muted-row'>
                    <div>
                      <strong>{t('No listeners yet')}</strong>
                      <span>{t('Share the link to fill the room')}</span>
                    </div>
                    <i data-status='waiting' />
                  </div>
                )}
                {disconnectedListeners.length > 0 && (
                  <div className='list-row muted-row'>
                    <div>
                      <strong>{disconnectedListeners.length === 1 ? t('A listener left') : t('Some listeners left')}</strong>
                      <span>{t('The room count only includes people still connected.')}</span>
                    </div>
                    <i data-status='waiting' />
                  </div>
                )}
              </div>
            </>
          )}

          {/* State 3: listening in a room */}
          {roomId && mode === 'listener' && (
            <>
              <div className='list-row'>
                <div className='room-person-main'>
                  <Avatar name={visibleHostName ?? ''} size={34} host />
                  <div>
                    <strong>
                      {visibleHostName ?? t('This listening room')}
                      <span className='room-person-tag'>{t('host')}</span>
                    </strong>
                    <span data-testid='room-listener-sync'>{t.known(roomListenerSyncLabel(remoteReady, sessionStatus))}</span>
                  </div>
                </div>
                {remoteReady ? (
                  <span className='room-eq' aria-hidden='true'>
                    <i />
                    <i />
                    <i />
                  </span>
                ) : (
                  <i data-status='waiting' />
                )}
              </div>

              {activeListeners.length > 0 && (
                <div className='listener-list'>
                  {activeListeners.map(listener => {
                    const isSelf = listener.id === ownSocketId;
                    return (
                      <div className='list-row' key={listener.id}>
                        <div className='room-person-main'>
                          <Avatar name={listener.displayName} size={34} />
                          <div>
                            <strong>
                              {listener.displayName}
                              {isSelf && <span className='room-person-tag'>{t('you')}</span>}
                            </strong>
                            <span>{listener.status === 'connected' ? t('In the room') : t('Connecting...')}</span>
                          </div>
                        </div>
                        {listener.status === 'connected' ? (
                          <span className='room-eq' aria-hidden='true'>
                            <i />
                            <i />
                            <i />
                          </span>
                        ) : (
                          <i data-status='connecting' />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <form
                className='room-name-form'
                onSubmit={event => {
                  event.preventDefault();
                  onUpdateDisplayName(displayName);
                }}
              >
                <label className='create-room-label' htmlFor='room-display-name'>
                  {t('Your name or nickname')}
                </label>
                <div className='room-name-row'>
                  <input
                    id='room-display-name'
                    className='field'
                    value={displayName}
                    onChange={event => onSetDisplayName(event.target.value)}
                    maxLength={32}
                    autoComplete='nickname'
                  />
                  <button
                    className='secondary-action icon-action'
                    type='submit'
                    disabled={!isChosenDisplayName(displayName)}
                    aria-label={t('Update my nickname')}
                  >
                    <Check size={16} />
                  </button>
                </div>
              </form>
            </>
          )}

          {error && roomId && (
            <p className='error-box' data-testid='session-error'>
              {error && t.known(error)}
            </p>
          )}
        </div>

        {roomId && (
          <div className='room-social-column'>
            <div id='room-panel-chat' className='room-conversation-pane' role='tabpanel' aria-labelledby='room-tab-chat' hidden={roomPanel !== 'chat'}>
              <RoomChat
                key={roomId}
                reactions={lagonEnabled && <RoomReactions selfId={ownSocketId} />}
                active={!queueOpen && roomPanel === 'chat'}
                onUnreadChange={setChatUnread}
                onMentionChange={setChatMentions}
              />
            </div>
          </div>
        )}

        <div className='doc-panel player-context-panel'>
          <PanelTitle
            icon={Library}
            title={t('Current track')}
            meta={
              isRoomGuest
                ? remoteReady
                  ? t('Room stream')
                  : t('Waiting for host')
                : ownRelease
                  ? t('Your track')
                  : needsTrackAccess
                    ? t('Access needed to play')
                    : t('Ready to play')
            }
          />
          <div className='stack-list'>
            <EndpointRow label={t('Artist')} value={streamArtist} />
            <EndpointRow
              label={t('Listen')}
              value={
                isRoomGuest
                  ? t('Streamed by the host')
                  : selectedTrackInactive
                    ? t('Inactive track')
                    : ownRelease
                      ? t('Your track')
                      : effectiveAccessMode === 'classic'
                        ? needsTrackAccess
                          ? priceKnown
                            ? t('{amount} to unlock', { amount: effectivePaymentAmount })
                            : effectivePaymentAmount
                          : t('Access verified')
                        : t('Open in this room')
              }
            />
            <EndpointRow label={t('Status')} value={trackInfo?.hash || selectedTrack?.metadataRef ? t('In the catalog') : t('Being prepared')} />
          </div>
          <button className='secondary-action' type='button' onClick={onNavigateToListen}>
            {t('Browse music')}
          </button>
        </div>
      </div>

      {!accessGateOpen && qrProjectorDialog}
      {!accessGateOpen && detailsTrack && !roomId && (
        <ReleaseDetailsDialog
          track={detailsTrack}
          ownRelease={catalog.artistReleaseIds.has(detailsTrack.id)}
          termsKnown={terms[detailsTrack.id]?.status === 'known'}
          nativePaymentSymbol={nativePaymentAsset.symbol}
          onClose={() => setDetailsId(null)}
          onOpenArtist={() => onOpenArtist(detailsTrack.artist, detailsTrack.id)}
        />
      )}
      {!accessGateOpen && roomDetailsOpen && roomDetailsTrack && roomId && (
        <ReleaseDetailsDialog
          track={roomDetailsTrack}
          ownRelease={Boolean(roomDetailsId && catalog.artistReleaseIds.has(roomDetailsId))}
          termsKnown={Boolean(roomDetailsId && terms[roomDetailsId]?.status === 'known')}
          roomContext
          nativePaymentSymbol={nativePaymentAsset.symbol}
          onClose={() => setRoomDetailsOpen(false)}
          onOpenArtist={() => {
            setRoomDetailsOpen(false);
            onOpenArtist(roomDetailsTrack.artist, roomDetailsId);
          }}
        />
      )}
      {!accessGateOpen && shareOpen && roomId && sessionLink && (
        <RoomShareDialog
          roomId={roomId}
          link={sessionLink}
          status={sessionStatus}
          onCopy={onCopySessionLink}
          onShare={() => void session.shareSessionLink()}
          onProject={
            mode === 'host'
              ? () => {
                  setShareOpen(false);
                  setIsQrProjectorOpen(true);
                }
              : undefined
          }
          onClose={() => setShareOpen(false)}
        />
      )}
      {!accessGateOpen && queueOpen && !roomId && <PlayerQueueDialog onClose={() => setQueueOpen(false)} />}
      {roomId && <RoomQueueDialog key={roomId} open={queueOpen && !accessGateOpen} onClose={() => setQueueOpen(false)} />}
    </section>
  );
}
