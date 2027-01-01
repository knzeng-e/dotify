// ── Create / share a room ─────────────────────────────────────────────────────
// "As easy as sharing a link." A thin, honest wrapper over the existing
// createSession flow: pick what is playing, name yourself, open the room. The
// shareable link is shown as pending until the server assigns a room code (no
// fabricated URL); the room header then exposes the real Copy link.

import { useConversationCopy } from '../i18n/conversation';
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { RoomProfileFields, type RoomProfile } from './RoomProfileFields';
import { CoverImage } from './CoverImage';
import { ListeningSheet } from './ListeningSheet';
import { roomHostDisplayName } from '../features/rooms/roomState';
import type { CatalogTrack } from '../shared/types';
import { useUiFeedback, useWalletContext } from '../app/providers';
import { useNavigation } from '../app/providers/NavigationProvider';
import { NearbyVisibility, type RoomVisibilityChoice } from './NearbyVisibility';
import { roomExperienceFlags } from '../features/rooms/roomExperienceFlags';

function SvgBroadcast({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox='0 0 24 24'
      fill='none'
      stroke='currentColor'
      strokeWidth='2'
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden='true'
    >
      <path d='M4.9 19.1C1 15.2 1 8.8 4.9 4.9' />
      <path d='M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5' />
      <circle cx='12' cy='12' r='2' />
      <path d='M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5' />
      <path d='M19.1 4.9C23 8.8 23 15.1 19.1 19' />
    </svg>
  );
}

function SvgLink({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox='0 0 24 24'
      fill='none'
      stroke='currentColor'
      strokeWidth='2'
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden='true'
    >
      <path d='M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' />
      <path d='M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' />
    </svg>
  );
}

type CreateRoomModalProps = {
  tracks: CatalogTrack[];
  initialTrack: CatalogTrack | undefined;
  displayName: string;
  onClose: () => void;
  onOpenRoom: (track: CatalogTrack, visibility: RoomVisibilityChoice, profile: RoomProfile, displayName: string) => void;
  onTrackIntent: (track: CatalogTrack) => void;
};

export function CreateRoomModal({ tracks, initialTrack, displayName, onClose, onOpenRoom, onTrackIntent }: CreateRoomModalProps) {
  const t = useConversationCopy();
  const { connectedWallet } = useWalletContext();
  const { openWalletModal } = useUiFeedback();
  const [picked, setPicked] = useState<CatalogTrack | undefined>(initialTrack ?? tracks[0]);
  const { activeView } = useNavigation();
  const [chooseTrack, setChooseTrack] = useState(!initialTrack || activeView !== 'player');
  const [visibility, setVisibility] = useState<RoomVisibilityChoice>({ visibleNearby: false, radiusKm: 5 });
  const [profile, setProfile] = useState<RoomProfile>({ name: '', introduction: '' });
  const [draftName, setDraftName] = useState<string>();
  const name = draftName ?? roomHostDisplayName(displayName) ?? '';
  const chosenName = roomHostDisplayName(name);

  useEffect(() => {
    if (picked) onTrackIntent(picked);
  }, [onTrackIntent, picked]);

  return (
    <ListeningSheet initialFocus='dialog' className='create-room-modal' labelledBy='create-room-title' onClose={onClose} handleLabel={t('Collapse room setup')}>
      {close => (
        <>
          <div className='modal-header'>
            <div className='modal-icon' data-tone='success'>
              <SvgBroadcast size={20} />
            </div>
            <button className='modal-close' type='button' onClick={close} aria-label={t('Close')}>
              <X size={18} />
            </button>
          </div>
          <div className='modal-copy'>
            <h2 id='create-room-title'>{t('Open a room')}</h2>
            <p>{t('Pick a track, share the link, listen together. Guests join without an account.')}</p>
          </div>

          {picked && (
            <div className='create-room-preview'>
              <CoverImage src={picked.imageRef} alt='' fallbackLabel={picked.title} />
              <div>
                <strong>{picked.title}</strong>
                <span>{picked.artist}</span>
                <span className='create-room-link'>
                  <SvgLink size={13} />
                  {t('Your link appears when the room opens')}
                </span>
              </div>
            </div>
          )}

          {tracks.length > 1 && (
            <div className='create-room-track-choice'>
              <button type='button' className='text-action' aria-expanded={chooseTrack} onClick={() => setChooseTrack(value => !value)}>
                {chooseTrack ? t('Keep this track') : t('Choose another track')}
              </button>
              <div hidden={!chooseTrack}>
                <div className='create-room-label-group'>
                  <p className='create-room-label'>{t('Choose a track')}</p>
                  <span className='create-room-label-hint'>{t('Your room opens with this track.')}</span>
                </div>
                <div className='create-room-picker'>
                  {tracks.map(track => (
                    <button
                      key={track.id}
                      className={'create-room-pick' + (picked?.id === track.id ? ' is-on' : '')}
                      type='button'
                      onPointerEnter={() => onTrackIntent(track)}
                      onFocus={() => onTrackIntent(track)}
                      onClick={() => {
                        onTrackIntent(track);
                        setPicked(track);
                      }}
                      aria-label={t('Select {title}', { title: track.title })}
                      aria-pressed={picked?.id === track.id}
                    >
                      <CoverImage src={track.imageRef} alt='' fallbackLabel={track.title} />
                      <span className='create-room-pick-title' aria-hidden='true'>
                        {track.title}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <label className='create-room-label' htmlFor='create-room-name'>
            {t('Your name or nickname')}
          </label>
          <input
            id='create-room-name'
            className='field'
            value={name}
            onChange={event => setDraftName(event.target.value)}
            placeholder={t('e.g. Alex')}
            maxLength={32}
            autoComplete='nickname'
          />

          <RoomProfileFields value={profile} onChange={setProfile} compactInvitation />
          {roomExperienceFlags.nearby && <NearbyVisibility value={visibility} onChange={setVisibility} />}

          <div className='create-room-actions'>
            {!connectedWallet && (
              <div className='room-host-tip-warning' role='status'>
                <strong>{t('You will not receive a host share without connecting.')}</strong>
                <p>
                  {t(
                    'When an artist shares tips with hosts, your share goes to the artist’s recipients until your account is connected. You can still open the room.'
                  )}
                </p>
                <button
                  type='button'
                  className='secondary-action'
                  onClick={() => {
                    onClose();
                    openWalletModal('support');
                  }}
                >
                  {t('Connect my account')}
                </button>
              </div>
            )}
            <button
              className='primary-action wide'
              type='button'
              disabled={!picked || !chosenName}
              onClick={() => picked && chosenName && onOpenRoom(picked, visibility, profile, chosenName)}
            >
              <SvgBroadcast size={16} />
              {t('Open the room')}
            </button>
            <button className='create-room-cancel' type='button' onClick={close}>
              {t('Cancel')}
            </button>
          </div>
        </>
      )}
    </ListeningSheet>
  );
}
