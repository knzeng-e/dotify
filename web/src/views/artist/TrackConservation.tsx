import { trackReading, type Reading } from '../../features/artist-studio/trackReading';
import { CalendarClock } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useWalletContext } from '../../app/providers';
import { artistVisitSession } from '../../features/artist-studio/artistVisitSession';
import { useStudioCopy } from '../../i18n/studioViews';

const url = import.meta.env.VITE_DOTIFY_API_URL?.replace(/\/$/, '');
export const conservationEnabled = Boolean(url && import.meta.env.VITE_DOTIFY_ARTIST_RENEWALS === 'true');
export function TrackConservation({ runtime, hash }: { runtime: string; hash: string }) {
  const wallet = useWalletContext();
  const identity = wallet.connectedWallet;
  if (!identity?.evmAddress || !wallet.expectedChainId) return null;
  return (
    <ReadingPanel
      key={[runtime, hash, identity.evmAddress, wallet.expectedChainId, identity.keyRequestSigner?.signatureScheme].join(':')}
      runtime={runtime}
      hash={hash}
    />
  );
}

function ReadingPanel({ runtime, hash }: { runtime: string; hash: string }) {
  const wallet = useWalletContext(),
    t = useStudioCopy();
  const [reading, setReading] = useState<Reading | 'busy' | 'unknown' | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!reading || typeof reading === 'string') return;
    const expires = Math.min(reading.observedAt + 600000, reading.status === 'scheduled' || reading.status === 'setting-up' ? reading.until! : Infinity);
    const timer = setTimeout(() => setReading('unknown'), Math.max(0, expires - Date.now()));
    return () => clearTimeout(timer);
  }, [reading]);
  async function check() {
    const controller = new AbortController();
    active.current?.abort();
    active.current = controller;
    setReading('busy');
    try {
      const token = await artistVisitSession({
        account: wallet.connectedWallet?.evmAddress,
        signer: wallet.connectedWallet?.keyRequestSigner,
        chainId: wallet.expectedChainId,
        getWalletClient: wallet.getActiveWalletClient
      });
      if (controller.signal.aborted) return;
      const response = await fetch(url + '/api/artist/availability', {
        headers: { authorization: 'Bearer ' + token },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)])
      });
      const result = response.ok ? trackReading(await response.json(), runtime, hash, Date.now()) : null;
      if (!controller.signal.aborted) setReading(result ?? 'unknown');
    } catch {
      if (!controller.signal.aborted) setReading('unknown');
    }
  }
  const message = !reading
    ? t('Check the renewal plan for this track. Your wallet may ask you to sign in.')
    : reading === 'busy'
      ? t('Checking…')
      : reading === 'unknown'
        ? t('We couldn’t confirm the schedule. Try again later.')
        : reading.status === 'scheduled'
          ? t('Automatic renewal is on. The plan runs through {date}.', {
              date: new Intl.DateTimeFormat(t.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(reading.until!)
            })
          : reading.status === 'ended'
            ? t('The plan has ended. Contact Dotify to extend it.')
            : reading.status === 'setting-up'
              ? t('We’re setting up renewal. Check back soon.')
              : reading.status === 'recover'
                ? t('Some files need restoring. Keep your original and contact Dotify.')
                : t('Renewal needs attention. Contact Dotify before uploading again.');
  return (
    <section className='track-conservation'>
      <div>
        <h4>
          <CalendarClock size={17} aria-hidden />
          {t('Track storage')}
        </h4>
        <p role='status'>{message}</p>
      </div>
      <button className='secondary-action compact-action' type='button' onClick={() => void check()} disabled={reading === 'busy'}>
        {t('Check renewal')}
      </button>
    </section>
  );
}
