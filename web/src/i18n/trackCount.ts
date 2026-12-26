import { createCopy, type Language } from './language';

const tracks = createCopy({ '{count} track': '{count} titre', '{count} tracks': '{count} titres' });

// Studio, the artist page and You share the same count, including French zero.
export function trackCountLabel({ language }: { language: Language }, count: number) {
  const t = tracks.forLanguage(language);
  const singular = count === 1 || (language === 'fr' && count === 0);
  return t(singular ? '{count} track' : '{count} tracks', { count: count.toLocaleString(t.locale) });
}
