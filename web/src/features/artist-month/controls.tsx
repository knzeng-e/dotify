import { useArtistMonthCopy, localizedMonthStatus } from '../../i18n/artistMonth';
import { currentLanguage, decimalLabel } from '../../i18n/language';
import { cash as quotedCash } from './month';
import { useState } from 'react';
import { change } from './pilot';
export const cash = (units: number) => decimalLabel(quotedCash(units), currentLanguage());
export const date = (ms: number) => new Date(ms).toLocaleString(currentLanguage() === 'fr' ? 'fr-FR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });
export const label = { free: 'Everyone · free', classic: 'Single purchase', 'human-free': 'Polkadot verification', subscription: 'Artist subscription' };
export function useOperation() {
  const copy = useArtistMonthCopy();
  const [message, set] = useState('');
  function run(action: Parameters<typeof change>[0], success = '') {
    try {
      change(action);
      set(success);
      return true;
    } catch (error) {
      set(error instanceof Error ? error.message : 'Unable to save. Check again.');
      return false;
    }
  }
  return { run, status: message && <p role='status'>{localizedMonthStatus(copy, message)}</p> };
}

export function toggle(items: string[], key: string) {
  return items.includes(key) ? items.filter(v => v !== key) : [...items, key];
}
