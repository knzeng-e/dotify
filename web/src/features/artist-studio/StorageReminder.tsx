import { useLayoutEffect, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { useWalletContext } from '../../app/providers/WalletProvider';
import { createCopy } from '../../i18n/language';
import { resolveRoomContributionSessionToken } from '../donations/roomContributionSession';
import { storageReminders } from './storagePlan';

const useCopy = createCopy({
  'Some files need recovery. Open Studio to check your tracks.': 'Certains fichiers sont à restaurer. Vérifie tes titres dans le Studio.',
  'Check your storage in Studio.': 'Vérifie la conservation de tes titres dans le Studio.',
  'Check your allowance in Studio.': 'Vérifie ton quota dans le Studio.',
  'Review date reached. Renewals may continue.': 'Échéance atteinte. Les renouvellements peuvent continuer.',
  'Review storage by {date}.': 'Conservation à vérifier avant le {date}.',
  'Tracks to review · {count}': 'Titres à vérifier · {count}'
});
const url = import.meta.env.VITE_DOTIFY_API_URL?.replace(/\/$/, '');

export function useStorageReminders(runtime: string) {
  const { connectedWallet: wallet, expectedChainId } = useWalletContext();
  const [alerts, setAlerts] = useState<ReturnType<typeof storageReminders> | null>(null);
  const hostAccount = wallet?.evmAddress;
  const hostSigner = wallet?.keyRequestSigner;
  const token = resolveRoomContributionSessionToken({ hostAccount, hostSigner, expectedChainId });
  useLayoutEffect(() => {
    // Clear the previous private view before painting a different session.
    setAlerts(null);
    if (!token || !url) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let rows: ReturnType<typeof storageReminders> = [];
    const refresh = () => {
      if (controller.signal.aborted) return;
      clearTimeout(timer);
      if (resolveRoomContributionSessionToken({ hostAccount, hostSigner, expectedChainId }) !== token) {
        controller.abort();
        setAlerts(null);
        return;
      }
      const now = Date.now();
      const current = rows.filter(row => row.observedAt <= now && now < row.expiresAt);
      if (current.length !== rows.length) rows = current;
      setAlerts(rows);
      // The session lookup exposes no expiry. Recheck it locally while idle.
      if (rows.length) timer = setTimeout(refresh, Math.min(60_000, ...rows.map(row => row.expiresAt - now)));
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('storage', refresh);
    void fetch(url + '/api/artist/availability', {
      headers: { authorization: 'Bearer ' + token },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)])
    })
      .then(async res => {
        rows = res.ok ? storageReminders(await res.json(), Date.now()).filter(r => r.runtime === runtime.toLowerCase()) : [];
        refresh();
      })
      .catch(() => {
        if (!controller.signal.aborted) setAlerts(null);
      });
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [token, runtime, hostAccount, hostSigner, expectedChainId]);
  if (!token || !alerts?.length) return null;
  const first = alerts[0];
  const tracks = alerts.filter(row => row.status !== 'grant');
  // A new estimate can warn about a remaining recording while renewals
  // still need checking for one whose review date has already passed.
  const reached = first.status === 'ended' || (first.status === 'grant' && tracks.some(row => row.status === 'ended'));
  const upcoming = tracks.filter(row => row.status === 'scheduled' && row.reviewWindow);
  const dated = first.status === 'grant' && upcoming.length === 1 ? upcoming[0] : first;
  const reviewBy = dated.status === 'scheduled' && dated.reviewWindow ? dated.until : null;
  return { first, count: tracks.length, reviewBy, reached };
}

export function StorageReminder({ runtime }: { runtime: string }) {
  const t = useCopy();
  const reminder = useStorageReminders(runtime);
  if (!reminder) return null;
  const { first, count, reviewBy, reached } = reminder;
  const date = reviewBy && t('Review storage by {date}.', { date: new Intl.DateTimeFormat(t.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(reviewBy) });
  function message() {
    if (first.status === 'recover') return t('Some files need recovery. Open Studio to check your tracks.');
    const notices = [reached && t('Review date reached. Renewals may continue.'), first.status === 'grant' && t('Check your allowance in Studio.'), date];
    return notices.filter(Boolean).join(' ') || t('Check your storage in Studio.');
  }
  return (
    <p className='artist-storage-reminder' role='status'>
      <CalendarClock size={18} aria-hidden />
      <span>
        {message()}
        {count > 1 && (
          <>
            {' '}
            <strong>{t('Tracks to review · {count}', { count })}</strong>
          </>
        )}
      </span>
    </p>
  );
}
