import { useArtistMonthCopy } from '../../i18n/artistMonth';
import { useEffect, useState } from 'react';
import { useCatalogContext } from '../../app/providers/CatalogProvider';
import { useNavigation } from '../../app/providers/NavigationProvider';
import { useSessionContext } from '../../app/providers/SessionProvider';
import { pilotAccess, pilotNow, usePilot } from './pilot';
import { periods } from './month';
import { EndOfCoverage, playbackCoverage, reminderLead, subscriptionDate } from './SubscriptionCoverage';

// Only the local producer enforces a grant. A remote guest receives audio
// over WebRTC and never needs to hold, fetch or advertise an entitlement.
export function PlaybackLease() {
  const copy = useArtistMonthCopy();
  const pilot = usePilot();
  const catalog = useCatalogContext();
  const session = useSessionContext();
  const { activeView, isArtistPortal, publicArtistName } = useNavigation();
  const [notice, setNotice] = useState<{ artist: string; end: number; item?: ReturnType<typeof playbackCoverage> }>();
  useEffect(() => {
    if (!pilot || session.mode === 'listener') return;
    let timer: number;
    const audio = catalog.localAudioRef.current;
    const check = () => {
      clearTimeout(timer);
      const now = pilotNow();
      const track = catalog.allCatalogTracks.find(t => t.hash === catalog.trackInfo?.hash && t.id === catalog.trackInfo.runtimeAddress + ':' + t.hash);
      const selected = catalog.allCatalogTracks.find(t => t.id === catalog.selectedTrackId);
      const displayed = track && catalog.audioSource ? track : selected;
      const playing = displayed && playbackCoverage(pilot, displayed, now);
      let next = Infinity;
      let warning: typeof notice;
      for (const offer of pilot.offers) {
        const orders = periods(pilot.book, offer).filter(o => o.status === 'active');
        // An early renewal can cover a different selection.
        for (const order of orders) if (order.end > now) next = Math.min(next, order.end - now);
        const item = displayed?.artistAddress === offer.artist && displayed.id === offer.runtime + ':' + displayed.hash ? playing : undefined;
        const end = item?.end ?? orders[orders.length - 1]?.end;
        if (!end || end <= now) continue;
        const remaining = end - now;
        const lead = reminderLead(pilot, offer.artist);
        if (remaining <= lead && (item || !warning?.item)) warning = { artist: offer.name, end, item };
        next = Math.min(next, remaining > lead ? remaining - lead : remaining);
      }
      if (track && catalog.audioSource && !pilotAccess(track)) {
        audio?.pause();
        session.emitPlayerState(true);
        catalog.clearPlayback();
        session.setLocalStreamReady(false);
        const gate = catalog.buildAccessGateInfo(track);
        catalog.setAccessGate(
          session.mode === 'host' && session.roomId
            ? { ...gate, hint: 'Simulation only. Your room stays open. Choose another available track to keep listening together.' }
            : gate
        );
      }
      setNotice(previous =>
        previous?.artist === warning?.artist &&
        previous?.end === warning?.end &&
        previous?.item?.release === warning?.item?.release &&
        previous?.item?.continues === warning?.item?.continues &&
        previous?.item?.withCopy === warning?.item?.withCopy
          ? previous
          : warning
      );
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
  // The expanded player shows the track's own deadline next to its credit.
  // Keep the reminder when the same audio continues under another page.
  const inline = activeView === 'player' && !isArtistPortal && !publicArtistName;
  return session.mode !== 'listener' && notice && !inline ? (
    <div role='status' className='month-notice'>
      {notice.item ? (
        <>
          {notice.item.release.title} · <EndOfCoverage coverage={notice.item} />
        </>
      ) : (
        copy('{artist} · Your month ends {date}. Renew from My artists.', { artist: notice.artist, date: subscriptionDate(notice.end, copy.locale) })
      )}
    </div>
  ) : null;
}
