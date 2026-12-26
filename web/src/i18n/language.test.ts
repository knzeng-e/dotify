import { afterEach, expect, it, vi } from 'vitest';
import { createCopy, currentLanguage, languageFrom, preferredLanguage, setLanguage } from './language';

const dictionaries = vi.hoisted(() => [] as Record<string, string>[]);
vi.mock('./language', async original => {
  const impl = await original<typeof import('./language')>();
  return {
    ...impl,
    createCopy: (messages: Record<string, string>) => {
      dictionaries.push(messages);
      return impl.createCopy(messages);
    }
  };
});

const catalogs = import.meta.glob(['./*.ts', '!./*.test.ts', '!./language.ts'], { eager: true });
const fields = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort();

afterEach(() => {
  vi.unstubAllGlobals();
  setLanguage('en');
});

it('keeps the same names, counts and values available in both languages across every dictionary', () => {
  expect(dictionaries.length).toBeGreaterThanOrEqual(Object.keys(catalogs).length);
  const issues = dictionaries.flatMap(messages =>
    Object.entries(messages).filter(([source, translation]) => !translation.trim() || fields(source).join() !== fields(translation).join())
  );
  expect(issues).toEqual([]);
});

it('localizes only the separator of exact amount labels, preserving every digit and the network symbol', () => {
  const copy = createCopy({});
  const fr = copy.forLanguage('fr');
  const en = copy.forLanguage('en');
  const amount = '9007199254740993.000000000000000001 T.2';
  expect(fr.decimal(amount)).toBe('9007199254740993,000000000000000001 T.2');
  expect(en.decimal(amount)).toBe(amount);
  expect(fr.decimal('1 TOKEN.2')).toBe('1 TOKEN.2');
  expect(fr.decimal('0.10')).toBe('0,10');
  expect(fr.decimal('0,25 PAS')).toBe('0,25 PAS');
});

it('inserts a name or title once, preserving braces, punctuation and other language keys verbatim', () => {
  const t = createCopy({ 'Meet {name} for {title}': 'Pour {title}, retrouve {name}', Music: 'Musique' }).forLanguage('fr');
  expect(t('Meet {name} for {title}', { name: '{title} & $1', title: 'Music' })).toBe('Pour Music, retrouve {title} & $1');
  expect(t.known('__proto__')).toBe('__proto__');
  expect(t.known('toString')).toBe('toString');
});

it('follows the first supported browser language unless the listener chose one', () => {
  expect(preferredLanguage(null, ['fr-GA', 'en-US'])).toBe('fr');
  expect(preferredLanguage('en', ['fr-GA'])).toBe('en');
  expect(preferredLanguage('fr', ['en-US'])).toBe('fr');
  expect(preferredLanguage(null, ['de', 'FR-ca', 'en'])).toBe('fr');
  expect(preferredLanguage('broken', ['de', 'en-GB', 'fr'])).toBe('en');
  expect(preferredLanguage(null, [])).toBe('en');
});

it('ignores invalid explicit choices and remembers a choice despite a blocked webview', () => {
  expect([null, 'fr-FR', 'unknown', 'en', undefined].map(languageFrom)).toEqual(Array(5).fill('en'));
  vi.stubGlobal('window', {
    get localStorage() {
      throw new Error('blocked');
    }
  });
  setLanguage('fr');
  expect(currentLanguage()).toBe('fr');
});
