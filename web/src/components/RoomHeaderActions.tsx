import { Check, ChevronRight, LogOut, Menu, Pencil, Share2, X } from 'lucide-react';
import { useState } from 'react';
import { lagonEnabled } from '../app/lagon';
import { usePlayerCopy } from '../i18n/player';
import { ListeningSheet } from './ListeningSheet';
import { PlayerAccountButton } from './PlayerAccountButton';
import { PaymentBadge, useReceiptLabel } from './ReceivedPayments';

type Props = {
  onEdit?: () => void;
  saved: boolean;
  alone: boolean;
  onShare: () => void;
  onExit: () => void;
  accessGateOpen: boolean;
};

/** Sharing stays one tap away. The compact controls hand off the same
 * history entry to the editor, wallet or existing exit confirmation. */
export function RoomHeaderActions({ onEdit, saved, alone, onShare, onExit, accessGateOpen }: Props) {
  const t = usePlayerCopy();
  const receipt = useReceiptLabel();
  const [open, setOpen] = useState(false);
  // An automatic advance can require access while the sheet is visible.
  if (open && accessGateOpen) setOpen(false);

  const updated = onEdit && saved ? 'room-update-status' : undefined;
  const EditIcon = saved ? Check : Pencil;
  const edit = onEdit && (
    <button
      type='button'
      className='room-edit-trigger'
      aria-label={t('Edit room')}
      aria-describedby={updated}
      aria-haspopup='dialog'
      title={t('Edit room name and description')}
      onClick={() => {
        setOpen(false);
        onEdit();
      }}
    >
      <EditIcon size={open ? 20 : 17} color={saved ? 'var(--success)' : undefined} aria-hidden='true' />
      {open ? (
        <>
          <span>
            {t('Edit room')}
            <small>{t('Name and description')}</small>
          </span>
          <ChevronRight size={17} aria-hidden='true' />
        </>
      ) : (
        <span>
          {t('Edit')}
          <span className='room-edit-scope'> {t('room')}</span>
        </span>
      )}
    </button>
  );
  const exit = (
    <button
      className={open ? 'room-exit-trigger' : 'icon-action room-exit-trigger'}
      type='button'
      aria-haspopup='dialog'
      onClick={() => {
        setOpen(false);
        onExit();
      }}
      aria-label={open ? undefined : onEdit ? t('Close room') : t('Leave')}
      aria-description={onEdit ? t('Close this room for everyone') : t('Leave this room on your own')}
      title={onEdit ? t('Close this room for everyone') : t('Leave this room')}
    >
      <LogOut size={20} aria-hidden='true' />
      {open ? (
        <span>{onEdit ? t('Close room') : t('Leave this room')}</span>
      ) : (
        <span className='room-exit-label'>
          {onEdit ? (
            <>
              {t('Close')}
              <span className='room-exit-scope'> {t('room')}</span>
            </>
          ) : (
            t('Leave')
          )}
        </span>
      )}
    </button>
  );
  return (
    <>
      {onEdit && (
        <span id='room-update-status' role='status' className='sr-only'>
          {saved && t('Room updated. Visibility unchanged.')}
        </span>
      )}
      {!open && edit}
      {!open && exit}
      <button
        className='icon-action room-share-trigger'
        type='button'
        data-dialog-fallback=''
        data-invite={!!onEdit || undefined}
        data-alone={alone || undefined}
        onClick={onShare}
        aria-label={t('Share room')}
        title={t('Share room')}
        aria-haspopup='dialog'
      >
        <Share2 size={20} aria-hidden='true' />
        {onEdit && (
          <span className='room-share-label' aria-hidden='true'>
            {t('Invite')}
          </span>
        )}
      </button>
      {lagonEnabled && (
        <button
          type='button'
          className='icon-action room-options-trigger'
          aria-label={t('Room menu')}
          title={t('Room menu')}
          aria-haspopup='dialog'
          aria-expanded={open}
          aria-describedby={updated}
          aria-description={receipt || undefined}
          onClick={event => {
            // WebKit need not focus a button when it is tapped. Give the
            // dialog a stable return target even when it hands off to Edit.
            event.currentTarget.focus({ preventScroll: true });
            setOpen(true);
          }}
        >
          {updated ? <Check size={21} color='var(--success)' aria-hidden='true' /> : <Menu size={21} aria-hidden='true' />}
          <span>{t('Menu')}</span>
          {receipt && <PaymentBadge />}
        </button>
      )}
      {!open && <PlayerAccountButton />}
      {open && (
        <ListeningSheet className='room-options' labelledBy='room-options-title' initialFocus='dialog' onClose={() => setOpen(false)}>
          {close => (
            <>
              <div className='modal-header'>
                <h2 id='room-options-title'>{t('Room menu')}</h2>
                <button className='modal-close' type='button' onClick={close} aria-label={t('Close menu')}>
                  <X size={20} aria-hidden='true' />
                </button>
              </div>
              <div className='room-option-list'>
                {edit}
                <PlayerAccountButton onSelect={() => setOpen(false)} />
                {exit}
              </div>
            </>
          )}
        </ListeningSheet>
      )}
    </>
  );
}
