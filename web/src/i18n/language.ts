import { useSyncExternalStore } from 'react';

export type Language = 'en' | 'fr';
const storageKey = 'dotify.language';
const listeners = new Set<() => void>();

export function languageFrom(value: unknown): Language {
  return value === 'fr' ? 'fr' : 'en';
}

// The Product webview and a regular browser expose their language preferences
// through the same interface. No account or permission is needed at startup.
export function preferredLanguage(saved: unknown, locales: readonly string[]): Language {
  if (saved === 'en' || saved === 'fr') return saved;
  for (const locale of locales) {
    const primary = locale.split('-')[0]?.toLowerCase();
    if (primary === 'fr' || primary === 'en') return primary;
  }
  return 'en';
}

function savedLanguage(): Language {
  if (typeof window === 'undefined') return 'en';
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(storageKey);
  } catch {
    // A blocked store should still respect the device's language.
  }
  const browser = window.navigator;
  return preferredLanguage(saved, browser?.languages?.length ? browser.languages : [browser?.language || 'en']);
}

let language = savedLanguage();
export const currentLanguage = () => language;

function applyLanguage(next: Language) {
  if (language === next) return;
  language = next;
  listeners.forEach(notify => notify());
}

export function setLanguage(next: Language) {
  const value = languageFrom(next);
  try {
    window.localStorage.setItem(storageKey, value);
  } catch {
    // Storage can be unavailable in a Product webview. The in-memory choice still works.
  }
  applyLanguage(value);
}

function storageChanged(event: StorageEvent) {
  if (event.key !== storageKey && event.key !== null) return;
  try {
    if (event.storageArea === window.localStorage) applyLanguage(savedLanguage());
  } catch {
    // Preserve the current session if storage permission has changed.
  }
}

function subscribe(notify: () => void) {
  if (!listeners.size) window.addEventListener('storage', storageChanged);
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (!listeners.size) window.removeEventListener('storage', storageChanged);
  };
}

export function useLanguage() {
  return useSyncExternalStore(subscribe, currentLanguage, () => 'en' as const);
}

// Exact decimal text for the UI only. Never round a quoted or settled amount
// through Number, reinterpret a token symbol, or change the underlying value.
export function decimalLabel(value: string, language: Language) {
  return language === 'fr' ? value.replace(/^(\d*)\.(?=\d|$)/, '$1,') : value;
}

type Values = Readonly<Record<string, string | number | bigint>>;
type Dictionary = Readonly<Record<string, string>>;

// English phrases are the source keys. Values are inserted once, as text. Never
// look up a name, title, chat message, address or other user input in a dictionary.
export function createCopy<const D extends Dictionary>(french: D) {
  type Key = Extract<keyof D, string>;
  function translator(language: Language) {
    const known = (message: string): string => (language === 'fr' && Object.prototype.hasOwnProperty.call(french, message) ? french[message] : message);
    function translate(message: Key, values?: Values) {
      const text = known(message);
      return values ? text.replace(/\{(\w+)\}/g, (token, key) => (Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : token)) : text;
    }
    return Object.assign(translate, {
      language,
      locale: language === 'fr' ? 'fr-FR' : 'en-US',
      known,
      decimal: (value: string) => decimalLabel(value, language)
    });
  }
  const copies = { en: translator('en'), fr: translator('fr') };
  const forLanguage = (language: Language) => copies[language];
  return Object.assign(
    function useCopy() {
      return forLanguage(useLanguage());
    },
    { forLanguage }
  );
}
