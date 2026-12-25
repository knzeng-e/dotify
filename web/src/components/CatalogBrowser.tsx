import { useCatalogCopy, localizedListeningTerms } from '../i18n/catalog';
import { hasReleaseChronology } from '../features/catalog/discoveryShelves';
import type { CatalogTerms } from '../features/catalog/listeningTerms';
import { lagonEnabled } from '../app/lagon';
import { useFavorites } from '../features/catalog/Favorites';
import { MusicSearchField } from '../shared/ui/MusicSearchField';
import { listeningViewportBottom } from '../shared/ui/listeningViewport';
import { searchCatalog } from '../features/catalog/searchCatalog';
import { ArrowLeft, ArrowRight, ChevronRight, Ellipsis, GalleryHorizontal, Info, LayoutGrid, Library, Search } from 'lucide-react';
import { memo, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject } from 'react';
import { TrackArtworkButton } from './TrackArtworkButton';
import { DotBirth } from './DotBirth';
import { ReleaseDetailsDialog } from './ReleaseDetailsDialog';
import { auraStyleForTrack } from '../shared/utils/aura';
import { normalizeDisplayText } from '../shared/utils/format';
import type { CatalogTrack } from '../shared/types';

// In-memory navigation state only. No listening/search history is persisted.
export type CatalogJourney = {
  favorites?: boolean;
  focusLibrary?: boolean;
  query: string;
  showAll: boolean;
  left: number;
  top: number;
  target: string | null;
  targetViewportTop: number | null;
};
export const emptyCatalogJourney = (): CatalogJourney => ({ query: '', showAll: false, left: 0, top: 0, target: null, targetViewportTop: null });

type CatalogBrowserProps = {
  onOptions: (track: CatalogTrack) => void;
  journey: MutableRefObject<CatalogJourney>;
  catalogTracks: CatalogTrack[];
  catalogStatus: string;
  selectedTrackId: string;
  terms: CatalogTerms;
  nativePaymentSymbol: string;
  onOpenTrack: (track: CatalogTrack) => void;
  onPlayTrack: (track: CatalogTrack) => void;
  onTrackIntent: (track: CatalogTrack) => void;
  roomGuest: boolean;
  onOpenArtist: (artist: string, trackId?: string) => void;
};

export const CatalogBrowser = memo(function CatalogBrowser({
  journey,
  onOptions,
  catalogTracks,
  catalogStatus,
  selectedTrackId,
  terms,
  nativePaymentSymbol,
  onOpenTrack,
  onPlayTrack,
  onTrackIntent,
  roomGuest,
  onOpenArtist
}: CatalogBrowserProps) {
  const t = useCatalogCopy();
  const [query, setQueryState] = useState(journey.current.query);
  const favorites = useFavorites();
  const [onlySaved, setOnlySaved] = useState(!!journey.current.favorites);
  const chooseSaved = (value: boolean) => {
    journey.current.favorites = value;
    journey.current.target = null;
    setOnlySaved(value);
  };
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const detailsTrack = detailsId ? catalogTracks.find(track => track.id === detailsId) : undefined;
  if (detailsId !== null && !detailsTrack) setDetailsId(null);
  const [showAll, setShowAll] = useState(journey.current.showAll);
  const previousLayout = useRef<string | null>(null);
  const setQuery = (value: string) => {
    journey.current.query = value;
    journey.current.target = null;
    setQueryState(value);
  };
  const rememberTarget = (target: string) => {
    // A click can navigate before the browser delivers its next scroll event.
    if (listRef.current) journey.current.left = listRef.current.scrollLeft;
    journey.current.target = target;
    journey.current.top = window.scrollY;
    // Keep the activation anchor fixed through deferred view-transition capture.
    // Programmatic scroll events during departure must not replace it.
    const element = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-catalog-target]') ?? []).find(
      element => element.dataset.catalogTarget === target
    );
    journey.current.targetViewportTop = element?.getBoundingClientRect().top ?? null;
  };
  const [edges, setEdges] = useState({ start: true, end: true });
  const listRef = useRef<HTMLDivElement>(null);
  const tracks = useMemo(
    () => searchCatalog(onlySaved ? catalogTracks.filter(track => favorites?.ids.has(track.id)) : catalogTracks, query),
    [catalogTracks, query, onlySaved, favorites?.ids]
  );
  const trackIds = tracks.map(track => track.id).join('|');
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let restoreFrame = 0;
    const layout = `${showAll}:${trackIds}`;
    if (previousLayout.current === null || previousLayout.current === layout) {
      list.scrollLeft = journey.current.left;
      const target = Array.from(list.querySelectorAll<HTMLElement>('[data-catalog-target]')).find(
        element => element.dataset.catalogTarget === journey.current.target
      );
      target?.focus({ preventScroll: true });
      // Live rooms can move above/below the catalog while an artist is open.
      // Restore the selected card in the viewport, not an obsolete page offset.
      const viewportTop = journey.current.targetViewportTop;
      const savedTop = journey.current.top;
      const focusLibrary = journey.current.focusLibrary;
      const restore = () => {
        if (focusLibrary) {
          list.closest('.catalogue-section')?.scrollIntoView({ block: 'start', behavior: 'instant' });
          journey.current.focusLibrary = false;
          return;
        }
        if (!target || viewportTop === null) {
          window.scrollTo({ top: savedTop, behavior: 'instant' });
          return;
        }
        // The mini-player may have appeared since departure. Respect the same
        // bottom inset as keyboard navigation without moving the shelf sideways.
        const rect = target.getBoundingClientRect();
        const visibleTop = Math.min(viewportTop, Math.max(0, listeningViewportBottom() - rect.height));
        window.scrollTo({ top: window.scrollY + rect.top - visibleTop, behavior: 'instant' });
      };
      restore();
      // View-transition layout can adjust scroll after the synchronous commit.
      // Reconcile once at the first frame; unmount/new layout cancels this work.
      restoreFrame = requestAnimationFrame(restore);
    } else {
      list.scrollLeft = 0;
    }
    previousLayout.current = layout;
    const rememberScroll = () => {
      journey.current.top = window.scrollY;
    };
    const measure = () => {
      journey.current.left = list.scrollLeft;
      const next = { start: list.scrollLeft <= 2, end: list.scrollLeft + list.clientWidth >= list.scrollWidth - 2 };
      setEdges(previous => (previous.start === next.start && previous.end === next.end ? previous : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    list.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('scroll', rememberScroll, { passive: true });
    return () => {
      cancelAnimationFrame(restoreFrame);
      observer.disconnect();
      window.removeEventListener('scroll', rememberScroll);
      list.removeEventListener('scroll', measure);
    };
  }, [trackIds, showAll, journey]);
  const move = (direction: number) => {
    const list = listRef.current;
    if (!list) return;
    list.scrollBy({
      left: direction * list.clientWidth * 0.85,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    });
  };
  return (
    <div className='catalog-browser'>
      <div className='catalog-browser-tools'>
        <div className='section-heading'>
          <h2 id='tracks-title'>
            {lagonEnabled && showAll ? t('Music library') : hasReleaseChronology(catalogTracks) ? t('New from artists') : t('Start with the music')}
          </h2>
        </div>
        <MusicSearchField id='catalog-search' label={t('Find a track or artist')} clearLabel={t('Clear music search')} value={query} onChange={setQuery} />
        <div className='catalog-browse-actions'>
          <button
            className='catalog-view-toggle'
            type='button'
            aria-pressed={showAll}
            aria-label={showAll ? t('Show as a row') : t('Show all tracks')}
            title={showAll ? t('Show as a row') : t('Show all tracks')}
            onClick={() => {
              journey.current.showAll = !showAll;
              journey.current.target = null;
              chooseSaved(false);
              setShowAll(!showAll);
            }}
          >
            {lagonEnabled ? (
              <>
                <span>{showAll ? t('Back to row') : t('See all')}</span>
                <ChevronRight size={16} />
              </>
            ) : (
              <>
                {showAll ? <GalleryHorizontal size={18} /> : <LayoutGrid size={18} />}
                <span>{showAll ? t('Row') : t('Grid')}</span>
              </>
            )}
          </button>
          {!showAll && !(edges.start && edges.end) && (
            <div className='catalog-row-controls' role='group' aria-label={t('Browse tracks')}>
              <button type='button' aria-label={t('Previous tracks')} disabled={edges.start} onClick={() => move(-1)}>
                <ArrowLeft size={18} />
              </button>
              <button type='button' aria-label={t('Next tracks')} disabled={edges.end} onClick={() => move(1)}>
                <ArrowRight size={18} />
              </button>
            </div>
          )}
        </div>
      </div>
      {lagonEnabled && showAll && (
        <div className='library-tabs' role='group' aria-label={t('Collection')}>
          <button type='button' aria-pressed={!onlySaved} onClick={() => chooseSaved(false)}>
            {t('All tracks')}
          </button>
          <button type='button' aria-pressed={onlySaved} onClick={() => chooseSaved(true)}>
            {t('My favorites')}
          </button>
          {onlySaved && <small>{favorites?.temporary ? t('Only available until you reload') : t('Saved on this device')}</small>}
        </div>
      )}
      <p className='catalog-results-count' role='status' hidden={!query}>
        {query ? t(tracks.length === 1 ? '{count} matching track' : '{count} matching tracks', { count: tracks.length }) : null}
      </p>
      <div
        ref={listRef}
        className='catalogue-grid'
        data-layout={showAll ? 'grid' : 'row'}
        role='region'
        aria-label={t('Music catalog')}
        tabIndex={showAll ? undefined : 0}
        onKeyDown={event => {
          if (showAll || event.target !== event.currentTarget) return;
          if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault();
            move(event.key === 'ArrowRight' ? 1 : -1);
          }
          if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            event.currentTarget.scrollLeft = event.key === 'Home' ? 0 : event.currentTarget.scrollWidth;
          }
        }}
      >
        {tracks.length > 0 ? (
          tracks.map(track => {
            const action = localizedListeningTerms(t, terms[track.id]);
            const title = normalizeDisplayText(track.title);
            const artist = normalizeDisplayText(track.artist);

            return (
              <article
                className='catalogue-card'
                data-selected={selectedTrackId === track.id}
                data-testid='track-card'
                key={track.id}
                style={auraStyleForTrack(track) as CSSProperties}
              >
                <TrackArtworkButton
                  track={track}
                  canPlay={action.canPlay}
                  accessCue={action.description}
                  target={`cover:${track.id}`}
                  onIntent={roomGuest ? undefined : () => onTrackIntent(track)}
                  onActivate={() => {
                    rememberTarget(`cover:${track.id}`);
                    if (action.canPlay) onPlayTrack(track);
                    else onOpenTrack(track);
                  }}
                />
                <div className='catalogue-card-copy'>
                  <button
                    className='catalogue-card-open'
                    type='button'
                    data-testid='track-card-open'
                    data-catalog-target={`track:${track.id}`}
                    aria-label={t('Open {title} by {artist}, {access}', { title, artist, access: action.description })}
                    onClick={() => {
                      rememberTarget(`track:${track.id}`);
                      void onOpenTrack(track);
                    }}
                  >
                    {title}
                  </button>
                  {lagonEnabled && (
                    <button
                      className='catalogue-options'
                      type='button'
                      aria-haspopup='dialog'
                      aria-label={t('Options for {title}', { title })}
                      title={t('Options for {title}', { title })}
                      data-catalog-target={`options:${track.id}`}
                      onClick={event => {
                        event.currentTarget.focus({ preventScroll: true });
                        rememberTarget(`options:${track.id}`);
                        onOptions(track);
                      }}
                    >
                      <Ellipsis size={20} />
                    </button>
                  )}
                  <button
                    className='artist-text-button'
                    type='button'
                    data-catalog-target={`artist:${track.id}`}
                    onClick={() => {
                      rememberTarget(`artist:${track.id}`);
                      onOpenArtist(track.artist, track.id);
                    }}
                  >
                    {artist}
                  </button>
                  {(!lagonEnabled || action.ownRelease || track.accessMode !== 'free' || action.status !== 'known') && (
                    <div className='catalogue-card-footer'>
                      <span className='catalogue-card-access' data-access={action.canPlay ? 'open' : 'locked'} aria-hidden='true'>
                        {action.short}
                      </span>
                      <button
                        className='catalogue-details-trigger'
                        type='button'
                        aria-label={t('About {title}', { title })}
                        title={t('About this release')}
                        onClick={() => setDetailsId(track.id)}
                      >
                        <Info size={18} />
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })
        ) : query ? (
          <div className='catalogue-empty'>
            <Search size={20} />
            <span>{t('No tracks match “{query}”. Try another title or artist.', { query })}</span>
          </div>
        ) : catalogStatus === 'Loading registry catalog' ? (
          <DotBirth size='panel' label={t('Finding the music…')} />
        ) : onlySaved ? (
          <div className='catalogue-empty'>
            {favorites?.ids.size
              ? t('Your saved tracks are currently unavailable in this catalog.')
              : t('Choose Save while listening or in a track’s options to keep it here.')}
          </div>
        ) : (
          <div className='catalogue-empty'>
            <Library size={20} />
            <span>{t.known(catalogStatus)}</span>
          </div>
        )}
      </div>
      {detailsTrack && (
        <ReleaseDetailsDialog
          track={detailsTrack}
          termsKnown={terms[detailsTrack.id].status === 'known'}
          ownRelease={terms[detailsTrack.id].ownRelease}
          nativePaymentSymbol={nativePaymentSymbol}
          onClose={() => setDetailsId(null)}
        />
      )}
    </div>
  );
});
