import { useStudioCopy } from '../../i18n/studioViews';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, BadgeCheck, Headphones, Radio, Users, X } from 'lucide-react';
import { useSessionContext, useWalletContext, useCatalogContext, useNavigation } from '../../app/providers';
import { Dialog } from '../../components/Dialog';
import { CoverImage } from '../../components/CoverImage';
import type { CatalogTrack, OpenRoom } from '../../shared/types';
import { artistLiveRooms, liveRoomState } from '../../features/artist-studio/liveRooms';
import { useArtistRoomActivity } from '../../features/artist-studio/useArtistRoomActivity';
import { artistVisitSession } from '../../features/artist-studio/artistVisitSession';
import { invalidRoomInvitation, roomInvitationCode } from '../../features/rooms/roomInvitation';

export function ArtistLiveRooms({ tracks, runtime }: { tracks: CatalogTrack[]; runtime: string | null }) {
  const t = useStudioCopy();
  const session = useSessionContext();
  const { navigateToView } = useNavigation();
  const wallet = useWalletContext();
  const catalog = useCatalogContext();
  const activity = useArtistRoomActivity(runtime);
  const [visit, setVisit] = useState<OpenRoom | null>(null);
  const [invitation, setInvitation] = useState('');
  const [invalidInvitation, setInvalidInvitation] = useState(false);
  const [invitedRoomId, setInvitedRoomId] = useState('');
  const [announce, setAnnounce] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(false);
  const attemptRef = useRef(0);
  const artistAccount = wallet.connectedWallet?.evmAddress;
  const artistSigner = wallet.connectedWallet?.keyRequestSigner;
  const walletMethod = wallet.connectedWallet?.method;
  useLayoutEffect(() => {
    attemptRef.current++;
    setJoining(false);
  }, [visit, invitedRoomId, artistAccount, artistSigner, walletMethod, wallet.expectedChainId, session.roomId, session.sessionAction]);
  useEffect(
    () => () => {
      attemptRef.current++;
    },
    []
  );
  const online = session.socketStatus === 'online';
  const live = online && catalog.catalogIsAuthoritative ? activity.snapshot : null;
  const rows = catalog.catalogIsAuthoritative ? artistLiveRooms(activity.snapshot?.rooms ?? [], tracks, runtime) : [];
  const currentVisit = rows.find(row => row.room.roomId === visit?.roomId);
  const targetRoomId = invitedRoomId || currentVisit?.room.roomId;
  function closeVisit() {
    setVisit(null);
    setInvitedRoomId('');
  }
  async function enter() {
    // A join leaves the old Room even when the new invitation fails.
    // Keep exits on the player, where the host can explicitly confirm them.
    if (session.roomId || session.sessionAction !== 'idle' || !targetRoomId || !online || !name.trim() || joining) return;
    const attempt = ++attemptRef.current;
    const identity = wallet.connectedWallet;
    setJoining(true);
    setError('');
    try {
      const token = announce
        ? await artistVisitSession({
            account: identity?.evmAddress,
            signer: identity?.keyRequestSigner,
            chainId: wallet.expectedChainId,
            getWalletClient: wallet.getActiveWalletClient
          })
        : '';
      if (attempt !== attemptRef.current) return;
      // A shared code is enough to attempt entry. The server checks the artist
      // against the room's actual track before admitting an announced visit.
      session.joinRoom(targetRoomId, { displayName: name.trim(), announceArtist: announce, artistToken: token || undefined });
      closeVisit();
    } catch (cause) {
      if (attempt === attemptRef.current) setError(cause instanceof Error ? cause.message : 'Could not verify your artist account. Try again.');
    } finally {
      if (attempt === attemptRef.current) setJoining(false);
    }
  }
  if (!runtime) return null;
  return (
    <section className='artist-live-panel' aria-labelledby='artist-live-title'>
      <div className='studio-section-head'>
        <div>
          <h2 id='artist-live-title'>
            <Radio size={18} aria-hidden='true' /> {t('Your music, live')}
          </h2>
        </div>
        {live && (
          <span className='artist-live-status' data-online={online}>
            {t('Live updates')}
          </span>
        )}
      </div>
      {live && (
        <>
          <div className='artist-live-metrics'>
            <p>
              <strong>{live.roomCount}</strong>
              <span>
                <Radio size={16} /> {t('rooms with your music')}
              </span>
            </p>
            <p>
              <strong>{live.connectedCount}</strong>
              <span>
                <Users size={16} /> {t('connected sessions')}
              </span>
            </p>
          </div>
          <p className='artist-live-explanation'>
            {t('Counts include hosts and listeners across all rooms. One person may connect more than once. Private rooms stay hidden.')}
          </p>
        </>
      )}
      {activity.message && <p role='status'>{t.known(activity.message)}</p>}
      {activity.needsSession && (
        <button type='button' className='secondary-action compact-action' disabled={activity.connecting} onClick={() => void activity.connect()}>
          {activity.connecting ? t('Verifying…') : t('Show live activity')}
        </button>
      )}
      <form
        className='room-action-form'
        onSubmit={event => {
          event.preventDefault();
          if (!online) return;
          const code = roomInvitationCode(invitation, Boolean(session.roomId));
          if (!code) {
            setInvalidInvitation(true);
            return;
          }
          setVisit(null);
          setInvitedRoomId(code);
          setAnnounce(false);
          setError('');
          setName(session.displayName === 'Listener' ? '' : session.displayName);
        }}
      >
        <label htmlFor='artist-room-invitation'>{t('Have a room invitation?')}</label>
        <div className='room-action-row'>
          <input
            id='artist-room-invitation'
            className='field room-action-field'
            value={invitation}
            onChange={event => {
              setInvalidInvitation(false);
              setInvitation(event.target.value);
            }}
            placeholder={t('Paste a room code or link')}
            aria-invalid={invalidInvitation}
            aria-describedby={invalidInvitation ? 'artist-room-invitation-error' : undefined}
            spellCheck={false}
            autoComplete='off'
          />
          <button className='secondary-action' type='submit' disabled={!online || !invitation.trim()}>
            {t('Join')}
          </button>
        </div>
        {invalidInvitation && (
          <p id='artist-room-invitation-error' role='alert'>
            {t.known(invalidRoomInvitation)}
          </p>
        )}
      </form>
      {!online ? (
        <p role='status'>{t('Live updates are unavailable. Reconnecting…')}</p>
      ) : !catalog.catalogIsAuthoritative ? (
        <p role='status'>{t('Checking which rooms are playing your releases…')}</p>
      ) : !live ? (
        activity.message ? null : (
          <p role='status'>{t('Checking live rooms…')}</p>
        )
      ) : !rows.length ? (
        <div className='artist-live-empty'>
          <Headphones size={22} />
          <p>{t('No public room with your music is open right now. You can still join a private room with an invitation.')}</p>
        </div>
      ) : (
        <div className='artist-live-rooms'>
          {rows.map(({ room, track }) => (
            <article className='artist-live-room' key={room.roomId}>
              <CoverImage src={track.imageRef} alt='' fallbackLabel={track.title} className='artist-live-cover' />
              <div>
                <strong>{track.title}</strong>
                <span>
                  {t('With')} {room.hostName}
                </span>
                <small>
                  {t.known(liveRoomState(room))} · {room.listenerCount + (room.hostConnected === false ? 0 : 1)} {t('connected')}
                </small>
              </div>
              <button
                type='button'
                className='secondary-action compact-action'
                disabled={room.isFull || room.hostConnected === false}
                onClick={() => {
                  setInvitedRoomId('');
                  setVisit(room);
                  setAnnounce(false);
                  setError('');
                  setName(session.displayName === 'Listener' ? '' : session.displayName);
                }}
              >
                {t('Join')} <ArrowUpRight size={16} />
              </button>
            </article>
          ))}
        </div>
      )}
      {(visit || invitedRoomId) && session.roomId && (
        <Dialog historyDismiss labelledBy='artist-room-active-title' describedBy='artist-room-active-help' size='compact' onClose={closeVisit}>
          <div className='modal-copy'>
            <h2 id='artist-room-active-title'>{targetRoomId === session.roomId ? t('You’re already in this room') : t('Your room is still open')}</h2>
            <p id='artist-room-active-help'>
              {targetRoomId === session.roomId
                ? t('Return to the player to continue listening.')
                : session.mode === 'host'
                  ? t('To visit another room, close yours in the player first. Closing ends the room for everyone.')
                  : t('To visit another room, leave your current one in the player first. Everyone else can keep listening.')}
            </p>
          </div>
          <div className='modal-actions'>
            <button type='button' className='secondary-action' onClick={closeVisit}>
              {t('Stay in Studio')}
            </button>
            <button type='button' className='primary-action' onClick={() => navigateToView('player')}>
              {t('Return to my room')}
            </button>
          </div>
        </Dialog>
      )}
      {(visit || invitedRoomId) && !session.roomId && (
        <Dialog historyDismiss labelledBy='artist-visit-title' size='compact' onClose={closeVisit}>
          <div className='modal-header'>
            <h2 id='artist-visit-title'>{t('Drop into the room')}</h2>
            <button type='button' className='modal-close' aria-label={t('Close artist visit')} onClick={closeVisit}>
              <X size={18} />
            </button>
          </div>
          <p>
            {currentVisit
              ? t('{title} · with {host}', { title: currentVisit.track.title, host: currentVisit.room.hostName })
              : invitedRoomId
                ? t('Room {room}. An announced visit is verified against the music playing there.', { room: invitedRoomId })
                : t('This room is no longer playing one of your releases.')}
          </p>
          <label className='artist-visit-name'>
            {t('Your name or nickname')}
            <input className='field' disabled={joining} value={name} onChange={event => setName(event.target.value)} maxLength={32} autoComplete='off' />
          </label>
          <label className='artist-visit-consent'>
            <input
              type='checkbox'
              checked={announce}
              disabled={joining}
              onChange={event => {
                setAnnounce(event.target.checked);
                setError('');
              }}
            />
            <span>
              <strong>
                <BadgeCheck size={16} /> {t('Announce my presence as the artist')}
              </strong>
              <small>
                {announce
                  ? t('The room will see a verified artist welcome and an artist badge on your messages. Your departure will also be announced.')
                  : t('Join with your nickname. People in the room will see you as a listener.')}
              </small>
            </span>
          </label>
          {error && <p role='alert'>{t.known(error)}</p>}
          <button
            type='button'
            className='primary-action'
            disabled={
              joining ||
              session.sessionAction !== 'idle' ||
              !name.trim() ||
              !online ||
              !targetRoomId ||
              currentVisit?.room.isFull ||
              currentVisit?.room.hostConnected === false
            }
            onClick={enter}
          >
            {joining ? t('Verifying your artist account…') : t('Join')}
          </button>
        </Dialog>
      )}
    </section>
  );
}
