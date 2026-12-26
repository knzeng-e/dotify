import { useConversationCopy } from '../i18n/conversation';
import { useId } from 'react';
export type RoomProfile = { name: string; introduction: string };
export function RoomProfileFields({
  value,
  onChange,
  compactInvitation = false
}: {
  compactInvitation?: boolean;
  value: RoomProfile;
  onChange: (value: RoomProfile) => void;
}) {
  const t = useConversationCopy();
  const id = useId();
  const invitation = (
    <>
      <label htmlFor={`${id}-intro`}>
        {compactInvitation ? t('A short invitation') : t('Description')} <small>{t('(optional)')}</small>
      </label>
      <textarea
        id={`${id}-intro`}
        className='field'
        rows={2}
        value={value.introduction}
        maxLength={240}
        placeholder={t('What would you like to share here?')}
        onChange={event => onChange({ ...value, introduction: event.target.value })}
      />
    </>
  );
  return (
    <div className='room-profile-fields'>
      <label htmlFor={`${id}-name`}>
        {t('Room name')} <small>{t('(optional)')}</small>
      </label>
      <input
        id={`${id}-name`}
        className='field'
        value={value.name}
        maxLength={60}
        placeholder={t('e.g. Late-night discoveries')}
        onChange={event => onChange({ ...value, name: event.target.value })}
      />
      {compactInvitation ? (
        <details className='room-profile-invitation'>
          <summary>{t('Add a short invitation')}</summary>
          {invitation}
        </details>
      ) : (
        invitation
      )}
      <p className='nearby-hint'>
        {compactInvitation
          ? t('These stay with your room when the music changes.')
          : t('This is what people see on your invitation. Saving keeps the same audience and link.')}
      </p>
    </div>
  );
}
