import { trackReading, type Reading } from '../../features/artist-studio/trackReading';
import { requestArtistStorage, type StorageRequest } from '../../features/artist-studio/productStorage';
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
  const [request, setRequest] = useState<StorageRequest | 'busy' | null>(null);
  const signer = wallet.connectedWallet?.keyRequestSigner;
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!reading || typeof reading === 'string') return;
    const expires = Math.min(
      reading.observedAt + 600000,
      reading.status === 'scheduled' || reading.status === 'setting-up' || reading.status === 'approval' || reading.status === 'allowance'
        ? reading.until!
        : Infinity
    );
    const timer = setTimeout(() => setReading('unknown'), Math.max(0, expires - Date.now()));
    return () => clearTimeout(timer);
  }, [reading]);
  async function check() {
    const controller = new AbortController();
    active.current?.abort();
    active.current = controller;
    setRequest(null);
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
  const mayAsk =
    wallet.connectedWallet?.method === 'product-host' &&
    wallet.expectedChainId === 420420417 &&
    signer?.signatureScheme === 'product-sr25519-v1' &&
    import.meta.env.VITE_DOTIFY_ARTIST_ALLOWANCE === 'true';
  async function ask() {
    if (
      !mayAsk ||
      request ||
      !reading ||
      typeof reading === 'string' ||
      reading.status !== 'allowance' ||
      reading.observedAt + 600000 <= Date.now() ||
      !reading.until ||
      reading.until <= Date.now()
    )
      return;
    const controller = new AbortController();
    active.current?.abort();
    active.current = controller;
    setRequest('busy');
    const result = await requestArtistStorage(signer, controller.signal);
    if (!controller.signal.aborted) setRequest(result);
  }
  const message = request
    ? request === 'busy'
      ? t('Check your wallet…')
      : request === 'check-again'
        ? t('Request accepted. Check again after the network confirms. Renewal still needs approval.')
        : request === 'declined'
          ? t('Request declined. Your track is unchanged.')
          : request === 'changed'
            ? t('Your account changed. Check again.')
            : request === 'unavailable'
              ? t('This wallet cannot request storage here.')
              : t('Request unconfirmed. Check your account before trying again.')
    : !reading
      ? t('Check the renewal plan for this track. Your wallet may ask you to sign in.')
      : reading === 'busy'
        ? t('Checking…')
        : reading === 'unknown'
          ? t('We couldn’t confirm the schedule. Try again later.')
          : reading.status === 'scheduled'
            ? t('Auto-renewal is active. Review by {date}. Keep your storage allowance current.', {
                date: new Intl.DateTimeFormat(t.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(reading.until!)
              })
            : reading.status === 'ended'
              ? t('Review date reached. Check your account before extending or stopping renewal.')
              : reading.status === 'allowance'
                ? t('Your artist account needs a storage allowance. Requesting it won’t publish or renew any tracks.')
                : reading.status === 'approval'
                  ? t('Renewal still needs your approval. Checking here never spends your allowance.')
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
        {mayAsk && !request && reading && typeof reading !== 'string' && reading.status === 'allowance' && (
          <button className='secondary-action compact-action' type='button' onClick={() => void ask()}>
            {t('Request storage')}
          </button>
        )}
      </div>
      <button className='secondary-action compact-action' type='button' onClick={() => void check()} disabled={reading === 'busy' || request === 'busy'}>
        {t('Check renewal')}
      </button>
    </section>
  );
}
