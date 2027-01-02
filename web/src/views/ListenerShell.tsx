import { listeningRelease, withRoomCredit } from '../features/player/playbackPresentation';
import { useAppCopy } from '../i18n/app';
import { listeningTerms } from '../features/catalog/listeningTerms';
import { DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET } from '../features/payments/paymentModel';
import { pilotEnabled } from '../features/artist-month/pilot';
import { TrackOptionsDialog } from '../components/TrackOptionsDialog';
import { DiscoverySearch, useDiscoverySearch } from '../components/DiscoverySearch';
import { roomPreparationFailureCopy } from '../features/player/roomPreparationFailure';
import { isLocalCatalogTrack } from '../features/catalog/trackModel';
import { isManagedAudioUrl } from '../features/catalog/streamingMediaSource';
import { lagonEnabled } from '../app/lagon';
import { liveRoomSummaries } from '../features/rooms/roomDiscoveryPresentation';
import { useRoomDiscovery } from '../features/rooms/useRoomDiscovery';
import { useRoomArrival } from '../features/rooms/useRoomArrival';
import { useRoomViewport } from '../features/rooms/useRoomViewport';
// Listener shell - the full listener-facing render tree (top bar, nav rail,
// page views, player dock, room modals) plus the listener-only UI state and
// handlers. It is self-contained: everything it needs comes from the provider
// stack, so App.tsx renders it with no props. The artist portal is the other
// shell (see ArtistPortalView); App switches between the two.

import { Link as LinkIcon, Plus, Search } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { emptyCatalogJourney } from '../components/CatalogBrowser';
import { AuraBackground } from '../components/AuraBackground';
import { PlayerDockSurface } from '../components/PlayerDockSurface';
import { CreateRoomModal } from '../components/CreateRoomModal';
import type { RoomVisibilityChoice } from '../components/NearbyVisibility';
import { JoinRoomModal } from '../components/JoinRoomModal';
import { RoomSwitchDialog, type RoomSwitch } from '../components/RoomSwitchDialog';
import { RoomReleaseDialog } from '../components/RoomReleaseDialog';
import { TopBar } from '../components/TopBar';
import { AccountWalletModal } from '../components/AccountWalletModal';
import { TransactionModal } from '../components/TransactionModal';
import { ToastRegion } from '../components/ToastRegion';
import { BottomNav, DesktopNav } from '../components/PrimaryNav';

import { ListenView } from './ListenView';
import { PlayerView } from './PlayerView';
import { RoomsView } from './RoomsView';
import { YouView } from './YouView';
import { ArtistProfileView } from './ArtistProfileView';

import { useCatalogContext, useSessionContext, useNavigation, useWalletContext, useUiFeedback, useReleaseForm, useArtistStudio } from '../app/providers';
import { useLibraryPlayback } from '../app/providers/LibraryPlayback';
import { NAV_ITEMS } from '../app/navigation';
import { catalogTrackToTrackInfo, isTrackManagedByArtist } from '../features/catalog/trackModel';
import { getStoredDisplayName, isChosenDisplayName } from '../features/identity/walletIdentity';
import { isProductionReadinessPanelEnabled } from '../features/observability/productionReadiness';
import { RoomSoundProbe } from '../features/observability/RoomSoundProbe';
import { requiresExplicitProductRoomEntry, resolveProductHostConfig } from '../features/productHost/productHost';
import { resolveRuntimeAdapterConfig } from '../features/runtime/runtimeAdapterConfig';
import { getInitialRoomInvitation, roomInvitationCode } from '../features/rooms/roomInvitation';
import { roomHostDisplayName, roomPresenceCount } from '../features/rooms/roomState';
import { resolveRoomEntryState } from '../features/rooms/roomEntryState';
import { getStoredArtistName } from '../hooks/useArtistConsole';
import { normalizeRoomCode } from '../shared/utils/format';
import type { CatalogTrack, View } from '../shared/types';

const productHostConfig = resolveProductHostConfig(import.meta.env);
const runtimeAdapterConfig = resolveRuntimeAdapterConfig(import.meta.env);
const apiConfigured = Boolean((import.meta.env.VITE_DOTIFY_API_URL as string | undefined)?.trim());

const FirstSoundMarker = lazy(() => import('../components/FirstSoundMarker'));

export function ListenerShell() {
  const t = useAppCopy();
  const catalog = useCatalogContext();
  const session = useSessionContext();
  const { playback, openTrack, prepareLocalStream, requestRoomExit, exitConfirmedRoomForSwitch } = useLibraryPlayback();
  const {
    activeView,
    publicArtistName,
    artistTrackId,
    setPublicArtistName,
    openArtistProfile,
    closeArtistProfile,
    artistReturnLabel,
    navigateToView,
    clearRoomLink,
    openArtistStudio
  } = useNavigation();
  const { walletState, activeEvmAddress, activeIdentityAddress, listenerEvmAddress, ethRpcUrl, expectedChainId, productHostMode, productHostStatus } =
    useWalletContext();
  const [pendingJoin, setPendingJoin] = useState<{ to: string; alias: string; identity: typeof activeIdentityAddress } | null>(null);
  const [joinRoomOpen, setJoinRoomOpen] = useState(false);
  const href = window.location.href;
  const { kind: invitationKind, code: initialRoomCode } = useMemo(() => getInitialRoomInvitation(href), [href]);
  const search = useDiscoverySearch(lagonEnabled && !publicArtistName && (activeView === 'listen' || activeView === 'rooms'));
  // Worldwide needs no location. Only the Room radar may start or renew
  // a Nearby scan. An invitation can open Rooms behind the entry dialog
  // without the listener choosing to search their surroundings.
  const discoveryEnabled = lagonEnabled || activeView === 'rooms' || (!session.roomId && !pendingJoin && session.sessionAction !== 'joining');
  const reviewingInvitation = !session.roomId && invitationKind !== 'none';
  const discovery = useRoomDiscovery(session.socketRef.current, discoveryEnabled, activeView !== 'rooms' || !!publicArtistName || reviewingInvitation);
  const liveRooms = liveRoomSummaries(discovery.rooms.filter(room => room.roomId !== session.roomId));
  const [switchRoom, setSwitchRoom] = useState<(RoomSwitch & { identity: typeof activeIdentityAddress }) | null>(null);

  const featured = liveRooms.find(room => !room.unavailable);
  const { openWalletModal, pushNotice } = useUiFeedback();
  const { artistName } = useReleaseForm();
  const { artistConsole } = useArtistStudio();

  const catalogJourney = useRef(emptyCatalogJourney());
  const [createRoomOpen, setCreateRoomOpen] = useState(false);
  const [pendingArtistTrack, setPendingArtistTrack] = useState<CatalogTrack | null>(null);
  const promptedInitialRoomRef = useRef(false);
  const [optionsId, setOptionsId] = useState<string | null>(null);
  const options = optionsId ? catalog.catalogTracks.find(track => track.id === optionsId) : undefined;
  // A removed release must not reopen an old sheet if it reappears later.
  if (optionsId !== null && !options) setOptionsId(null);
  const showOptions = useCallback((track: CatalogTrack) => setOptionsId(track.id), []);
  const [inspectedRoomId, setInspectedRoomId] = useState<string | null>(null);
  const inspectedRoomTrack = inspectedRoomId ? catalog.catalogTracks.find(track => track.id === inspectedRoomId) : undefined;
  if (inspectedRoomId !== null && !inspectedRoomTrack) setInspectedRoomId(null);
  const pendingSoloTrackRef = useRef<CatalogTrack | null>(null);

  const selectedTrack = catalog.catalogTracks.find(track => track.id === catalog.selectedTrackId);
  const artistTracks = catalog.allCatalogTracks.filter(track => isTrackManagedByArtist(track, activeEvmAddress, artistName));
  const roomId = session.roomId;
  const invitationError = !roomId && (invitationKind === 'invalid' || invitationKind === 'multiple') ? invitationKind : undefined;
  const targetRoomCode = !roomId && initialRoomCode ? initialRoomCode : joinRoomOpen && roomInvitationCode(session.joinCode, Boolean(roomId));
  const thresholdRoom = session.openRooms.find(room => room.roomId === targetRoomCode);
  const explicitProductRoomEntry = requiresExplicitProductRoomEntry();
  const thresholdState = resolveRoomEntryState({
    initialRoomCode,
    joinedRoomId: roomId,
    openRooms: session.openRooms,
    socketStatus: session.socketStatus,
    isRefreshingRooms: session.isRefreshingRooms
  });
  const isRoomGuest = session.mode === 'listener' && Boolean(roomId);
  const soloTrackHash = playback.transport.playing && !roomId ? (selectedTrack?.hash ?? null) : null;
  const showProductionReadinessPanel =
    isProductionReadinessPanelEnabled({ VITE_DOTIFY_DEBUG_PANEL: import.meta.env.VITE_DOTIFY_DEBUG_PANEL }) ||
    (import.meta.env.VITE_E2E_READINESS_PANEL === 'true' && new URLSearchParams(window.location.search).get('e2eReadiness') === 'true');
  const connectedWallet = walletState.status === 'connected' ? walletState.wallet : null;
  const nativePaymentSymbol = catalog.nativeRuntimePaymentAsset.symbol;
  const verifiedSymbol = catalog.nativeRuntimePaymentAsset === DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET ? '' : nativePaymentSymbol;
  const { catalogTracks, catalogAccessByTrackId, catalogPaidAccessByTrackId, artistReleaseIds, freshTerms } = catalog;
  const roomTrack = useMemo(() => {
    const track = isRoomGuest ? listeningRelease('listener', roomId, catalog.trackInfo, undefined, catalog.allCatalogTracks).currentTrack : catalog.trackInfo;
    return withRoomCredit(track, session.roomArtist);
  }, [isRoomGuest, roomId, catalog.trackInfo, catalog.allCatalogTracks, session.roomArtist]);
  const terms = useMemo(
    () =>
      Object.fromEntries(
        catalogTracks.map(track => [
          track.id,
          listeningTerms(
            track,
            catalogAccessByTrackId,
            verifiedSymbol,
            freshTerms === true || freshTerms.has(track.id),
            isRoomGuest,
            catalogPaidAccessByTrackId[track.id],
            artistReleaseIds.has(track.id)
          )
        ])
      ),
    [catalogTracks, catalogAccessByTrackId, catalogPaidAccessByTrackId, artistReleaseIds, verifiedSymbol, freshTerms, isRoomGuest]
  );

  useEffect(() => {
    session.setSoloListeningTrack(soloTrackHash);
    // The session facade owns reconnect replay for this ephemeral declaration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soloTrackHash]);

  useEffect(
    () => () => {
      session.setSoloListeningTrack(null);
    },
    // Unmount cleanup only; the current declaration is updated above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // `Now` and room share links need real live metadata before the person takes
  // an action. Connecting here is read-only: it lists public room summaries and
  // never touches a wallet, key route, or protected source.
  useEffect(() => {
    // SessionProvider owns remembered-name auto-join. Let that connection win
    // on share links instead of racing it with a second discovery request
    // during React StrictMode's mount replay.
    if (!explicitProductRoomEntry && invitationKind === 'hash' && getStoredDisplayName(activeIdentityAddress)) return;
    session.requestOpenRooms(true);
    // The session facade owns socket lifecycle; this initial discovery should
    // run once per mounted listener shell, not whenever the facade object moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (promptedInitialRoomRef.current || invitationKind === 'none' || roomId) return;
    const rememberedName = getStoredDisplayName(activeIdentityAddress);
    if (rememberedName && !explicitProductRoomEntry && invitationKind === 'hash') return;
    promptedInitialRoomRef.current = true;
    setJoinRoomOpen(true);
  }, [activeIdentityAddress, explicitProductRoomEntry, invitationKind, roomId]);

  const handlePlayTrack = useCallback(
    (track: CatalogTrack) => {
      setPublicArtistName(null);
      openTrack(track);
    },
    [setPublicArtistName, openTrack]
  );

  const inspectRelease = useCallback(
    (track: CatalogTrack) => {
      if (isRoomGuest) setInspectedRoomId(track.id);
      else showOptions(track);
    },
    [isRoomGuest, showOptions]
  );

  // Selecting a first release may use the existing idle player. Discovery
  // must never retire an active or paused source just to explain a lock.
  const listening = Boolean(catalog.audioSource || catalog.trackSelectionPending || catalog.audioSourcePending);
  const handleInspectTrack = useCallback(
    (track: CatalogTrack) => {
      const action = terms[track.id];
      if (!action) return;
      if (isRoomGuest || (lagonEnabled && (roomId || (!action.canPlay && (action.status !== 'known' || listening))))) inspectRelease(track);
      else openTrack(track);
    },
    [isRoomGuest, roomId, terms, listening, inspectRelease, openTrack]
  );

  useEffect(() => {
    if (!isRoomGuest) setInspectedRoomId(null);
  }, [isRoomGuest]);

  // Wait for room cleanup to restore local transport before consuming an
  // explicit leave-and-open choice. Browsing alone never selects a source.
  useEffect(() => {
    const pendingTrack = pendingSoloTrackRef.current;
    if (!pendingTrack || roomId || session.mode !== 'host') return;
    // Consume before catalog/navigation updates can trigger another render.
    pendingSoloTrackRef.current = null;
    handlePlayTrack(pendingTrack);
  }, [roomId, session.mode, handlePlayTrack]);

  // Opens the room after the user has confirmed their display name in the modal.
  // Access model v2: rooms always carry the full track; a host who cannot play
  // the chosen track opens the room without a stream and sees the access gate.
  async function executeArtistRoom(
    track: CatalogTrack,
    visibility: RoomVisibilityChoice,
    profile: import('../components/RoomProfileFields').RoomProfile,
    displayName: string
  ) {
    const creationSignal = session.beginRoomCreation();
    const onCreated =
      visibility.visibleNearby || visibility.worldwide
        ? (roomId: string) => {
            session.enableNearbyForRoom(roomId, visibility.radiusKm, visibility.worldwide);
          }
        : undefined;
    const trackInfo = catalogTrackToTrackInfo(track);
    const source = catalog.currentRoomSource(track);
    // Only an unprotected local source can go straight to capture. A solo
    // grant never authorizes sharing, even for an already-playing Blob.
    if (!pilotEnabled && source && !track.encrypted && isLocalCatalogTrack(track) && !isManagedAudioUrl(source)) {
      prepareLocalStream();
      session.createSession(trackInfo, 'full', undefined, { audioSourceHint: source, onCreated, creationSignal, profile, displayName });
      return;
    }

    // Sharing the current track changes its audience, not its playback intent.
    // Only choosing a different/unloaded track starts a new listening action.
    // A Pause before or during preparation must survive the Room handoff.
    if (!source && (track.id !== catalog.selectedTrackId || !catalog.audioSource)) playback.requestAutoplay();
    let mediaDeadlineMs: number | undefined;
    if (isManagedAudioUrl(source)) {
      try {
        mediaDeadlineMs = await catalog.prepareCurrentTrackForRoom(track, creationSignal);
      } catch (error) {
        if (!creationSignal.aborted && !(error instanceof Error && error.name === 'AbortError'))
          pushNotice({
            tone: 'info',
            ...roomPreparationFailureCopy(error)
          });
        if (!creationSignal.aborted) session.cancelRoomCreation();
        return;
      }
      if (creationSignal.aborted) return;
    }

    const selection = await catalog
      .openTrack(track, undefined, undefined, undefined, true, {
        forRoomCapture: true,
        preserveCurrentPosition: Boolean(source),
        currentAudience: () => !creationSignal.aborted,
        mediaDeadlineMs
      })
      .catch(() => null);
    if (creationSignal.aborted) return;
    // A failed/cancelled source is not a prepared room. Preserve access-gated
    // room creation, but do not publish a silent room after a transport failure.
    if (!selection || selection.preparationFailed) {
      session.cancelRoomCreation();
      return;
    }
    session.createSession(trackInfo, 'full', undefined, { audioSourceHint: selection?.audioSource ?? null, onCreated, creationSignal, profile, displayName });
  }

  function showCreateRoom(track?: CatalogTrack) {
    if (session.roomId) {
      navigateToView('player');
      return;
    }
    session.cancelRoomCreation();
    setPendingArtistTrack(track ?? null);
    setCreateRoomOpen(true);
  }

  function showJoinRoom() {
    session.cancelRoomCreation();
    session.setJoinCode('');
    setJoinRoomOpen(true);
  }

  // Entry point from artist profile / room cards - opens CreateRoomModal so the
  // host can set their display name before the room is created.
  function handleOpenArtistRoom(track: CatalogTrack) {
    setPublicArtistName(null);
    showCreateRoom(track);
  }

  function handleJoinRoomFromProfile(roomId: string) {
    setPublicArtistName(null);
    handleJoinRoomRequest(roomId);
  }

  function handleJoinRoomRequest(code: string, byLink = false, submittedName?: string) {
    const roomId = normalizeRoomCode(code);
    if (!roomId) return;
    if (session.roomId && roomId !== session.roomId) {
      setSwitchRoom({
        from: session.roomId,
        to: roomId,
        byLink,
        identity: activeIdentityAddress,
        alias: submittedName ?? getStoredDisplayName(activeIdentityAddress) ?? (isChosenDisplayName(session.displayName) ? session.displayName : '')
      });
      return;
    }
    session.cancelRoomCreation();
    if (roomId === session.roomId) {
      navigateToView('player');
      return;
    }
    session.setJoinCode(roomId);
    const displayName = submittedName ?? session.displayName;
    if (isChosenDisplayName(displayName)) {
      session.joinRoom(roomId, { displayName });
      return;
    }

    setJoinRoomOpen(true);
  }

  // Wait for the old peers and host transport to detach before joining.
  useEffect(() => {
    if (switchRoom && (switchRoom.from !== roomId || switchRoom.identity !== activeIdentityAddress)) setSwitchRoom(null);
    if (!pendingJoin || roomId || session.mode !== 'host') return;
    setPendingJoin(null);
    session.setJoinCode(pendingJoin.to);
    if (pendingJoin.identity !== activeIdentityAddress || !pendingJoin.alias) {
      setJoinRoomOpen(true);
      return;
    }
    session.joinRoom(pendingJoin.to, { displayName: pendingJoin.alias });
  }, [activeIdentityAddress, pendingJoin, roomId, session, switchRoom]);

  // Shared navigation model: rendered as a bottom tab bar on mobile and a
  // collapsible left rail on desktop.
  function handleNavSelect(view: View) {
    // Stop a pending invitation from remaining one Back away when the person
    // uses the navigation bar instead of the player's close button.
    const cancellingInvitation = reviewingInvitation && session.sessionAction === 'joining';
    navigateToView(view, cancellingInvitation ? { replace: true, clearRoomLink: true } : undefined);
    if (view === 'rooms') session.requestOpenRooms(true);
  }
  const navItems = NAV_ITEMS.map(item => ({ ...item, label: t.known(item.label), onSelect: () => handleNavSelect(item.view) }));
  const roomFocused = activeView === 'player' && Boolean(session.roomId) && !publicArtistName;
  const roomShellRef = useRoomViewport(roomFocused);
  useRoomArrival(roomShellRef, lagonEnabled && roomFocused, session);

  return (
    <div className='app-shell' ref={roomShellRef} data-room-focus={roomFocused} data-player-focus={activeView === 'player' && !roomId && !publicArtistName}>
      {pilotEnabled && <p className='sr-only'>{t('Rehearsal only. Manage simulated funds under You.')}</p>}
      {showProductionReadinessPanel && <RoomSoundProbe remote={session.remoteAudioRef} />}
      <AuraBackground />
      <a className='skip-link' href='#main-content'>
        {t('Skip to content')}
      </a>
      <TopBar brandHref='#main-content' brandAriaLabel={t('Dotify home')} onBrandClick={() => handleNavSelect('listen')} navAriaLabel={t('Primary navigation')}>
        <DesktopNav items={navItems} activeView={activeView} />
        {lagonEnabled && !publicArtistName && (activeView === 'listen' || activeView === 'rooms') && (
          <div className='lagon-shortcuts'>
            <button type='button' aria-label={t('Search music')} aria-keyshortcuts='/' onClick={() => search.setOpen(true)}>
              <Search size={18} aria-hidden='true' />
              <span>{t('Search')}</span>
            </button>
            {activeView === 'listen' && featured && !roomId && (
              <button type='button' aria-label={t('Open a room')} onClick={() => showCreateRoom()} disabled={session.sessionAction !== 'idle'}>
                <Plus size={18} aria-hidden='true' />
                <span>{t('Open a room')}</span>
              </button>
            )}
          </div>
        )}
      </TopBar>
      {search.open && (
        <DiscoverySearch
          rooms={liveRooms}
          tracks={catalog.catalogTracks}
          terms={terms}
          onJoin={handleJoinRoomRequest}
          onTrack={showOptions}
          onArtist={openArtistProfile}
          onClose={() => search.setOpen(false)}
        />
      )}

      {options && (
        <TrackOptionsDialog
          key={options.id}
          track={options}
          catalog={catalog.catalogTracks}
          rooms={liveRooms}
          guest={isRoomGuest}
          inRoom={!!roomId}
          terms={terms[options.id]}
          listening={listening}
          onRefresh={() => catalog.inspectTerms(options)}
          symbol={nativePaymentSymbol}
          onClose={() => setOptionsId(null)}
          onListen={() => {
            setOptionsId(null);
            if (isRoomGuest) setInspectedRoomId(options.id);
            else handlePlayTrack(options);
          }}
          onRoom={() => {
            setOptionsId(null);
            handleOpenArtistRoom(options);
          }}
          onJoin={id => {
            setOptionsId(null);
            handleJoinRoomFromProfile(id);
          }}
        />
      )}
      {inspectedRoomTrack && isRoomGuest && (
        <RoomReleaseDialog
          track={inspectedRoomTrack}
          hostName={roomHostDisplayName(session.hostName)}
          terms={terms[inspectedRoomTrack.id]}
          onClose={() => setInspectedRoomId(null)}
          onLeaveAndOpen={() => {
            setInspectedRoomId(null);
            requestRoomExit({
              onConfirm: () => {
                pendingSoloTrackRef.current = inspectedRoomTrack;
              }
            });
          }}
        />
      )}
      {switchRoom && switchRoom.from === roomId && switchRoom.identity === activeIdentityAddress && (
        <RoomSwitchDialog
          choice={switchRoom}
          rooms={liveRooms}
          hosting={!isRoomGuest}
          busy={session.sessionAction !== 'idle' || session.socketStatus !== 'online'}
          onCancel={() => setSwitchRoom(null)}
          onConfirm={() => {
            setPendingJoin({ to: switchRoom.to, alias: switchRoom.alias, identity: activeIdentityAddress });
            setSwitchRoom(null);
            exitConfirmedRoomForSwitch();
          }}
        />
      )}
      <AccountWalletModal />

      <div className='app-content'>
        <main className={`content content-${activeView}`} id='main-content'>
          {publicArtistName ? (
            <ArtistProfileView
              key={artistTrackId ?? publicArtistName}
              socketStatus={session.socketStatus}
              artistName={publicArtistName}
              artistTrackId={artistTrackId}
              catalogTracks={catalog.catalogTracks}
              allCatalogTracks={catalog.allCatalogTracks}
              openRooms={liveRooms}
              terms={terms}
              nativePaymentSymbol={nativePaymentSymbol}
              onBack={closeArtistProfile}
              backLabel={artistReturnLabel}
              roomHost={isRoomGuest ? roomHostDisplayName(session.hostName) : null}
              onOpenTrack={pilotEnabled ? handleInspectTrack : inspectRelease}
              onPlayTrack={handlePlayTrack}
              onTrackIntent={catalog.prefetchTrackAudio}
              inRoom={!!roomId}
              onOpenArtistRoom={handleOpenArtistRoom}
              onJoinRoom={handleJoinRoomFromProfile}
            />
          ) : (
            <>
              {activeView === 'listen' && (
                <ListenView
                  onOptions={showOptions}
                  currentRoom={
                    roomId
                      ? {
                          id: roomId,
                          track: roomTrack,
                          host: roomHostDisplayName(session.hostName || (isRoomGuest ? '' : session.displayName)),
                          listing: discovery.rooms.find(room => room.roomId === roomId),
                          artistPresent: !!session.roomArtist,
                          hosting: !isRoomGuest,
                          people:
                            session.socketStatus === 'online' && session.sessionStatus !== 'Host reconnecting'
                              ? roomPresenceCount(session.listenerCount, true)
                              : null
                        }
                      : undefined
                  }
                  onJoinByLink={showJoinRoom}
                  joining={session.sessionAction === 'joining'}
                  recentTrackIds={playback.recentTrackIds}
                  onClearRecent={playback.clearRecentPlays}
                  catalogTracks={catalog.catalogTracks}
                  catalogStatus={catalog.catalogStatus}
                  openRooms={liveRooms}
                  journey={catalogJourney}
                  selectedTrackId={catalog.trackInfo ? catalog.selectedTrackId : ''}
                  terms={terms}
                  nativePaymentSymbol={nativePaymentSymbol}
                  onOpenTrack={handleInspectTrack}
                  onPlayTrack={handlePlayTrack}
                  onTrackIntent={catalog.prefetchTrackAudio}
                  roomGuest={isRoomGuest}
                  onOpenArtist={openArtistProfile}
                  onJoinRoom={handleJoinRoomRequest}
                  onBrowseRooms={() => handleNavSelect('rooms')}
                  onStartRoom={showCreateRoom}
                />
              )}

              {activeView === 'player' && <PlayerView terms={terms} onShowCreateModal={() => showCreateRoom()} onShowJoinModal={showJoinRoom} />}

              {activeView === 'rooms' && (
                <RoomsView
                  discovery={discovery}
                  joinCode={session.joinCode}
                  sessionAction={session.sessionAction}
                  onSetJoinCode={session.setJoinCode}
                  onJoinRoom={handleJoinRoomRequest}
                  onJoinSession={code => handleJoinRoomRequest(code, true)}
                  onStartRoom={() => showCreateRoom()}
                  inRoom={!!session.roomId}
                  ownRoomId={session.mode === 'host' ? session.roomId : undefined}
                  currentRoomId={session.roomId || undefined}
                  onOpenOwnRoom={() => navigateToView('player')}
                />
              )}

              {activeView === 'you' && (
                <YouView
                  onFavorites={() => {
                    catalogJourney.current = { ...emptyCatalogJourney(), showAll: true, favorites: true, focusLibrary: true };
                    navigateToView('listen');
                  }}
                  walletState={walletState}
                  artistName={artistName || getStoredArtistName(activeEvmAddress) || t('Your artist space')}
                  artistRuntimeAddress={artistConsole.artistRuntimeAddress}
                  artistReleaseCount={artistTracks.length}
                  onInspectTrack={inspectRelease}
                  productionReadiness={
                    showProductionReadinessPanel
                      ? {
                          catalogTracks: catalog.catalogTracks,
                          catalogStatus: catalog.catalogStatus,
                          ethRpcUrl,
                          expectedChainId,
                          walletChainId: connectedWallet?.chainId,
                          firstSoundEvidence: {
                            buildSha: (import.meta.env.VITE_DOTIFY_BUILD_SHA as string | undefined) ?? null,
                            buildConfigDigest: (import.meta.env.VITE_DOTIFY_BUILD_CONFIG_DIGEST as string | undefined) ?? null,
                            buildClean: import.meta.env.VITE_DOTIFY_BUILD_CLEAN === 'true',
                            productAppVersion: (import.meta.env.VITE_DOTIFY_PRODUCT_APP_VERSION as string | undefined) ?? null
                          },
                          productCdmHostSmoke: {
                            buildSha: (import.meta.env.VITE_DOTIFY_BUILD_SHA as string | undefined) ?? null,
                            productAppVersion: (import.meta.env.VITE_DOTIFY_PRODUCT_APP_VERSION as string | undefined) ?? null,
                            deployedCid: null,
                            productId: productHostConfig.productId,
                            publicAppUrl: (import.meta.env.VITE_PUBLIC_APP_URL as string | undefined) ?? null,
                            cdmRegistry: (import.meta.env.VITE_DOTIFY_CDM_REGISTRY as string | undefined) ?? null,
                            productHostMode,
                            productHostStatus,
                            runtimeAdapterKind: runtimeAdapterConfig.kind,
                            walletMethod: connectedWallet?.method ?? null,
                            listenerAddress: listenerEvmAddress,
                            substrateAddress: connectedWallet?.substrateAddress ?? null,
                            productPublicKey:
                              connectedWallet?.keyRequestSigner && 'productPublicKey' in connectedWallet.keyRequestSigner
                                ? connectedWallet.keyRequestSigner.productPublicKey
                                : null,
                            expectedChainId,
                            apiConfigured
                          },
                          productRoomSmoke: {
                            liveGuest: session.liveGuest,
                            buildSha: (import.meta.env.VITE_DOTIFY_BUILD_SHA as string | undefined) ?? null,
                            productAppVersion: (import.meta.env.VITE_DOTIFY_PRODUCT_APP_VERSION as string | undefined) ?? null,
                            productId: productHostConfig.productId,
                            publicAppUrl: (import.meta.env.VITE_PUBLIC_APP_URL as string | undefined) ?? null,
                            productHostStatus,
                            hostOrigin:
                              window.location.origin !== 'null'
                                ? window.location.origin
                                : `${window.location.protocol}//${window.location.host || productHostConfig.productId}`,
                            mode: session.mode,
                            roomId: session.roomId,
                            sessionLink: session.sessionLink,
                            listenerCount: session.listenerCount,
                            localStreamReady: session.localStreamReady
                          }
                        }
                      : null
                  }
                  onOpenArtistStudio={openArtistStudio}
                  onShowWalletModal={() => openWalletModal('account')}
                />
              )}
            </>
          )}

          {!lagonEnabled && session.sessionLink && (
            <button hidden={roomFocused} className='floating-link' type='button' aria-label={t('Return to your room')} onClick={() => navigateToView('player')}>
              <LinkIcon size={15} />
              {session.roomId}
            </button>
          )}

          <TransactionModal />
          <ToastRegion />
        </main>
      </div>

      <PlayerDockSurface onStartRoom={() => showCreateRoom()} />
      {showProductionReadinessPanel && activeView !== 'you' && (
        <Suspense fallback={null}>
          <FirstSoundMarker />
        </Suspense>
      )}

      {createRoomOpen && (
        <CreateRoomModal
          key={`create-${activeIdentityAddress ?? 'guest'}`}
          tracks={catalog.catalogTracks}
          initialTrack={pendingArtistTrack ?? selectedTrack ?? catalog.catalogTracks[0]}
          displayName={session.displayName}
          onTrackIntent={catalog.prefetchTrackAudio}
          onClose={() => {
            setCreateRoomOpen(false);
            setPendingArtistTrack(null);
          }}
          onOpenRoom={(track, visibility, profile, displayName) => {
            setCreateRoomOpen(false);
            setPendingArtistTrack(null);
            void executeArtistRoom(track, visibility, profile, displayName);
          }}
        />
      )}

      {joinRoomOpen && (
        <JoinRoomModal
          key={`join-${activeIdentityAddress ?? 'guest'}`}
          displayName={session.displayName}
          joinCode={!roomId && initialRoomCode ? initialRoomCode : session.joinCode}
          invitationError={invitationError}
          room={thresholdRoom}
          inRoom={Boolean(roomId)}
          thresholdState={thresholdState}
          sessionAction={session.sessionAction}
          onSetJoinCode={session.setJoinCode}
          onJoin={(code, displayName) => {
            setJoinRoomOpen(false);
            if (invitationError) clearRoomLink();
            handleJoinRoomRequest(code, true, displayName);
          }}
          onRetry={() => session.requestOpenRooms(true)}
          onClose={() => {
            setJoinRoomOpen(false);
            if (!session.roomId && invitationKind !== 'none') navigateToView('listen', { replace: true, clearRoomLink: true });
          }}
        />
      )}

      <BottomNav items={navItems} activeView={activeView} />
    </div>
  );
}
