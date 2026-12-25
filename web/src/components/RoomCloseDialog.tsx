import { useConversationCopy } from '../i18n/conversation';
import { ListeningSheet } from './ListeningSheet';

export function RoomCloseDialog({
  isHost,
  listenerCount,
  onConfirm,
  onStop,
  onCancel
}: {
  isHost: boolean;
  listenerCount: number;
  onConfirm: () => void;
  onStop?: () => void;
  onCancel: () => void;
}) {
  const t = useConversationCopy();
  return (
    <ListeningSheet
      initialFocus='dialog'
      className='room-close-dialog'
      labelledBy='room-close-title'
      describedBy='room-close-copy'
      onClose={onCancel}
      handleLabel={t('Collapse exit confirmation')}
    >
      {close => (
        <>
          <div className='modal-copy'>
            <h2 id='room-close-title'>{isHost ? t('Close this room?') : t('Leave this room?')}</h2>
            <p id='room-close-copy'>
              {isHost ? (
                listenerCount > 0 ? (
                  <>
                    {listenerCount === 1 ? t('1 person is listening with you.') : t('{count} people are listening with you.', { count: listenerCount })}{' '}
                    {t('Closing ends the room for everyone. Your music will continue in solo.')}
                  </>
                ) : (
                  t('Your room will close. Your music will continue in solo.')
                )
              ) : (
                t('Your audio will stop. Everyone else can keep listening.')
              )}
            </p>
          </div>
          <div className='modal-actions'>
            <button className='primary-action' type='button' onClick={onConfirm}>
              {isHost ? t('Close room and keep listening') : t('Leave room')}
            </button>
            {isHost && onStop && (
              <button className='secondary-action' type='button' onClick={onStop}>
                {t('Close room and stop')}
              </button>
            )}
            <button className='secondary-action' type='button' onClick={close}>
              {t('Stay in room')}
            </button>
          </div>
        </>
      )}
    </ListeningSheet>
  );
}
