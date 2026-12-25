import { useCatalogCopy } from '../../i18n/catalog';
import { Bookmark } from 'lucide-react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useUiFeedback } from '../../app/providers/UiFeedbackProvider';
import type { CatalogTrack } from '../../shared/types';

const storageKey = 'dotify.favorites.v1';

function readFavorites() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    if (Array.isArray(saved)) return new Set<string>(saved.filter(id => typeof id === 'string' && id.length > 0 && id.length <= 512));
  } catch {
    /* Private browsing can disable storage. */
  }
  return new Set<string>();
}

const Favorites = createContext<{
  ids: Set<string>;
  toggle: (id: string) => void;
  temporary: boolean;
} | null>(null);

export const useFavorites = () => useContext(Favorites);

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const t = useCatalogCopy();
  const { pushNotice } = useUiFeedback();
  const [ids, setIds] = useState(readFavorites);
  const [temporary, setTemporary] = useState(false);
  useEffect(() => {
    const reload = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setIds(readFavorites());
    };
    window.addEventListener('storage', reload);
    return () => window.removeEventListener('storage', reload);
  }, []);
  function toggle(id: string) {
    const next = new Set(ids);
    if (!next.delete(id)) next.add(id);
    setIds(next);
    try {
      if (next.size) localStorage.setItem(storageKey, JSON.stringify([...next]));
      else localStorage.removeItem(storageKey);
      setTemporary(false);
    } catch {
      if (!temporary) {
        pushNotice({
          tone: 'info',
          title: t('Temporary favorites'),
          message: t('This browser could not save your changes. They last until you reload this page.')
        });
      }
      setTemporary(true);
    }
  }
  return <Favorites.Provider value={{ ids, toggle, temporary }}>{children}</Favorites.Provider>;
}

export function FavoriteButton({ track, compact = false }: { track: CatalogTrack; compact?: boolean }) {
  const t = useCatalogCopy();
  const favorites = useFavorites();
  if (!favorites) return null;
  const saved = favorites.ids.has(track.id);
  return (
    <button
      type='button'
      className='favorite-action'
      aria-label={t('Save {title} on this device', { title: track.title })}
      aria-pressed={saved}
      title={saved ? (favorites.temporary ? t('Remove from this session') : t('Remove from favorites')) : t('Save on this device')}
      onClick={() => favorites.toggle(track.id)}
    >
      <Bookmark size={18} fill={saved ? 'currentColor' : 'none'} aria-hidden='true' />
      {!compact && <span>{saved ? (favorites.temporary ? t('In session') : t('Saved')) : t('Save')}</span>}
    </button>
  );
}
