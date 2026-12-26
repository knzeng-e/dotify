import { useLayoutEffect } from 'react';
import { useLanguage } from './language';

const originalTitle = document.title;
const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
const originalDescription = description?.content;

// An independent subscriber keeps the player and its active media elements mounted.
export function DocumentLanguage() {
  const language = useLanguage();
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.title = language === 'fr' ? 'Dotify · La musique nous relie' : originalTitle;
    if (description && originalDescription) {
      description.content =
        language === 'fr'
          ? 'Écoute à plusieurs. Découvre un artiste au détour d’une rencontre et soutiens sa musique en toute simplicité.'
          : originalDescription;
    }
  }, [language]);
  return null;
}
