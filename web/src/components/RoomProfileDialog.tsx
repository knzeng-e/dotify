import { useConversationCopy } from '../i18n/conversation';
import { useEffect, useId, useRef, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import type { RoomRealtimePort } from '../features/rooms/roomRealtimePort';
import { Dialog } from './Dialog';
import { RoomProfileFields, type RoomProfile } from './RoomProfileFields';

const requestOptions = { connectedOnly: true, timeoutMs: 6000 };

/** Read on entry, including after returning from Browse. Only a host can read or write the profile. */
export function useHostedRoomProfile(roomId: string | null, port: RoomRealtimePort | null) {
  const [profile, setProfile] = useState<RoomProfile | null>(null);
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setProfile(null);
    setSaved(false);
    setFailed(false);
    if (!roomId || !port?.connected) return;
    let active = true;
    port.request('room:profile:get', {}, requestOptions, (error, reply) => {
      if (!active) return;
      if (!error && reply?.ok && reply.profile) setProfile(reply.profile);
      else setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [roomId, port, attempt]);
  // Keep confirmation beside the room name. A global notice would cover
  // other invitations after the host returns to Music.
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(false), 3200);
    return () => window.clearTimeout(timer);
  }, [profile, saved]);
  function confirmUpdate(update: RoomProfile) {
    setProfile(update);
    setSaved(true);
  }
  return { profile, confirmUpdate, saved, failed, reload: () => setAttempt(n => n + 1) };
}

export function RoomProfileDialog({
  port,
  room,
  onClose
}: {
  port: RoomRealtimePort | null;
  room: ReturnType<typeof useHostedRoomProfile>;
  onClose: () => void;
}) {
  const t = useConversationCopy();
  const id = useId();
  const [draft, setDraft] = useState<RoomProfile | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const operation = useRef<AbortSignal | null>(null);
  const value = draft ?? room.profile;
  const changed = value && room.profile && (value.name !== room.profile.name || value.introduction !== room.profile.introduction);
  useEffect(() => {
    setSaving(false);
    const controller = new AbortController();
    operation.current = controller.signal;
    return () => controller.abort();
  }, [port]);
  function save() {
    if (!value || !changed || saving || !port?.connected) return;
    const signal = operation.current;
    setSaving(true);
    setError('');
    port.request('room:profile', value, requestOptions, (failure, reply) => {
      if (signal?.aborted) return;
      setSaving(false);
      if (failure || !reply?.ok || !reply.profile) {
        setError('We could not confirm the change. Check your connection and try again.');
        return;
      }
      room.confirmUpdate(reply.profile);
      onClose();
    });
  }
  return (
    <Dialog className='room-profile-dialog' historyDismiss labelledBy={id} dismissible={!saving} onClose={onClose}>
      <header className='modal-header'>
        <h2 id={id}>{t('Edit room')}</h2>
        <button type='button' className='modal-close' aria-label={t('Close room editor')} disabled={saving} onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      {value && (
        <fieldset disabled={saving}>
          <RoomProfileFields value={value} onChange={setDraft} />
        </fieldset>
      )}
      {!port?.connected ? (
        <p role='status'>{t('Reconnecting to your room…')}</p>
      ) : room.failed ? (
        <div role='alert'>
          <p>{t('We could not load this room’s details.')}</p>
          <button type='button' className='text-action' onClick={room.reload}>
            <RefreshCw size={16} /> {t('Try again')}
          </button>
        </div>
      ) : !room.profile ? (
        <p role='status'>{t('Loading room details…')}</p>
      ) : (
        <>
          {error && (
            <p className='error-box' role='alert'>
              {t.known(error)}
            </p>
          )}
          <button type='button' className='primary-action' onClick={save} disabled={!changed || saving}>
            <Check size={17} />
            {saving ? t('Saving…') : t('Save changes')}
          </button>
        </>
      )}
    </Dialog>
  );
}
