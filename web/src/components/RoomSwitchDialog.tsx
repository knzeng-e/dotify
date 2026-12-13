import { Headphones } from 'lucide-react';
import type { LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import { Dialog } from './Dialog';

export type RoomSwitch = { from: string; to: string; byLink: boolean; alias: string };

export function RoomSwitchDialog({
  choice,
  rooms,
  hosting,
  busy,
  onCancel,
  onConfirm
}: {
  choice: RoomSwitch;
  rooms: LiveRoom[];
  hosting: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const room = rooms.find(item => item.roomId === choice.to);
  const available = room ? !room.unavailable : choice.byLink;
  return (
    <Dialog labelledBy='switch-title' describedBy='switch-description' historyDismiss onClose={onCancel} initialFocus='dialog'>
      <div className='modal-copy'>
        <h2 id='switch-title'>{hosting ? 'Close your room and switch?' : 'Switch rooms?'}</h2>
        <p id='switch-description'>
          {hosting ? 'Closing ends this room for everyone.' : 'You’ll leave this room. Everyone else can keep listening.'}
          {available && (
            <>
              {' '}
              Dotify will then try to join{' '}
              {room ? (
                <strong>
                  {room.name} · {room.host}
                </strong>
              ) : (
                'the invitation you entered'
              )}{' '}
              {choice.alias && (
                <>
                  as <strong>{choice.alias}</strong>
                </>
              )}
              .
            </>
          )}
        </p>
        {!available && <p role='status'>This invitation is no longer available. You’re still in your room.</p>}
      </div>
      <div className='modal-actions'>
        <button type='button' className='secondary-action' onClick={onCancel}>
          Stay in room
        </button>
        <button type='button' className='primary-action' disabled={busy || !available} onClick={onConfirm}>
          <Headphones size={18} /> {hosting ? 'Close and join' : 'Leave and join'}
        </button>
      </div>
    </Dialog>
  );
}
