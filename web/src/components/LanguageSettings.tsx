import { Check, Languages, Settings, X } from 'lucide-react';
import { useState } from 'react';
import { useAppCopy } from '../i18n/app';
import { setLanguage } from '../i18n/language';
import { Dialog } from './Dialog';

const options = [
  { value: 'en', name: 'English' },
  { value: 'fr', name: 'Français' }
] as const;

export function LanguageSettings() {
  const t = useAppCopy();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type='button'
        className='secondary-action compact-action settings-trigger'
        aria-label={t('Settings')}
        aria-haspopup='dialog'
        title={t('Settings')}
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          setOpen(true);
        }}
      >
        <Settings size={17} aria-hidden='true' />
        <span>{t('Settings')}</span>
      </button>
      {open && (
        <Dialog historyDismiss size='compact' className='listening-settings' labelledBy='settings-title' onClose={() => setOpen(false)}>
          <div className='modal-header'>
            <h2 id='settings-title'>{t('Settings')}</h2>
            <button type='button' className='modal-close' aria-label={t('Close settings')} onClick={() => setOpen(false)}>
              <X size={18} aria-hidden='true' />
            </button>
          </div>
          <fieldset>
            <legend>
              <Languages size={18} aria-hidden='true' /> {t('Language')}
            </legend>
            <p>{t('On this device')}</p>
            {options.map(({ value, name }) => (
              <label key={value} className='language-choice' lang={value}>
                <input type='radio' name='dotify-language' value={value} checked={t.language === value} onChange={() => setLanguage(value)} />
                {name}
                {t.language === value && <Check size={18} aria-hidden='true' />}
              </label>
            ))}
          </fieldset>
        </Dialog>
      )}
    </>
  );
}
