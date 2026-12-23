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
  const id = useId();
  const invitation = (
    <>
      <label htmlFor={`${id}-intro`}>
        {compactInvitation ? 'A short invitation' : 'Description'} <small>(optional)</small>
      </label>
      <textarea
        id={`${id}-intro`}
        className='field'
        rows={2}
        value={value.introduction}
        maxLength={240}
        placeholder='What would you like to share here?'
        onChange={event => onChange({ ...value, introduction: event.target.value })}
      />
    </>
  );
  return (
    <div className='room-profile-fields'>
      <label htmlFor={`${id}-name`}>
        Room name <small>(optional)</small>
      </label>
      <input
        id={`${id}-name`}
        className='field'
        value={value.name}
        maxLength={60}
        placeholder='e.g. Late-night discoveries'
        onChange={event => onChange({ ...value, name: event.target.value })}
      />
      {compactInvitation ? (
        <details className='room-profile-invitation'>
          <summary>Add a short invitation</summary>
          {invitation}
        </details>
      ) : (
        invitation
      )}
      <p className='nearby-hint'>
        {compactInvitation
          ? 'These stay with your room when the music changes.'
          : 'This is what people see on your invitation. Saving keeps the same audience and link.'}
      </p>
    </div>
  );
}
