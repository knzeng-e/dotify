import { useArtistMonthCopy } from '../../i18n/artistMonth';
import { useEffect, useState } from 'react';
import { useCatalogContext } from '../../app/providers/CatalogProvider';
import { useSessionContext } from '../../app/providers/SessionProvider';
import { pilotAccess, pilotNow, usePilot } from './pilot';
import { periods } from './month';

// Only the local producer enforces a grant. A remote guest receives audio
// over WebRTC and never needs to hold, fetch or advertise an entitlement.
export function PlaybackLease() {
  const copy = useArtistMonthCopy();
  const pilot = usePilot();
  const catalog = useCatalogContext();
  const session = useSessionContext();
  const [notice, setNotice] = useState<{ artist: string; end: number }>();
  useEffect(() => {
    if (!pilot || session.mode === 'listener') return;
    let timer: number;
    const audio = catalog.localAudioRef.current;
    const check = () => {
      clearTimeout(timer);
      const now = pilotNow();
      let next = Infinity;
      let warning: typeof notice;
      for (const offer of pilot.offers) {
        const orders = periods(pilot.book, offer).filter(o => o.status === 'active');
        // An early renewal can cover a different selection.
        for (const order of orders) if (order.end > now) next = Math.min(next, order.end - now);
        const end = orders[orders.length - 1]?.end;
        if (!end || end <= now) continue;
        const remaining = end - now;
        const lead = pilot.reminders.includes(offer.artist) ? 86400000 : 60000;
        if (remaining <= lead) warning = { artist: offer.name, end };
        next = Math.min(next, remaining > lead ? remaining - lead : remaining);
      }
      const track = catalog.allCatalogTracks.find(t => t.hash === catalog.trackInfo?.hash && t.id === catalog.trackInfo.runtimeAddress + ':' + t.hash);
      if (track && catalog.audioSource && !pilotAccess(track)) {
        audio?.pause();
        session.emitPlayerState(true);
        catalog.clearPlayback();
        session.setLocalStreamReady(false);
        catalog.setAccessGate(catalog.buildAccessGateInfo(track));
      }
      setNotice(previous => (previous?.artist === warning?.artist && previous?.end === warning?.end ? previous : warning));
      if (next < Infinity) timer = window.setTimeout(refresh, Math.min(next, 2147483647));
    };
    const refresh = () => {
      catalog.setCatalogAccessByTrackId(Object.fromEntries(catalog.catalogTracks.map(t => [t.id, pilotAccess(t)])));
      check();
    };
    check();
    audio?.addEventListener('play', check);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(timer);
      audio?.removeEventListener('play', check);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [pilot, catalog, session]);
  return session.mode !== 'listener' && notice ? (
    <div role='status' className='month-notice'>
      {copy('{artist} · Your month ends {date}. Renew from My artists.', { artist: notice.artist, date: new Date(notice.end).toLocaleString(copy.locale) })}
    </div>
  ) : null;
}
