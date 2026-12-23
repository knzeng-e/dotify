import { PREVIEW_MS } from '../../../shared/room-preview.mjs';

type ConsentProps = {
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
};

/** The new artist and collaborator paths describe the same choice. */
export function SharedListeningConsent({ checked, disabled, onChange }: ConsentProps) {
  return (
    <label className='consent-row'>
      <input type='checkbox' className='consent-checkbox' checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
      <span>
        <strong>I understand and consent to shared listening on Dotify.</strong> Hosts with access can play my music in rooms. Visitors can hear up to{' '}
        {PREVIEW_MS / 1000} seconds before joining.
      </span>
    </label>
  );
}
