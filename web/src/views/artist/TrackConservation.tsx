import { draftReading, trackReading, type DraftReading, type Reading } from '../../features/artist-studio/trackReading';
import { requestArtistStorage, type StorageRequest } from '../../features/artist-studio/productStorage';
import { CalendarClock } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useWalletContext } from '../../app/providers';
import { artistVisitSession } from '../../features/artist-studio/artistVisitSession';
import { useStudioCopy } from '../../i18n/studioViews';
import { estimateDeadline, readStoragePlan, releaseDeadline, type StoragePlan } from '../../features/artist-studio/storagePlan';
import { StoragePlanPanel } from './StoragePlanPanel';
import { CoverageDetails } from './CoverageDetails';

const url = import.meta.env.VITE_DOTIFY_API_URL?.replace(/\/$/, '');
export const conservationEnabled = Boolean(url && import.meta.env.VITE_DOTIFY_ARTIST_RENEWALS === 'true');
export const draftConservationEnabled = conservationEnabled && import.meta.env.VITE_DOTIFY_ARTIST_ALLOWANCE === 'true';
const Trial = import.meta.env.VITE_DOTIFY_ARTIST_STORAGE_TRIAL === 'true' ? lazy(() => import('../../features/artist-studio/storage-trial/panel')) : null;
type Target = { runtime: string; hash?: string; draftHash?: string };
export function TrackConservation({ runtime, hash, draftHash }: Target) {
  const wallet = useWalletContext();
  const identity = wallet.connectedWallet;
  if (!identity?.evmAddress || !wallet.expectedChainId) return null;
  return (
    <ReadingPanel
      key={[
        runtime,
        hash,
        draftHash,
        identity.evmAddress,
        wallet.expectedChainId,
        identity.keyRequestSigner?.signatureScheme,
        identity.method,
        identity.keyRequestSigner?.signatureScheme === 'product-sr25519-v1' ? identity.keyRequestSigner.productPublicKey : undefined
      ].join(':')}
      runtime={runtime}
      hash={hash}
      draftHash={draftHash}
    />
  );
}

function ReadingPanel({ runtime, hash, draftHash }: Target) {
  const wallet = useWalletContext(),
    t = useStudioCopy();
  const [reading, setReading] = useState<Reading | DraftReading | 'waiting' | 'busy' | 'unknown' | 'released' | null>(null);
  const [request, setRequest] = useState<StorageRequest | 'busy' | null>(null);
  const signer = wallet.connectedWallet?.keyRequestSigner;
  const afterAllocation = useRef(0);
  const afterRelease = useRef(0);
  const active = useRef<AbortController | null>(null);
  const [plan, setPlan] = useState<StoragePlan | null>(null);
  const [estimateUntil, setEstimateUntil] = useState(Infinity);
  const [trialProjection, setTrialProjection] = useState<unknown>(null);
  const [saving, setSaving] = useState<'busy' | 'failed' | null>(null);
  const target = (hash ?? draftHash)?.toLowerCase();
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!reading || typeof reading === 'string') return;
    const expires = Math.min(
      reading.observedAt + 600000,
      estimateUntil,
      plan?.held?.holdUntil ?? Infinity,
      'until' in reading &&
        (reading.status === 'scheduled' || reading.status === 'setting-up' || reading.status === 'approval' || reading.status === 'allowance')
        ? reading.until!
        : Infinity
    );
    const expire = () => {
      if (Date.now() >= expires || Date.now() < reading.observedAt) setReading('unknown');
    };
    const timer = setTimeout(() => setReading('unknown'), Math.max(0, expires - Date.now()));
    document.addEventListener('visibilitychange', expire);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', expire);
    };
  }, [reading, plan, estimateUntil]);
  async function check() {
    const controller = new AbortController();
    active.current?.abort();
    active.current = controller;
    setRequest(null);
    setReading('busy');
    setPlan(null);
    setEstimateUntil(Infinity);
    setTrialProjection(null);
    setSaving(null);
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
      const data = response.ok ? await response.json() : null;
      const result = hash ? trackReading(data, runtime, hash, Date.now()) : draftReading(data, runtime, Date.now());
      if (!controller.signal.aborted) {
        // A successful release invalidates the displayed choices even if an
        // earlier API still reports the same monitor observation as available.
        if (result?.status === 'fits' && result.observedAt <= afterRelease.current) {
          setReading('released');
          return;
        }
        if (!result || result.observedAt <= afterAllocation.current) {
          setReading(result ? 'waiting' : 'unknown');
          return;
        }
        const next = target && result.observedAt > afterRelease.current ? readStoragePlan(data, runtime, target, !!hash, Date.now()) : null;
        if (next?.options.some(o => o.reviewGrant !== undefined) || ('coverage' in result && result.coverage?.budget)) {
          const deadline = estimateDeadline(data, runtime, result.observedAt);
          if (deadline <= Date.now()) {
            setReading('unknown');
            return;
          }
          setEstimateUntil(deadline);
        }
        setReading(result);
        setPlan(next);
        if (Trial && !hash && !draftHash && data?.trials) setTrialProjection(data);
      }
    } catch {
      if (!controller.signal.aborted) setReading('unknown');
    }
  }
  async function savePlan(action: 'reserve' | 'extend' | 'release', months: 6 | 12) {
    if (!plan || !target || saving === 'busy' || request) return;
    const controller = new AbortController();
    active.current?.abort();
    active.current = controller;
    setSaving('busy');
    const checkDeadline = () => {
      const now = Date.now();
      if (
        now < plan.observedAt ||
        now >= plan.observedAt + 600000 ||
        now >= estimateUntil ||
        now >= (plan.held?.holdUntil ?? Infinity) ||
        (plan.previousUntil !== null && now >= plan.previousUntil)
      )
        throw Error();
    };
    try {
      checkDeadline();
      const holdUntil = action === 'release' ? releaseDeadline(plan, target, months) : undefined;
      if (holdUntil === null) throw Error();
      const token = await artistVisitSession({
        account: wallet.connectedWallet?.evmAddress,
        signer,
        chainId: wallet.expectedChainId,
        getWalletClient: wallet.getActiveWalletClient
      });
      if (controller.signal.aborted) return;
      checkDeadline();
      const response = await fetch(url + '/api/artist/availability/plan', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        body: JSON.stringify({
          action,
          months,
          runtime: runtime.toLowerCase(),
          hash: target,
          previousUntil: plan.previousUntil,
          observedAt: plan.observedAt,
          holdUntil
        })
      });
      if (!response.ok) throw Error();
      if (controller.signal.aborted) return;
      if (action !== 'release') return await check();
      const receipt = await response.json();
      if (controller.signal.aborted) return;
      if (!Array.isArray(receipt?.plans) || receipt.plans.some((p: unknown) => !p || typeof p !== 'object' || !('accepted' in p) || p.accepted !== true))
        throw Error();
      afterRelease.current = plan.observedAt;
      setSaving(null);
      setPlan(null);
      setReading('released');
    } catch {
      if (!controller.signal.aborted) {
        setSaving('failed');
        setPlan(null);
        if (!hash) setReading(null);
      }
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
      saving === 'busy' ||
      !reading ||
      typeof reading === 'string' ||
      reading.status !== 'allowance' ||
      reading.observedAt + 600000 <= Date.now() ||
      ('until' in reading && (!reading.until || reading.until <= Date.now()))
    )
      return;
    const controller = new AbortController();
    active.current?.abort();
    active.current = controller;
    setRequest('busy');
    const result = await requestArtistStorage(signer, controller.signal);
    if (!controller.signal.aborted) {
      if (result === 'check-again' || result === 'uncertain') afterAllocation.current = Date.now();
      setRequest(result);
    }
  }
  function message() {
    switch (request) {
      case 'busy':
        return t('Check your wallet…');
      case 'check-again':
        return t('The wallet confirmed a Product allocation. Check the artist account again after the next update.');
      case 'declined':
        return t('Request declined. Your track is unchanged.');
      case 'changed':
        return t('Your account changed. Check again.');
      case 'unavailable':
        return t('This wallet cannot request storage here.');
      case 'uncertain':
        return t('Request unconfirmed. Check your account before trying again.');
    }
    if (saving === 'failed' && !hash) return t('We couldn’t confirm the change. Check again before retrying.');
    if (reading === 'released') return t('This draft’s hold was released. Check again after the next update to reserve or extend.');
    if (!reading)
      return hash
        ? t('Check the renewal plan for this track. Your wallet may ask you to sign in.')
        : t('Check your artist account before publishing. Your wallet may ask you to sign in.');
    if (reading === 'busy') return t('Checking…');
    if (reading === 'waiting') return t('Waiting for a new account check. Try again shortly.');
    if (reading === 'unknown')
      return hash ? t('We couldn’t confirm the schedule. Try again later.') : t('We couldn’t confirm your storage allowance. Try again later.');
    switch (reading.status) {
      case 'fits':
        return plan
          ? t('Your allowance covers the estimated start.')
          : t('Your allowance covers the estimated start. Each renewal still depends on available quota.');
      case 'released':
        return t('A draft hold was released. Check again after the next update to reserve or extend.');
      case 'shortfall':
        return t('There isn’t enough storage capacity for this plan. Check again later or contact Dotify.');
      case 'scheduled':
        return t('Auto-renewal is active. Review by {date}. Keep your storage allowance current.', {
          date: new Intl.DateTimeFormat(t.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(reading.until!)
        });
      case 'ended':
        return t('Review date reached. Check your account before extending or stopping renewal.');
      case 'allowance':
        return t('No storage allowance found for your artist account.');
      case 'approval':
        return t('Renewal still needs your approval. Checking here never spends your allowance.');
      case 'setting-up':
        return t('We’re setting up renewal. Check back soon.');
      case 'recover':
        return t('Some files need restoring. Keep your original and contact Dotify.');
      case 'review':
        return hash ? t('Renewal needs attention. Contact Dotify before uploading again.') : t('Check your storage plan with Dotify before publishing.');
    }
  }
  const draft = reading && typeof reading !== 'string' && 'months' in reading ? reading : null;
  return (
    <section className='track-conservation'>
      <div>
        <h4>
          <CalendarClock size={17} aria-hidden />
          {hash ? t('Track storage') : t('Artist storage')}
        </h4>
        <p role='status'>{message()}</p>
        {!request && reading && typeof reading !== 'string' && 'reviewWindow' in reading && reading.reviewWindow && (
          <p>
            {reading.reviewWindow === 7
              ? t('Review due within a week. Decide whether to extend your plan.')
              : t('Review due within 30 days. Check your plans for this track.')}
          </p>
        )}
        {!request && reading && typeof reading !== 'string' && 'coverage' in reading && reading.coverage && <CoverageDetails value={reading.coverage} />}
        {draft && draft.status !== 'released' && !request && (
          <p>
            {!plan && (
              <>
                {t('Plan · {months} months · {cycles} estimated renewals', { months: draft.months, cycles: draft.renewals })}
                <br />
              </>
            )}
            {t('Studio limit per track · {size} MB. Allow {operations} operations including the renewal reserve.', {
              size: new Intl.NumberFormat(t.locale, { maximumFractionDigits: 2 }).format(Math.ceil(draft.bytes / 10000) / 100),
              operations: draft.operations
            })}
          </p>
        )}
        {hash && saving === 'failed' && <p role='alert'>{t('We couldn’t confirm the change. Check again before retrying.')}</p>}
        {plan && target && reading && typeof reading !== 'string' && !request && (
          <StoragePlanPanel plan={plan} hash={target} busy={saving === 'busy'} save={(action, months) => void savePlan(action, months)} />
        )}
        {Trial && draft && mayAsk && !request && trialProjection != null && !hash && saving !== 'busy' && (
          <Suspense fallback={null}>
            <Trial key={draft.observedAt} projection={trialProjection} runtime={runtime} owner={signer.address} publicKey={signer.productPublicKey} />
          </Suspense>
        )}
        {mayAsk && !request && reading && typeof reading !== 'string' && reading.status === 'allowance' && (
          <>
            <p>{t('The wallet may allocate storage to a separate app account. Check your artist account again afterwards.')}</p>
            <button className='secondary-action compact-action' type='button' disabled={saving === 'busy'} onClick={() => void ask()}>
              {t('Request app storage')}
            </button>
          </>
        )}
      </div>
      <button
        className='secondary-action compact-action'
        type='button'
        onClick={() => void check()}
        disabled={reading === 'busy' || request === 'busy' || saving === 'busy'}
      >
        {hash ? t('Check renewal') : t('Check allowance')}
      </button>
    </section>
  );
}
