import { useStudioCopy } from '../../i18n/studioViews';

type ConsentProps = {
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
};

/** The new artist and collaborator paths describe the same choice. */
export function SharedListeningConsent({ checked, disabled, onChange }: ConsentProps) {
  const t = useStudioCopy();
  return (
    <label className='consent-row'>
      <input type='checkbox' className='consent-checkbox' checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
      <span>
        <strong>{t('I understand and consent to shared listening on Dotify.')}</strong>{' '}
        {t('Hosts with access can play my music for people who join their rooms.')}
      </span>
    </label>
  );
}
