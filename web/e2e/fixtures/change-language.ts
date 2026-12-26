import type { Page } from '@playwright/test';

// Simulate another Dotify tab changing the preference without unmounting
// the active player, editor, or room. User-entered content stays verbatim.
export async function changeLanguage(page: Page, value: 'fr' | 'en') {
  await page.evaluate(language => {
    const key = 'dotify.language';
    const oldValue = localStorage.getItem(key);
    localStorage.setItem(key, language);
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue: language, storageArea: localStorage }));
  }, value);
}
