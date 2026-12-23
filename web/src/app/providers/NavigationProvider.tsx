// Navigation provider - owns the shell's view/route state (which page is active,
// whether the artist portal is open, which public artist profile is being viewed,
// and the desktop rail collapse) plus the history integration (navigateToView,
// openArtistStudio, and the popstate listener). Pulled out of App.tsx so route
// state stops being threaded into useCatalog/useSession and the views. Route
// intent also retires delayed player captures before touching state/history.
// Fail closed: the accessor throws outside the provider.

import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import {
  SHEET_HISTORY_KEY,
  historyStateObject,
  initialView,
  isArtistPortalPath,
  viewFromHistoryState,
  withoutRoomInvitation,
  type NavigationOptions
} from '../routing';
import { handleSheetHistoryPop } from '../sheetHistory';
import { getInitialRoomCode } from '../../features/rooms/roomState';
import { animatePlayerNavigation, invalidatePlayerNavigation } from '../../features/player/playerMotion';
import type { View } from '../../shared/types';

// Invalidate at intent time, even if the destination equals the current route.
// Waiting for an effect would let a delayed capture push stale history first.
function useNavigationState<T>(initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState(initial);
  const setRouteValue = useCallback((next: SetStateAction<T>) => {
    invalidatePlayerNavigation();
    setValue(next);
  }, []);
  return [value, setRouteValue];
}

function getInitialView(): View {
  return initialView(Boolean(getInitialRoomCode()));
}

function artistBackLabel(view: View) {
  if (view === 'you') return 'Back to collection';
  return view === 'player' ? 'Back to listening' : 'Back to discovery';
}

type NavigationValue = {
  activeView: View;
  setActiveView: Dispatch<SetStateAction<View>>;
  isArtistPortal: boolean;
  setIsArtistPortal: Dispatch<SetStateAction<boolean>>;
  publicArtistName: string | null;
  setPublicArtistName: Dispatch<SetStateAction<string | null>>;
  artistTrackId?: string;
  openArtistProfile: (name: string, trackId?: string) => void;
  closeArtistProfile: () => void;
  artistReturnLabel: string;
  railCollapsed: boolean;
  setRailCollapsed: Dispatch<SetStateAction<boolean>>;
  navigateToView: (nextView: View, options?: NavigationOptions) => void;
  openArtistStudio: () => void;
  clearRoomLink: () => void;
};

const NavigationContext = createContext<NavigationValue | null>(null);

export function NavigationProvider({ children }: { children: ReactNode }) {
  const [activeView, setActiveView] = useNavigationState<View>(() => getInitialView());
  const [isArtistPortal, setIsArtistPortal] = useNavigationState(() => isArtistPortalPath(window.location.pathname));
  const [publicArtistName, setPublicArtistName] = useNavigationState<string | null>(null);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [artistTrackId, setArtistTrackId] = useState<string>();
  // Only position the route that actually committed. Music restores its own
  // place in the catalog, and the player aligns its stage below the header.
  useLayoutEffect(() => {
    if (isArtistPortal || publicArtistName || activeView === 'you' || activeView === 'rooms') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [activeView, isArtistPortal, publicArtistName]);
  const [artistReturnLabel, setArtistReturnLabel] = useState('Back to discovery');
  const artistOrigin = useRef<{ top: number; name: string; view: View; trackId?: string } | null>(null);
  const restoreArtistOrigin = useCallback(() => {
    const origin = artistOrigin.current;
    artistOrigin.current = null;
    setPublicArtistName(null);
    if (origin && (origin.view === 'player' || origin.view === 'you'))
      requestAnimationFrame(() => {
        // A newer navigation wins over this presentation-only scroll restoration.
        const main = document.querySelector('#main-content.content-' + origin.view);
        if (!main || main.querySelector('.artist-profile-view')) return;
        window.scrollTo({ top: origin.top, behavior: 'instant' });
        const trigger = Array.from(main.querySelectorAll('button')).find(button =>
          origin.view === 'you' && origin.trackId ? button.dataset.artistTrack === origin.trackId : button.textContent?.trim() === origin.name
        );
        trigger?.focus({ preventScroll: true });
      });
  }, [setPublicArtistName]);
  const openArtistProfile = useCallback(
    (name: string, trackId?: string) => {
      const top = window.scrollY;
      // A contextual sheet hands its transient entry to the artist visit.
      // Do this at intent time: sheet cleanup must not pop a deferred animation.
      const replacingSheet = window.history.state?.[SHEET_HISTORY_KEY] !== undefined;
      const origin = { top, name, view: activeView, trackId };
      const nextState = { ...historyStateObject(window.history.state), dotifyView: activeView, dotifyArtist: name, dotifyArtistOrigin: origin };
      if (replacingSheet) window.history.replaceState(nextState, '', window.location.href);
      else window.history.pushState(nextState, '', window.location.href);
      animatePlayerNavigation('inspect', () => {
        artistOrigin.current = origin;
        setArtistReturnLabel(artistBackLabel(activeView));
        setArtistTrackId(trackId);
        setPublicArtistName(name);
      });
    },
    [activeView, setPublicArtistName]
  );
  const closeArtistProfile = useCallback(() => {
    // Popstate applies the reverse motion; one history entry represents this visit.
    if (historyStateObject(window.history.state).dotifyArtist) window.history.back();
    else animatePlayerNavigation('return', restoreArtistOrigin);
  }, [restoreArtistOrigin]);

  const navigateToView = useCallback(
    (nextView: View, options: NavigationOptions = {}) => {
      const leavingArtistPortal = isArtistPortal || isArtistPortalPath(window.location.pathname);
      artistOrigin.current = null;
      setPublicArtistName(null);
      setActiveView(nextView);
      if (leavingArtistPortal) setIsArtistPortal(false);
      const nextState: Record<string, unknown> = { ...historyStateObject(window.history.state), dotifyView: nextView };
      delete nextState.dotifyArtist;
      delete nextState.dotifyArtistOrigin;
      const nextUrl = leavingArtistPortal ? '/' : options.clearRoomLink ? withoutRoomInvitation(window.location.href) : window.location.href;
      if (options.replace || (!leavingArtistPortal && activeView === nextView)) {
        window.history.replaceState(nextState, '', nextUrl);
        return;
      }
      window.history.pushState(nextState, '', nextUrl);
    },
    [activeView, isArtistPortal, setActiveView, setIsArtistPortal, setPublicArtistName]
  );

  const clearRoomLink = useCallback(() => {
    invalidatePlayerNavigation();
    window.history.replaceState(historyStateObject(window.history.state), '', withoutRoomInvitation(window.location.href));
  }, []);

  const openArtistStudio = useCallback(() => {
    artistOrigin.current = null;
    setPublicArtistName(null);
    setIsArtistPortal(true);
    const nextState: Record<string, unknown> = { ...historyStateObject(window.history.state), dotifyView: activeView };
    delete nextState.dotifyArtist;
    delete nextState.dotifyArtistOrigin;
    if (isArtistPortal) {
      window.history.replaceState(nextState, '', '/artists');
    } else {
      window.history.pushState(nextState, '', '/artists');
    }
  }, [activeView, isArtistPortal, setIsArtistPortal, setPublicArtistName]);

  // Seed the current history entry and keep view/portal state in sync with the
  // browser back/forward buttons.
  const historySeeded = useRef(false);
  useLayoutEffect(() => {
    // The catalog/player restore their own context after route rendering. Native
    // Back restoration can otherwise overwrite that position after popstate,
    // especially when a live Room shelf has changed the previous page's height.
    const previousScrollRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    // Seed before child passive effects can auto-join a remembered-name Room.
    // StrictMode replay must not overwrite the player entry created by that join.
    if (!historySeeded.current) {
      historySeeded.current = true;
      const initialState = historyStateObject(window.history.state);
      delete initialState.dotifyArtist;
      delete initialState.dotifyArtistOrigin;
      window.history.replaceState({ ...initialState, dotifyView: getInitialView() }, '', window.location.href);
    }
    const onPopState = (event: PopStateEvent) => {
      // A late sheet cleanup leaves the current route and any pending capture intact.
      if (handleSheetHistoryPop()) return;
      const artist = historyStateObject(event.state).dotifyArtist;
      if (typeof artist === 'string') {
        animatePlayerNavigation('inspect', () => {
          const view = viewFromHistoryState(event.state, getInitialView());
          const origin = historyStateObject(event.state).dotifyArtistOrigin as { top?: unknown; trackId?: unknown } | undefined;
          setArtistTrackId(typeof origin?.trackId === 'string' ? origin.trackId : undefined);
          artistOrigin.current = {
            name: artist,
            top: typeof origin?.top === 'number' && Number.isFinite(origin.top) ? origin.top : 0,
            view,
            trackId: typeof origin?.trackId === 'string' ? origin.trackId : undefined
          };
          setArtistReturnLabel(artistBackLabel(view));
          setActiveView(view);
          setPublicArtistName(artist);
        });
        return;
      }
      if (artistOrigin.current) {
        animatePlayerNavigation('return', () => {
          setIsArtistPortal(isArtistPortalPath(window.location.pathname));
          setActiveView(viewFromHistoryState(event.state, getInitialView()));
          restoreArtistOrigin();
        });
        return;
      }
      setPublicArtistName(null);
      setIsArtistPortal(isArtistPortalPath(window.location.pathname));
      setActiveView(viewFromHistoryState(event.state, getInitialView()));
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.history.scrollRestoration = previousScrollRestoration;
      invalidatePlayerNavigation();
    };
  }, [setActiveView, setIsArtistPortal, setPublicArtistName, restoreArtistOrigin]);

  const value = useMemo<NavigationValue>(
    () => ({
      activeView,
      setActiveView,
      isArtistPortal,
      setIsArtistPortal,
      publicArtistName,
      artistTrackId,
      setPublicArtistName,
      openArtistProfile,
      closeArtistProfile,
      artistReturnLabel,
      railCollapsed,
      setRailCollapsed,
      navigateToView,
      openArtistStudio,
      clearRoomLink
    }),
    [
      activeView,
      isArtistPortal,
      publicArtistName,
      artistTrackId,
      artistReturnLabel,
      railCollapsed,
      setActiveView,
      setIsArtistPortal,
      setPublicArtistName,
      navigateToView,
      openArtistStudio,
      clearRoomLink,
      openArtistProfile,
      closeArtistProfile
    ]
  );

  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}

export function useNavigation(): NavigationValue {
  const value = useContext(NavigationContext);
  if (!value) throw new Error('useNavigation must be used within a NavigationProvider.');
  return value;
}
