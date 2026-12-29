import { useStudioCopy } from '../../i18n/studioViews';
import { useId } from 'react';
import type { AccessMode, PersonhoodLevel } from '../../shared/types';

type Props = {
  mode: AccessMode | null;
  personhoodRehearsal: boolean;
  price: string;
  level: PersonhoodLevel;
  symbol: string;
  disabled: boolean;
  priceError: string;
  onMode: (mode: AccessMode) => void;
  onPrice: (price: string) => void;
  onLevel: (level: PersonhoodLevel) => void;
};

/** Keep the same choices and consequences when publishing and when editing later. */
export function ListeningAccessFields({ mode, price, level, symbol, disabled, priceError, onMode, onPrice, onLevel, personhoodRehearsal }: Props) {
  const t = useStudioCopy();
  const id = useId();
  return (
    <>
      <div className='release-editor-field'>
        <label htmlFor={id}>{t('Who can listen')}</label>
        <select
          id={id}
          className='field'
          data-testid='release-access-select'
          value={mode ?? ''}
          onChange={event => {
            const next = event.target.value;
            if (next === 'free' || next === 'classic' || (next === 'human-free' && personhoodRehearsal)) onMode(next);
          }}
          disabled={disabled}
          aria-describedby={id + '-hint'}
        >
          {mode === null && (
            <option value='' disabled>
              {t('Choose listening access')}
            </option>
          )}
          <option value='free'>{t('Everyone · free')}</option>
          <option value='classic'>{t('Paid listening access')}</option>
          <option value='human-free' disabled={!personhoodRehearsal}>
            {personhoodRehearsal ? t('Polkadot verification · demo') : t('Polkadot verification · on hold')}
          </option>
          {mode === 'subscription' && (
            <option value='subscription' disabled>
              {t('Artist subscription · rehearsal only')}
            </option>
          )}
        </select>
      </div>
      {mode === 'human-free' && (
        <label className='release-editor-field'>
          <span>{t('Polkadot status')}</span>
          <select
            className='field'
            value={level}
            disabled={disabled || !personhoodRehearsal}
            onChange={event => onLevel(event.target.value as PersonhoodLevel)}
          >
            <option value='DIM1'>{t('Lite or Full · attested account')}</option>
            <option value='DIM2'>{t('Full · verified person')}</option>
          </select>
        </label>
      )}
      {mode === 'classic' && (
        <label className='release-editor-field'>
          <span>
            {t('Price')} {symbol}
          </span>
          <input
            className='field'
            // A number field may discard the French decimal comma when
            // the browser itself is English. Drafts always use a dot.
            type={t.language === 'fr' ? 'text' : 'number'}
            inputMode='decimal'
            data-testid='release-price-input'
            min={t.language === 'en' ? '0' : undefined}
            step={t.language === 'en' ? 'any' : undefined}
            value={t.decimal(price)}
            aria-invalid={Boolean(priceError)}
            aria-describedby={priceError ? id + '-price-error' : undefined}
            onChange={event => onPrice(t.language === 'fr' ? event.target.value.replace(',', '.') : event.target.value)}
            disabled={disabled}
          />
        </label>
      )}
      {priceError && (
        <p role='status' id={id + '-price-error'} className='release-price-error'>
          {t.known(priceError)}
        </p>
      )}
      <p id={id + '-hint'} className='release-listening-hint'>
        {mode === 'human-free' && !personhoodRehearsal
          ? t('Verification is on hold for new offers. Existing access stays in place.')
          : t('Anyone who can play this track can host it live. Guests need their own access to replay it alone.')}
      </p>
    </>
  );
}
