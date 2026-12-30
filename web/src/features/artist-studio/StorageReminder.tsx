import { useEffect, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { useWalletContext } from '../../app/providers/WalletProvider';
import { createCopy } from '../../i18n/language';
import { resolveRoomContributionSessionToken } from '../donations/roomContributionSession';
import { storageReminders } from './storagePlan';

const useCopy = createCopy({
  'Some files need recovery. Open Studio to check your tracks.': 'Certains fichiers sont à restaurer. Vérifie tes titres dans le Studio.',
  'Check your storage in Studio.': 'Vérifie la conservation de tes titres dans le Studio.',
  'Review storage by {date}.': 'Conservation à vérifier avant le {date}.',
  'Tracks to review · {count}': 'Titres à vérifier · {count}'
});
const url = import.meta.env.VITE_DOTIFY_API_URL?.replace(/\/$/, '');
export function StorageReminder({ runtime }: { runtime: string }) {
  const { connectedWallet: wallet, expectedChainId } = useWalletContext();
  const t = useCopy();
  const [alerts, setAlerts] = useState<ReturnType<typeof storageReminders>>([]);
  const token = resolveRoomContributionSessionToken({ hostAccount: wallet?.evmAddress, hostSigner: wallet?.keyRequestSigner, expectedChainId });
  useEffect(() => {
    if (!token || !url) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    void fetch(url + '/api/artist/availability', {
      headers: { authorization: 'Bearer ' + token },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)])
    })
      .then(async res => {
        const rows = res.ok ? storageReminders(await res.json(), Date.now()).filter(r => r.runtime === runtime.toLowerCase()) : [];
        if (controller.signal.aborted) return;
        setAlerts(rows);
        if (rows.length) timer = setTimeout(() => setAlerts([]), Math.max(0, rows[0].observedAt + 600000 - Date.now()));
      })
      .catch(() => {
        if (!controller.signal.aborted) setAlerts([]);
      });
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [token, runtime]);
  const first = alerts[0];
  if (!token || !first) return null;
  const message =
    first.status === 'recover'
      ? t('Some files need recovery. Open Studio to check your tracks.')
      : first.reviewWindow && first.until && first.status === 'scheduled'
        ? t('Review storage by {date}.', { date: new Intl.DateTimeFormat(t.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(first.until) })
        : t('Check your storage in Studio.');
  return (
    <p className='artist-storage-reminder' role='status'>
      <CalendarClock size={18} aria-hidden />
      <span>
        {message}
        {alerts.length > 1 && (
          <>
            {' '}
            <strong>{t('Tracks to review · {count}', { count: alerts.length })}</strong>
          </>
        )}
      </span>
    </p>
  );
}
