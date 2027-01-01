import { Clipboard, Download, RefreshCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { useUiFeedback } from '../app/providers/UiFeedbackProvider';
import {
  PRODUCT_CDM_HOST_SMOKE_EVIDENCE_EVENT,
  PRODUCT_CDM_PAYMENT_SMOKE_EVENT,
  PRODUCT_HOST_KEY_SMOKE_EVENT,
  captureProductCdmHostSmokeCandidate,
  buildProductCdmHostSmokeEvidence,
  clearProductCdmHostSmokeEvents,
  suspendProductCdmCapture,
  getProductCdmHostSmokeSession,
  getSavedProductCdmDeploymentCid,
  productCdmHostApprovalObserved,
  recordProductCdmHostApprovalObservation,
  serializeProductCdmHostSmokeEvidence,
  type ProductCdmHostSmokeContext
} from '../features/productHost/productCdmHostSmokeEvidence';
import { statusTextForTone } from '../features/observability/productionReadiness';
import { useAppCopy } from '../i18n/app';
import { EndpointRow } from '../shared/ui/EndpointRow';
import { normalizeIpfsCid } from '../shared/utils/ipfsCid';

type ProductCdmHostSmokeEvidencePanelProps = {
  context: ProductCdmHostSmokeContext;
};

export function ProductCdmHostSmokeEvidencePanel({ context }: ProductCdmHostSmokeEvidencePanelProps) {
  const { pushNotice } = useUiFeedback();
  const t = useAppCopy();
  const pending = useRef<AbortController | null>(null);
  const [checkingHost, setCheckingHost] = useState(false);
  useEffect(
    () => () => pending.current?.abort(),
    [context.buildSha, context.productAppVersion, context.productHostMode, context.productHostStatus, context.runtimeAdapterKind]
  );
  const [capture, setCapture] = useState(() => getProductCdmHostSmokeSession());
  const [deployedCid, setDeployedCid] = useState(() => getSavedProductCdmDeploymentCid() ?? context.deployedCid ?? '');
  const boundCandidate = capture?.candidate;
  const events = capture?.events ?? [];
  const normalizedInputCid = normalizeIpfsCid(deployedCid);
  const candidateActive = Boolean(
    !checkingHost &&
    boundCandidate &&
    (!boundCandidate.host ||
      (context.productHostStatus === 'available' && context.productHostMode === 'required' && context.runtimeAdapterKind === 'product-cdm')) &&
    boundCandidate.gitSha === context.buildSha &&
    boundCandidate.productAppVersion === context.productAppVersion &&
    boundCandidate.deployedCid === normalizedInputCid
  );
  const evidenceContext = useMemo(
    () => ({ ...context, deployedCid: candidateActive ? (boundCandidate?.deployedCid ?? null) : null }),
    [boundCandidate, candidateActive, context]
  );
  const evidence = useMemo(
    () => buildProductCdmHostSmokeEvidence(evidenceContext, capture?.events ?? [], new Date(capture?.startedAt ?? 0), capture?.candidate),
    [capture, evidenceContext]
  );
  const hostApprovalObserved = productCdmHostApprovalObserved(events);

  useEffect(() => {
    const refreshEvents = () => setCapture(getProductCdmHostSmokeSession());
    const suspend = () => {
      pending.current?.abort();
      setCapture(null);
    };
    refreshEvents();

    window.addEventListener('pagehide', suspend);
    window.addEventListener('pageshow', refreshEvents);
    window.addEventListener(PRODUCT_CDM_HOST_SMOKE_EVIDENCE_EVENT, refreshEvents);
    window.addEventListener(PRODUCT_CDM_PAYMENT_SMOKE_EVENT, refreshEvents);
    window.addEventListener(PRODUCT_HOST_KEY_SMOKE_EVENT, refreshEvents);
    return () => {
      window.removeEventListener('pagehide', suspend);
      window.removeEventListener('pageshow', refreshEvents);
      window.removeEventListener(PRODUCT_CDM_HOST_SMOKE_EVIDENCE_EVENT, refreshEvents);
      window.removeEventListener(PRODUCT_CDM_PAYMENT_SMOKE_EVENT, refreshEvents);
      window.removeEventListener(PRODUCT_HOST_KEY_SMOKE_EVENT, refreshEvents);
    };
  }, []);

  function captureIsCurrent() {
    const current = getProductCdmHostSmokeSession();
    if (!candidateActive || !current || current !== capture) {
      setCapture(current);
      return false;
    }
    return true;
  }

  async function copyEvidence() {
    if (!captureIsCurrent()) return;
    try {
      await navigator.clipboard.writeText(serializeProductCdmHostSmokeEvidence(evidence));
      pushNotice({ tone: 'success', title: 'Smoke evidence copied', message: 'Product CDM host evidence JSON is on the clipboard.' });
    } catch {
      pushNotice({ tone: 'error', title: 'Copy failed', message: 'The browser blocked clipboard access. Download the JSON instead.' });
    }
  }

  function downloadEvidence() {
    if (!captureIsCurrent()) return;
    const blob = new Blob([serializeProductCdmHostSmokeEvidence(evidence)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `dotify-product-cdm-host-smoke-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  function resetEvidence() {
    pending.current?.abort();
    setCapture(null);
    if (!clearProductCdmHostSmokeEvents()) {
      pushNotice({
        tone: 'error',
        title: t('Capture stopped'),
        message: t('The browser could not clear the saved capture. Close this tab before starting again.')
      });
      return;
    }
    pushNotice({ tone: 'info', title: t('Capture cleared'), message: t('This tab is clear. Copies already saved or shared remain available.') });
  }

  async function bindCandidate() {
    if (pending.current) return;
    const canonicalCid = normalizeIpfsCid(deployedCid);
    if (!canonicalCid) {
      pushNotice({ tone: 'error', title: t('Invalid deployment CID'), message: t('Paste the exact IPFS CID returned by the Product deployment.') });
      return;
    }
    const request = new AbortController();
    pending.current = request;
    setCheckingHost(true);
    setCapture(null);
    const session = await captureProductCdmHostSmokeCandidate({ ...context, deployedCid: canonicalCid }, request.signal);
    pending.current = null;
    setCheckingHost(false);
    if (request.signal.aborted) return;
    if (!session) {
      pushNotice({
        tone: 'error',
        title: t('Capture stopped'),
        message: t('Check the build, Host version and browser storage, then bind the deployment again.')
      });
      return;
    }
    setDeployedCid(session.candidate.deployedCid);
    setCapture(session);
    if (!session.candidate.host) {
      pushNotice({ tone: 'info', title: t('Product surface unverified'), message: t('This capture cannot verify a Product Desktop or Web journey.') });
      return;
    }
    pushNotice({
      tone: 'success',
      title: session.events.length > 0 ? t('Capture restored') : t('Capture started'),
      message: t('Check existing access first. Any new payment needs separate approval. Never pay again to fill a gap in the report.')
    });
  }

  function toggleHostApproval(checked: boolean) {
    if (!captureIsCurrent()) return;
    recordProductCdmHostApprovalObservation(checked);
    setCapture(getProductCdmHostSmokeSession());
  }

  return (
    <div className='product-smoke' aria-labelledby='product-smoke-title'>
      <div className='product-smoke-head'>
        <div>
          <strong id='product-smoke-title'>{t('Product payment and access check')}</strong>
          <span>{events.length === 0 ? t('No events captured') : t('Events recorded · {count}', { count: events.length })}</span>
        </div>
        <span className='readiness-summary' data-tone={evidence.summary.tone}>
          {evidence.summary.label}
        </span>
      </div>

      <div className='product-smoke-context'>
        <code>{context.productId}</code>
        <span>{context.runtimeAdapterKind}</span>
        <span>{context.productHostStatus}</span>
      </div>

      <div className='product-smoke-candidate'>
        <label htmlFor='product-smoke-cid'>{t('Deployed executable CID')}</label>
        <input
          id='product-smoke-cid'
          type='text'
          disabled={checkingHost}
          value={deployedCid}
          onChange={event => {
            suspendProductCdmCapture();
            setCapture(null);
            setDeployedCid(event.currentTarget.value);
          }}
          placeholder='bafy…'
          autoCapitalize='none'
          autoCorrect='off'
          spellCheck={false}
        />
        <small id='product-smoke-scope'>
          {t(
            'This tab keeps the last 40 events linking accounts and tracks. A different deployment, Host or version replaces saved events. Keep exports private.'
          )}
        </small>
        <small>
          {t('Reloading the page or editing the CID pauses capture. Start again with the same deployment and Host version to restore saved events.')}
        </small>
        {capture && <strong role='status'>{t('Private capture active in this tab')}</strong>}
        <button
          className='secondary-action compact-action'
          type='button'
          aria-describedby='product-smoke-scope product-smoke-access'
          disabled={checkingHost}
          onClick={() => void bindCandidate()}
        >
          {checkingHost ? t('Checking Host software…') : candidateActive ? t('Check Host again') : t('Start capture')}
        </button>
      </div>

      <p id='product-smoke-access'>{t('Check existing access first. Any new payment needs separate approval. Never pay again to fill a gap in the report.')}</p>
      <label className='product-smoke-observation'>
        <input
          type='checkbox'
          checked={hostApprovalObserved}
          disabled={!candidateActive || !events.some(event => event.kind === 'payment')}
          onChange={event => toggleHostApproval(event.currentTarget.checked)}
        />
        <span>{t('I saw the Host request approval for the latest payment')}</span>
      </label>

      <div className='readiness-list product-smoke-checks' aria-live='polite'>
        {evidence.checks.map(check => (
          <EndpointRow
            key={check.id}
            label={check.id === 'host-software' ? t('Host software') : check.label}
            value={
              <div className='readiness-check-value'>
                <span className='readiness-check-state' data-tone={check.tone}>
                  {statusTextForTone(check.tone)}
                </span>
                <p>
                  {check.id !== 'host-software'
                    ? check.detail
                    : evidence.hostSurface && evidence.hostVersion
                      ? t('Use {surface} and version {version} for the Room check.', {
                          surface: evidence.hostSurface === 'product-desktop' ? 'Product Desktop' : 'Product Web gateway',
                          version: evidence.hostVersion
                        })
                      : t('This capture cannot verify a Product Desktop or Web journey.')}
                </p>
              </div>
            }
          />
        ))}
      </div>

      <div className='product-smoke-actions'>
        <button className='secondary-action compact-action' type='button' disabled={!candidateActive} onClick={() => void copyEvidence()}>
          <Clipboard size={15} />
          {t('Copy private JSON')}
        </button>
        <button className='secondary-action compact-action' type='button' disabled={!candidateActive} onClick={downloadEvidence}>
          <Download size={15} />
          {t('Download private report')}
        </button>
        <button className='secondary-action compact-action' type='button' onClick={resetEvidence}>
          <RefreshCcw size={15} />
          {t('Stop and clear this tab’s capture')}
        </button>
      </div>
    </div>
  );
}
