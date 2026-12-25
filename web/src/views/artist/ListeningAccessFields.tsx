import { useStudioCopy } from '../../i18n/studioViews';
import { useId } from 'react';
import type { AccessMode, PersonhoodLevel } from '../../shared/types';

type Props = {
  mode: AccessMode;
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
export function ListeningAccessFields({ mode, price, level, symbol, disabled, priceError, onMode, onPrice, onLevel }: Props) {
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
          value={mode}
          onChange={event => onMode(event.target.value as AccessMode)}
          disabled={disabled}
          aria-describedby={id + '-hint'}
        >
          <option value='free'>{t('Everyone · free')}</option>
          <option value='human-free'>{t('Verified humans · free')}</option>
          <option value='classic'>{t('Paid listening access')}</option>
          {mode === 'subscription' && (
            <option value='subscription' disabled>
              {t('Artist subscription · rehearsal only')}
            </option>
          )}
        </select>
      </div>
      {mode === 'human-free' && (
        <label className='release-editor-field'>
          <span>{t('Human verification level')}</span>
          <select className='field' value={level} disabled={disabled} onChange={event => onLevel(event.target.value as PersonhoodLevel)}>
            <option value='DIM1'>{t('Basic verification')}</option>
            <option value='DIM2'>{t('Extended verification')}</option>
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
            type='number'
            inputMode='decimal'
            data-testid='release-price-input'
            min='0'
            step='any'
            value={price}
            aria-invalid={Boolean(priceError)}
            aria-describedby={priceError ? id + '-price-error' : undefined}
            onChange={event => onPrice(event.target.value)}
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
        {t('Anyone who can play this release can host it live. Guests need their own access to replay it alone.')}
      </p>
    </>
  );
}
