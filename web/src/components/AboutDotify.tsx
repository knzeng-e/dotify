import { useAppCopy } from '../i18n/app';
import { useProductHostInfo } from '../features/productHost/useProductHostInfo';
import { resolveProductHostConfig } from '../features/productHost/productHost';
import { streamingMediaSource } from '../features/catalog/streamingMediaSource';
import { Check, Copy, Info, X } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { AudioFailureDiagnostics } from './AudioFailureDiagnostics';
import { CashStatusCheck } from './CashStatusCheck';
import { Dialog } from './Dialog';

const hostConfig = resolveProductHostConfig(import.meta.env);
const hostMode = hostConfig.mode;
const cashTrialDigest = import.meta.env.MODE === 'product-devnet' ? import.meta.env.VITE_DOTIFY_CASH_TRIAL_DIGEST : undefined;
const CashDirectTrial =
  import.meta.env.MODE === 'product-devnet' && import.meta.env.VITE_DOTIFY_CASH_TRIAL_DIGEST && /^[a-f0-9]{64}$/.test(cashTrialDigest)
    ? lazy(() => import('./CashDirectTrial').then(module => ({ default: module.CashDirectTrial })))
    : null;

function productVersion(): string | null {
  try {
    const parts: unknown = JSON.parse(import.meta.env.VITE_DOTIFY_PRODUCT_APP_VERSION ?? 'null');
    return Array.isArray(parts) && parts.length === 3 && parts.every(part => Number.isSafeInteger(part) && part >= 0) ? parts.join('.') : null;
  } catch {
    return null;
  }
}

function audioMode() {
  try {
    const capability = streamingMediaSource();
    return capability?.kind === 'managed' ? 'Progressive AAC (managed)' : capability ? 'Progressive AAC' : 'Compatibility AAC';
  } catch {
    return 'Not available';
  }
}

export function AboutDotify() {
  const t = useAppCopy();
  const [open, setOpen] = useState(false);
  const hostSoftware = useProductHostInfo(open && hostMode !== 'off');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const version = productVersion();
  const build = /^[a-f0-9]{40}$/i.test(import.meta.env.VITE_DOTIFY_BUILD_SHA ?? '') ? import.meta.env.VITE_DOTIFY_BUILD_SHA : 'Unavailable';
  const clean = import.meta.env.VITE_DOTIFY_BUILD_CLEAN === 'true';
  const hostSoftwareLabel = !hostSoftware
    ? null
    : hostSoftware.status === 'reported'
      ? `${hostSoftware.name} ${hostSoftware.version} (${hostSoftware.platform})`
      : hostSoftware.status === 'pending'
        ? 'Checking Host software…'
        : 'Host software unavailable';
  const details = [
    ['Dotify', version ? `Product ${version}` : 'Web'],
    ['Build', build],
    ['Source', clean ? 'Clean build' : 'Local or unverified changes'],
    ['Audio path', audioMode()],
    [
      'ManagedMediaSource',
      typeof window !== 'undefined' && typeof Reflect.get(window, 'ManagedMediaSource') === 'function'
        ? streamingMediaSource()?.kind === 'managed'
          ? 'Selected for AAC playback'
          : streamingMediaSource()?.kind === 'standard'
            ? 'Exposed, standard reader preferred'
            : 'Exposed, AAC unavailable'
        : 'Not exposed'
    ],
    ...(hostSoftwareLabel ? [['Host software', hostSoftwareLabel]] : []),
    ...(hostSoftware?.status === 'reported' && hostSoftware.runtimeVersion ? [['Host runtime', hostSoftware.runtimeVersion]] : [])
  ];
  // Only public build identifiers, media capabilities and Host software labels. Never serialize the
  // environment, wallet, URL, listening history or diagnostic event buffers.
  const diagnosticText = details.map(([label, value]) => `${label}: ${value}`).join('\n');

  async function copyDetails() {
    try {
      await navigator.clipboard.writeText(diagnosticText);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('failed');
    }
  }

  return (
    <>
      <button
        type='button'
        className='secondary-action compact-action about-dotify-trigger'
        aria-label={t('About Dotify')}
        onClick={event => {
          // Safari does not focus tapped buttons. Give Dialog an explicit
          // opening target to restore on Escape, Back or close.
          event.currentTarget.focus({ preventScroll: true });
          setCopyStatus('idle');
          setOpen(true);
        }}
        aria-haspopup='dialog'
      >
        <Info size={16} aria-hidden='true' />
        <span>
          {t('About')}
          <span className='about-brand'> Dotify</span>
        </span>
      </button>
      {open && (
        <Dialog historyDismiss size='compact' className='about-dotify' labelledBy='about-dotify-title' onClose={() => setOpen(false)}>
          <div className='modal-header'>
            <h2 id='about-dotify-title'>{t('About Dotify')}</h2>
            <button type='button' className='modal-close' aria-label={t('Close About Dotify')} onClick={() => setOpen(false)}>
              <X size={18} aria-hidden='true' />
            </button>
          </div>
          <p className='about-dotify-purpose'>{t('Let the music connect the dots')}</p>
          <div className='about-dotify-version'>
            <span>{version ? t('Dotify version') : t('Dotify Web build')}</span>
            <strong>{version ?? (build === 'Unavailable' ? t('Unavailable') : build.slice(0, 8))}</strong>
          </div>
          {version && <p className='about-dotify-note'>{t('This is Dotify’s version. Polkadot App has its own version, shown outside Dotify.')}</p>}
          <section className='about-dotify-support' aria-labelledby='about-dotify-support-title'>
            <h3 id='about-dotify-support-title'>{t('Listening support')}</h3>
            <p className='about-dotify-note'>
              {t(
                'Sound or cover not behaving as expected? Copy a report before reloading or closing Dotify: recent listening details disappear when it restarts.'
              )}
            </p>
            <AudioFailureDiagnostics prominent hostSoftware={hostSoftware} />
            <p className='about-dotify-note'>
              {t(
                'Loading and playback timings, app build and available Host software details. No account, track name or audio. Nothing is sent to support automatically.'
              )}
            </p>
          </section>
          <details className='about-dotify-details'>
            <summary>{t('Technical details')}</summary>
            <dl>
              {details.slice(1).map(([label, value]) => (
                <div key={label}>
                  <dt>{t.known(label)}</dt>
                  <dd>{t.known(value)}</dd>
                </div>
              ))}
            </dl>
            <button type='button' className='secondary-action' onClick={() => void copyDetails()}>
              {copyStatus === 'copied' ? <Check size={16} aria-hidden='true' /> : <Copy size={16} aria-hidden='true' />}
              {copyStatus === 'copied' ? t('Copied') : t('Copy app details')}
            </button>
            <p className='about-dotify-note' role='status'>
              {copyStatus === 'failed'
                ? t('Copy is unavailable here. Select the details above or take a screenshot.')
                : copyStatus === 'copied'
                  ? t('App details copied. No account or listening information included.')
                  : t('Version and compatibility only. For a listening problem, use Copy support report above.')}
            </p>
            {hostMode !== 'off' && hostSoftware?.status === 'reported' && /^0\.31\.\d+$/.test(hostSoftware.runtimeVersion ?? '') && <CashStatusCheck />}
            {CashDirectTrial &&
              hostMode !== 'off' &&
              hostSoftware?.status === 'reported' &&
              hostSoftware.platform === 'Ios' &&
              /^0\.31\.\d+$/.test(hostSoftware.runtimeVersion ?? '') && (
                <Suspense fallback={<p role='status'>{t('Opening the CASH trial…')}</p>}>
                  <CashDirectTrial digest={cashTrialDigest} product={hostConfig.productId} />
                </Suspense>
              )}
          </details>
        </Dialog>
      )}
    </>
  );
}
