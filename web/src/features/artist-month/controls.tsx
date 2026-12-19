import { useState } from 'react';
import { change } from './pilot';
export const date = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const label = { free: 'Everyone · free', classic: 'Single purchase', 'human-free': 'Verified humans', subscription: 'Artist subscription' };
export function useOperation() {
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
  return { run, status: message && <p role='status'>{message}</p> };
}

export function toggle(items: string[], key: string) {
  return items.includes(key) ? items.filter(v => v !== key) : [...items, key];
}
